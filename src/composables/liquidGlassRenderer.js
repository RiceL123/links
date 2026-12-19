/**
 * The WebGL2 half of the liquid glass (see useLiquidGlass.js): shader, textures
 * and draw calls, and nothing that touches the DOM, so the same code runs
 * either in a worker on a transferred OffscreenCanvas (liquidGlass.worker.js)
 * or, where that isn't available, on the page's own canvas.
 *
 * Each frame is one flat Float32Array built by useLiquidGlass.js (layout in
 * liquidGlassFrame.js):
 * the canvas size, every backdrop layer's screen-to-texture homography and
 * opacity, then one record per glass element.
 *
 * Refraction ported from archisvaze/liquid-glass, webgl.html (MIT, © 2026
 * Archis Vaze): rounded-rect SDF, convex squircle bezel
 *   h(t) = (1 - (1 - t)^4)^(1/4)       t: 0 at the rim … 1 where the top is flat
 * whose slope is the surface normal; a straight-down view ray is refracted by
 * Snell's law and travels sideways  D = h·thickness·(tan a − tan r)  before it
 * reaches the backdrop. D is large right at the rim and fades to 0 where the
 * top goes flat: the backdrop bends round the edge, the middle stays
 * undistorted. Added here: per-channel dispersion at the rim, the saturation /
 * brightness lift, and a rim specular.
 */

import { FRAME } from './liquidGlassFrame.js'

const VERT = `#version 300 es
uniform vec4 uRect; // draw rect, css px (x, y, w, h)
uniform vec2 uView; // viewport, css px
void main() {
  vec2 p = uRect.xy + vec2(gl_VertexID & 1, gl_VertexID >> 1) * uRect.zw;
  gl_Position = vec4(p.x / uView.x * 2.0 - 1.0, 1.0 - p.y / uView.y * 2.0, 0.0, 1.0);
}`

const FRAG = `#version 300 es
precision highp float;
uniform vec2 uView;
uniform float uPx;     // device px per css px
uniform mat3 uInv;     // screen css px -> glass-local px
uniform mat3 uFwd;     // glass-local px -> screen css px
uniform vec2 uSize;
uniform float uRadius, uBezel, uThick, uIor, uMaxDisp, uDisp, uOpacity;
uniform vec3 uLook;    // saturation, brightness, rim specular
uniform mat3 uUv[4];   // screen css px -> layer uv
uniform float uAlpha[4];
uniform sampler2D uTex0, uTex1, uTex2, uTex3;
out vec4 outColor;

float sdRoundedRect(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}
float surfaceHeight(float t) { float s = 1.0 - t; return pow(1.0 - s * s * s * s, 0.25); }

vec2 project(mat3 m, vec2 s) { vec3 h = m * vec3(s, 1.0); return h.xy / h.z; }

// the DOM backdrop at screen point s: base colour, background placeholder,
// background, hero placeholder, hero (the hero textures are premultiplied).
// A layer at alpha 0 is skipped; so is the placeholder under an opaque
// background (the CPU zeroes its alpha), which it can't show through.
vec3 backdrop(vec2 s) {
  vec3 c = vec3(0.102, 0.078, 0.125);
  if (uAlpha[0] > 0.0) c = mix(c, texture(uTex0, project(uUv[0], s)).rgb, uAlpha[0]);
  if (uAlpha[1] > 0.0) c = mix(c, texture(uTex1, project(uUv[1], s)).rgb, uAlpha[1]);
  if (uAlpha[2] > 0.0) { vec4 t = texture(uTex2, project(uUv[2], s)); c = c * (1.0 - t.a * uAlpha[2]) + t.rgb * uAlpha[2]; }
  if (uAlpha[3] > 0.0) { vec4 t = texture(uTex3, project(uUv[3], s)); c = c * (1.0 - t.a * uAlpha[3]) + t.rgb * uAlpha[3]; }
  return c;
}

void main() {
  vec2 s = vec2(gl_FragCoord.x, uView.y * uPx - gl_FragCoord.y) / uPx;
  vec2 local = project(uInv, s);
  vec2 hs = uSize * 0.5;
  vec2 p = local - hs;
  float sd = sdRoundedRect(p, hs, uRadius);
  float cover = clamp(0.5 - sd, 0.0, 1.0);
  if (cover <= 0.0) discard;
  float dist = -sd;

  vec3 col;
  if (dist >= uBezel) {
    // the flat top: no bend (h = 1, slope 0), no rim light, no edge darkening —
    // the same result as the full path below, without its cost
    col = backdrop(s);
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(luma), col, uLook.x) * uLook.y + 0.015;
  } else {
    // refraction, after archisvaze/liquid-glass webgl.html
    float t = clamp(dist / uBezel, 0.0, 1.0);
    float h = surfaceHeight(t);
    float dh = (surfaceHeight(min(t + 0.001, 1.0)) - h) / 0.001;
    float a = atan(dh * (uThick / uBezel));
    float r = asin(clamp(sin(a) / uIor, -1.0, 1.0));
    float disp = min(h * uThick * (tan(a) - tan(r)), uMaxDisp);
    vec2 e = vec2(0.5, 0.0);
    vec2 n = normalize(vec2(
      sdRoundedRect(p + e.xy, hs, uRadius) - sdRoundedRect(p - e.xy, hs, uRadius),
      sdRoundedRect(p + e.yx, hs, uRadius) - sdRoundedRect(p - e.yx, hs, uRadius)) + 1e-6);
    vec2 dir = -n * disp; // toward the inside: the rim shows what lies further in

    if (disp > 0.25) {
      // dispersion: red bends a little less than blue (split capped at 1.5 px so
      // the fringe stays a fringe where the bend is strongest)
      float k = min(uDisp, 1.5 / disp);
      col = vec3(backdrop(project(uFwd, local + dir * (1.0 - k))).r,
                 backdrop(project(uFwd, local + dir)).g,
                 backdrop(project(uFwd, local + dir * (1.0 + k))).b);
    } else {
      col = backdrop(s);
    }

    // saturation + brightness lift
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(luma), col, uLook.x) * uLook.y + 0.015;

    // rim specular: key light from the top-left, weaker bounce bottom-right
    float facing = dot(n, vec2(-0.6, -0.8));
    float rim = 1.0 - smoothstep(0.0, uBezel * 0.45, dist);
    col += uLook.z * rim * rim * (0.2 + 0.8 * max(facing, 0.0) + 0.35 * max(-facing, 0.0));
    // the steep edge darkens a little as it bends light away
    col *= 1.0 - 0.1 * (1.0 - smoothstep(0.0, uBezel * 0.7, dist));
  }

  float alpha = cover * uOpacity;
  outColor = vec4(clamp(col, 0.0, 1.0) * alpha, alpha);
}`

const UNIFORMS = ['uRect', 'uView', 'uPx', 'uInv', 'uFwd', 'uSize', 'uRadius', 'uBezel', 'uThick', 'uIor', 'uMaxDisp', 'uDisp', 'uOpacity', 'uLook', 'uUv', 'uAlpha']

export const CONTEXT_ATTRS = { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false }

/**
 * @param canvas  an HTMLCanvasElement or OffscreenCanvas
 * @returns { init, upload, draw } — init() → false without WebGL2 or when the
 *          shader won't build; call it again after a context restore
 */
export function createGlassRenderer(canvas) {
  let gl = null
  let loc = {}
  let textures = []
  const sources = [null, null, null, null] // decoded image per layer
  const pending = [0, 0, 0, 0] // latest upload per layer, so a slow decode can't overwrite a newer one
  let uploaded = [false, false, false, false]
  const alpha = new Float32Array(4)

  function init() {
    gl = canvas.getContext('webgl2', CONTEXT_ATTRS)
    if (!gl) return false
    const prog = gl.createProgram()
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
      const s = gl.createShader(type)
      gl.shaderSource(s, src)
      gl.compileShader(s)
      gl.attachShader(prog, s)
    }
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      if (!gl.isContextLost()) console.warn('liquid glass: shader failed, using the CSS fallback', gl.getProgramInfoLog(prog))
      gl = null
      return false
    }
    gl.useProgram(prog)
    loc = Object.fromEntries(UNIFORMS.map((n) => [n, gl.getUniformLocation(prog, n)]))
    gl.bindVertexArray(gl.createVertexArray())
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    textures = [0, 1, 2, 3].map((i) => {
      const t = gl.createTexture()
      gl.activeTexture(gl.TEXTURE0 + i)
      gl.bindTexture(gl.TEXTURE_2D, t)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.uniform1i(gl.getUniformLocation(prog, `uTex${i}`), i)
      return t
    })
    // for <img> sources; an ImageBitmap comes premultiplied already (and
    // WebGL ignores this flag for it)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    uploaded = [false, false, false, false]
    sources.forEach((s, i) => s && put(i))
    return true
  }

  /**
   * Hand layer i its image: a URL, fetched (from the HTTP cache: the page has
   * loaded it already) and decoded off the main thread, or anything
   * texImage2D takes. Resolves true once uploaded, false if this source failed
   * or a newer one replaced it.
   */
  async function upload(i, src) {
    const n = ++pending[i]
    let img = src
    if (typeof src === 'string') {
      try {
        const res = await fetch(src)
        img = await createImageBitmap(await res.blob(), { premultiplyAlpha: 'premultiply' })
      } catch {
        return false
      }
      if (n !== pending[i]) return img.close(), false
    }
    if (sources[i] !== img) sources[i]?.close?.() // the ImageBitmap it replaces
    sources[i] = img
    return put(i)
  }

  function put(i) {
    if (!gl || gl.isContextLost()) return false
    gl.activeTexture(gl.TEXTURE0 + i)
    gl.bindTexture(gl.TEXTURE_2D, textures[i])
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sources[i])
      uploaded[i] = true
    } catch {
      uploaded[i] = false
    }
    return uploaded[i]
  }

  /** draw one frame (see FRAME); false when there is nothing to draw with */
  function draw(f) {
    if (!gl || gl.isContextLost()) return false
    const [W, H, vw, vh, n] = f
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W
      canvas.height = H
    }
    gl.viewport(0, 0, W, H)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    if (!n || !vw || !vh) return true

    for (let i = 0; i < 4; i++) alpha[i] = uploaded[i] ? f[FRAME.ALPHA + i] : 0
    // an opaque background hides its placeholder completely (mix(c, bg, 1) = bg)
    if (alpha[1] >= 1) alpha[0] = 0
    gl.uniformMatrix3fv(loc.uUv, true, f.subarray(FRAME.UV, FRAME.UV + 36))
    gl.uniform1fv(loc.uAlpha, alpha)
    gl.uniform2f(loc.uView, vw, vh)
    gl.uniform1f(loc.uPx, W / vw)

    for (let k = 0, o = FRAME.GLASS_START; k < n; k++, o += FRAME.GLASS) {
      gl.uniform4f(loc.uRect, f[o], f[o + 1], f[o + 2], f[o + 3])
      gl.uniformMatrix3fv(loc.uFwd, true, f.subarray(o + 4, o + 13))
      gl.uniformMatrix3fv(loc.uInv, true, f.subarray(o + 13, o + 22))
      gl.uniform2f(loc.uSize, f[o + 22], f[o + 23])
      gl.uniform1f(loc.uRadius, f[o + 24])
      gl.uniform1f(loc.uBezel, f[o + 25])
      gl.uniform1f(loc.uThick, f[o + 26])
      gl.uniform1f(loc.uIor, f[o + 27])
      gl.uniform1f(loc.uMaxDisp, f[o + 28])
      gl.uniform1f(loc.uDisp, f[o + 29])
      gl.uniform1f(loc.uOpacity, f[o + 30])
      gl.uniform3f(loc.uLook, f[o + 31], f[o + 32], f[o + 33])
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
    return true
  }

  return { init, upload, draw }
}
