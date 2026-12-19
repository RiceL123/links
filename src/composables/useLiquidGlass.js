import { onBeforeUnmount, onMounted, readonly, shallowRef, toValue } from 'vue'

/**
 * Liquid glass, drawn with WebGL2 so the refraction is the same in Chrome,
 * Firefox and Safari.
 *
 * The page backdrop stays plain DOM (two <picture>s over blurred placeholders,
 * an intro and a pointer-parallax tilt; see Backdrop.vue). One fixed canvas
 * sits just above it and, inside each glass element only, redraws that
 * backdrop from the same decoded images, refracted through a glass slab:
 *
 *   - every backdrop layer is sampled through the exact on-screen transform
 *     of its DOM element (computed transform chain → screen-to-texture
 *     homography), so the glass lines up with the art, tilt and intro included;
 *   - every glass element's own transform (hover tilt/scale, intro rise) is
 *     read the same way, so the slab follows the card in 3D.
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
 *
 * Cost: frames are drawn on demand only — while the parallax moves, while a
 * CSS animation/transition runs, on scroll/resize/texture upload. Idle = no
 * frames, and nothing else on the page (counter, cursor trail) makes the
 * canvas redraw. Only the glass rects are shaded (one quad each), no maps or
 * per-size work at all. WebGL is set up after first paint, when the browser is
 * idle. Without WebGL2 (or after a context loss) `glassActive` is false and
 * `.liquid-glass` in assets/glass.css falls back to a CSS backdrop blur.
 */

/* ------------------------------------------------------------------ frames */

const hooks = new Set()
let raf = 0

/** run the frame hooks + redraw on the next animation frame */
export function requestGlassFrame() {
  if (typeof requestAnimationFrame !== 'undefined') raf ||= requestAnimationFrame(frame)
}

/** fn(now) runs at the start of every glass frame; return true to want another */
export function onGlassFrame(fn) {
  hooks.add(fn)
  return () => hooks.delete(fn)
}

let staleAll = true // re-measure every glass element on the next frame

function frame(now) {
  raf = 0
  let more = false
  for (const fn of hooks) more = fn(now) || more
  // elements with a running CSS animation/transition (finished animations with
  // a fill mode stay listed, hence the playState test): keep drawing while
  // there are any, and only re-measure the glass elements they move
  const moving = new Set()
  for (const a of document.getAnimations()) if (a.playState === 'running' && a.effect?.target) moving.add(a.effect.target)
  if (draw(moving)) more ||= moving.size > 0
  if (more) requestGlassFrame()
}

/** something moved that no animation reports (scroll, resize, …) */
function invalidate() {
  staleAll = true
  requestGlassFrame()
}

/* ---------------------------------------------------------------- matrices */
// 3×3 row-major homographies: [x', y', w'] = M · [x, y, 1]

const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1]
const mul = (a, b) => [
  a[0] * b[0] + a[1] * b[3] + a[2] * b[6], a[0] * b[1] + a[1] * b[4] + a[2] * b[7], a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
  a[3] * b[0] + a[4] * b[3] + a[5] * b[6], a[3] * b[1] + a[4] * b[4] + a[5] * b[7], a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
  a[6] * b[0] + a[7] * b[3] + a[8] * b[6], a[6] * b[1] + a[7] * b[4] + a[8] * b[7], a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
]
function inv(m) {
  const [a, b, c, d, e, f, g, h, i] = m
  const A = e * i - f * h
  const B = f * g - d * i
  const C = d * h - e * g
  const det = a * A + b * B + c * C || 1e-9
  return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map((v) => v / det)
}
const move = (x, y) => [1, 0, x, 0, 1, y, 0, 0, 1]
const apply = (m, x, y) => {
  const w = m[6] * x + m[7] * y + m[8]
  return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w]
}

/**
 * An element's own transform (translate, rotate, scale, transform, about its
 * transform-origin) as a homography of its z = 0 plane, in element-local px.
 */
function ownMatrix(cs) {
  const parts = []
  if (cs.translate && cs.translate !== 'none') {
    const [x, y = '0px', z = '0px'] = cs.translate.split(' ')
    parts.push(`translate3d(${x},${y},${z})`)
  }
  if (cs.rotate && cs.rotate !== 'none' && !cs.rotate.includes(' ')) parts.push(`rotate(${cs.rotate})`)
  if (cs.scale && cs.scale !== 'none') {
    const [x, y = x, z = '1'] = cs.scale.split(' ')
    parts.push(`scale3d(${x},${y},${z})`)
  }
  if (cs.transform && cs.transform !== 'none') parts.push(cs.transform)
  if (!parts.length) return I3
  const m = new DOMMatrix(parts.join(' '))
  const [ox, oy] = cs.transformOrigin.split(' ').map(parseFloat)
  return mul(move(ox, oy), mul([m.m11, m.m21, m.m41, m.m12, m.m22, m.m42, m.m14, m.m24, m.m44], move(-ox, -oy)))
}

/* ------------------------------------------------------------------ shader */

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
// background, hero placeholder, hero (the hero textures are premultiplied)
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

  // refraction, after archisvaze/liquid-glass webgl.html
  float dist = -sd;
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

  vec3 col;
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

  float alpha = cover * uOpacity;
  outColor = vec4(clamp(col, 0.0, 1.0) * alpha, alpha);
}`

/* ---------------------------------------------------------------- renderer */

const UNIFORMS = ['uRect', 'uView', 'uPx', 'uInv', 'uFwd', 'uSize', 'uRadius', 'uBezel', 'uThick', 'uIor', 'uMaxDisp', 'uDisp', 'uOpacity', 'uLook', 'uUv', 'uAlpha']

const glassEls = new Map() // el -> { opts, w, h, fade: [el, …ancestors] }
let layers = [] // set by Backdrop.vue, see setGlassLayers
const sources = [null, null, null, null] // TexImageSource per layer
let uploaded = [false, false, false, false]
let canvas = null
let gl = null
let loc = {}
let textures = []

const active = shallowRef(false)
/** true while the WebGL glass is live (otherwise the CSS fallback shows) */
export const glassActive = readonly(active)

function init() {
  gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false })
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
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  uploaded = [false, false, false, false]
  sources.forEach((s, i) => s && upload(i))
  return true
}

function upload(i) {
  if (!gl || !sources[i]) return
  gl.activeTexture(gl.TEXTURE0 + i)
  gl.bindTexture(gl.TEXTURE_2D, textures[i])
  try {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sources[i])
    uploaded[i] = true
  } catch {
    uploaded[i] = false
  }
}

/** hand layer i its decoded image (an <img>, or the placeholder) */
export function setGlassLayerSource(i, img) {
  sources[i] = img
  upload(i)
  requestGlassFrame()
}

/**
 * The backdrop, bottom to top: background placeholder, background, hero
 * placeholder, hero. Each layer: { chain: the elements whose transforms stack
 * (outermost first; all share the backdrop's viewport-sized box at 0,0),
 * fade: the elements whose opacities multiply, aspect: image width / height }.
 */
export function setGlassLayers(list) {
  layers = list
  requestGlassFrame()
}

const opacityOf = (els) => {
  let o = 1
  for (const el of els) o *= +getComputedStyle(el).opacity
  return o
}

/** where a glass element is on screen (local px -> screen css px) and how opaque */
function measure(el, g) {
  const cs = getComputedStyle(el)
  const own = ownMatrix(cs)
  const rect = el.getBoundingClientRect()
  // the bounding rect is the box round the transformed corners, which pins
  // down where the untransformed box sits (ancestors' translation included)
  const pts = [apply(own, 0, 0), apply(own, g.w, 0), apply(own, 0, g.h), apply(own, g.w, g.h)]
  const minX = Math.min(...pts.map((p) => p[0]))
  const minY = Math.min(...pts.map((p) => p[1]))
  const fwd = mul(move(rect.left - minX, rect.top - minY), own)
  const radius = Math.min(parseFloat(cs.borderTopLeftRadius) || 0, g.w / 2, g.h / 2)
  return { fwd, inv: inv(fwd), rect, radius, opacity: opacityOf(g.fade) }
}

/** returns false when there is nothing to draw with */
function draw(moving) {
  if (!gl || gl.isContextLost()) return false
  const vw = canvas.clientWidth
  const vh = canvas.clientHeight
  const px = Math.min(globalThis.devicePixelRatio || 1, 2)
  const W = Math.round(vw * px)
  const H = Math.round(vh * px)
  if (canvas.width !== W || canvas.height !== H) {
    canvas.width = W
    canvas.height = H
  }
  gl.viewport(0, 0, W, H)
  gl.clearColor(0, 0, 0, 0)
  gl.clear(gl.COLOR_BUFFER_BIT)
  if (!layers.length || !vw || !vh) return true

  const uv = []
  const alpha = []
  layers.forEach((L, i) => {
    const o = uploaded[i] && L.chain.every((e) => e?.isConnected) ? opacityOf(L.fade) : 0
    alpha.push(o)
    if (!o) return uv.push(...I3)
    const box = L.chain.at(-1)
    const w = box.offsetWidth
    const h = box.offsetHeight
    // object-fit / background-size: cover, centred
    const dh = Math.max(w / L.aspect, h)
    const dw = dh * L.aspect
    const cover = [1 / dw, 0, (dw - w) / 2 / dw, 0, 1 / dh, (dh - h) / 2 / dh, 0, 0, 1]
    let m = I3
    for (const el of L.chain) m = mul(m, ownMatrix(getComputedStyle(el)))
    uv.push(...mul(cover, inv(m)))
  })
  gl.uniformMatrix3fv(loc.uUv, true, uv)
  gl.uniform1fv(loc.uAlpha, alpha)
  gl.uniform2f(loc.uView, vw, vh)
  gl.uniform1f(loc.uPx, W / vw)

  for (const [el, g] of glassEls) {
    if (!g.w || !g.h || !el.isConnected) continue
    // re-measure only what may have moved: everything after a scroll/resize,
    // else elements (or their ancestors) that are animating, plus one last
    // time on the frame after their animation ends
    const animated = g.fade.some((e) => moving.has(e))
    if (staleAll || animated || g.wasAnimated || !g.m) g.m = measure(el, g)
    g.wasAnimated = animated
    const { fwd, rect, radius, opacity: op } = g.m
    if (op < 0.004) continue
    const x0 = Math.max(0, Math.floor(rect.left) - 1)
    const y0 = Math.max(0, Math.floor(rect.top) - 1)
    const x1 = Math.min(vw, Math.ceil(rect.right) + 1)
    const y1 = Math.min(vh, Math.ceil(rect.bottom) + 1)
    if (x1 <= x0 || y1 <= y0) continue
    const o = g.opts
    const bezel = Math.max(1, Math.min(o.bezel ?? radius - 1, radius - 1, Math.min(g.w, g.h) / 2 - 1))
    gl.uniform4f(loc.uRect, x0, y0, x1 - x0, y1 - y0)
    gl.uniformMatrix3fv(loc.uFwd, true, fwd)
    gl.uniformMatrix3fv(loc.uInv, true, g.m.inv)
    gl.uniform2f(loc.uSize, g.w, g.h)
    gl.uniform1f(loc.uRadius, radius)
    gl.uniform1f(loc.uBezel, bezel)
    gl.uniform1f(loc.uThick, (o.thickness ?? 2.6) * bezel)
    gl.uniform1f(loc.uIor, o.ior ?? 3)
    gl.uniform1f(loc.uMaxDisp, (o.maxDisplacement ?? 2.5) * bezel)
    gl.uniform1f(loc.uDisp, o.dispersion ?? 0.08)
    gl.uniform1f(loc.uOpacity, op)
    gl.uniform3f(loc.uLook, o.saturation ?? 1.9, o.brightness ?? 1.06, o.specular ?? 0.35)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }
  staleAll = false
  if (!active.value) active.value = true
  return true
}

/**
 * Backdrop.vue hands over its canvas once mounted (client only). WebGL is set
 * up when the browser is next idle, after first paint. Returns a cleanup.
 */
export function attachGlassCanvas(el) {
  canvas = el
  const kick = () => requestGlassFrame()
  const lost = (e) => {
    e.preventDefault()
    active.value = false
  }
  const restored = () => init() && invalidate()
  const ro = new ResizeObserver(invalidate)
  const start = () => {
    if (!canvas || !init()) return
    canvas.addEventListener('webglcontextlost', lost)
    canvas.addEventListener('webglcontextrestored', restored)
    // anything starting to animate (intro, hover tilt, links toggle) restarts the loop
    document.addEventListener('transitionrun', kick, true)
    document.addEventListener('animationstart', kick, true)
    addEventListener('scroll', invalidate, { passive: true })
    ro.observe(canvas)
    kick()
  }
  const idle = globalThis.requestIdleCallback
  const handle = idle ? idle(start, { timeout: 1500 }) : setTimeout(start, 200)

  return () => {
    ;(idle ? cancelIdleCallback : clearTimeout)(handle)
    ro.disconnect()
    canvas?.removeEventListener('webglcontextlost', lost)
    canvas?.removeEventListener('webglcontextrestored', restored)
    document.removeEventListener('transitionrun', kick, true)
    document.removeEventListener('animationstart', kick, true)
    removeEventListener('scroll', invalidate)
    gl = null
    canvas = null
    active.value = false
  }
}

/**
 * Make an element liquid glass (give it the `.liquid-glass` class too).
 * @param target  template ref / getter of the element
 * @param opts    {
 *   bezel?            rim width, px (default: corner radius − 1, as the reference)
 *   thickness = 2.6   slab thickness, × bezel (the reference: 50 px on a 19 px bezel)
 *   ior = 3           refractive index (exaggerated so the bend reads at UI sizes)
 *   maxDisplacement = 2.5   clamp on the bend, × bezel
 *   dispersion = 0.08, saturation = 1.9, brightness = 1.06, specular = 0.35
 * }
 * @returns { refracting } true while the WebGL glass is live; bind it as the
 *          `lg-refract` class, which drops the CSS fallback
 */
export function useLiquidGlass(target, opts = {}) {
  let el = null
  let ro = null
  onMounted(() => {
    el = toValue(target)
    if (!el) return
    const fade = []
    for (let e = el; e && e !== document.body; e = e.parentElement) fade.push(e)
    const g = { opts, w: 0, h: 0, fade }
    glassEls.set(el, g)
    ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.target !== el) continue
        // border-box size ignores transforms: the shader works in the element's own space
        const box = entry.borderBoxSize?.[0]
        g.w = box ? box.inlineSize : el.offsetWidth
        g.h = box ? box.blockSize : el.offsetHeight
      }
      invalidate()
    })
    // ancestors too: when one changes size (text above growing, say) the
    // element may have moved without any animation or scroll to say so
    for (const e of fade) ro.observe(e)
  })
  onBeforeUnmount(() => {
    ro?.disconnect()
    if (el) glassEls.delete(el)
    invalidate()
  })
  return { refracting: glassActive }
}
