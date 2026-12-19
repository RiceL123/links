/*
 * Liquid glass refraction ported from archisvaze/liquid-glass (webgl.html)
 * https://github.com/archisvaze/liquid-glass
 *
 * MIT License
 *
 * Copyright (c) 2026 Archis Vaze
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

import { FRAME } from './liquidGlassFrame.js'

const VERT = `#version 300 es
uniform vec4 uRect;
uniform vec2 uView;
void main() {
  vec2 p = uRect.xy + vec2(gl_VertexID & 1, gl_VertexID >> 1) * uRect.zw;
  gl_Position = vec4(p.x / uView.x * 2.0 - 1.0, 1.0 - p.y / uView.y * 2.0, 0.0, 1.0);
}`

const FRAG = `#version 300 es
precision highp float;
uniform vec2 uView;
uniform float uPx;
uniform mat3 uInv;
uniform mat3 uFwd;
uniform vec2 uSize;
uniform float uRadius, uBezel, uThick, uIor, uMaxDisp, uDisp, uOpacity;
uniform vec3 uLook;
uniform mat3 uUv[4];
uniform float uAlpha[4];
uniform sampler2D uTex0, uTex1, uTex2, uTex3;
out vec4 outColor;

float sdRoundedRect(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}
float surfaceHeight(float t) { float s = 1.0 - t; return pow(1.0 - s * s * s * s, 0.25); }

vec2 project(mat3 m, vec2 s) { vec3 h = m * vec3(s, 1.0); return h.xy / h.z; }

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
    col = backdrop(s);
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(luma), col, uLook.x) * uLook.y + 0.015;
  } else {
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
    vec2 dir = -n * disp;

    if (disp > 0.25) {
      float k = min(uDisp, 1.5 / disp);
      col = vec3(backdrop(project(uFwd, local + dir * (1.0 - k))).r,
                 backdrop(project(uFwd, local + dir)).g,
                 backdrop(project(uFwd, local + dir * (1.0 + k))).b);
    } else {
      col = backdrop(s);
    }

    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(luma), col, uLook.x) * uLook.y + 0.015;

    float facing = dot(n, vec2(-0.6, -0.8));
    float rim = 1.0 - smoothstep(0.0, uBezel * 0.45, dist);
    col += uLook.z * rim * rim * (0.2 + 0.8 * max(facing, 0.0) + 0.35 * max(-facing, 0.0));
    col *= 1.0 - 0.1 * (1.0 - smoothstep(0.0, uBezel * 0.7, dist));
  }

  float alpha = cover * uOpacity;
  outColor = vec4(clamp(col, 0.0, 1.0) * alpha, alpha);
}`

const UNIFORMS = ['uRect', 'uView', 'uPx', 'uInv', 'uFwd', 'uSize', 'uRadius', 'uBezel', 'uThick', 'uIor', 'uMaxDisp', 'uDisp', 'uOpacity', 'uLook', 'uUv', 'uAlpha']

export const CONTEXT_ATTRS = { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false }

export function createGlassRenderer(canvas) {
  let gl = null
  let loc = {}
  let textures = []
  const sources = [null, null, null, null]
  const pending = [0, 0, 0, 0]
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
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    uploaded = [false, false, false, false]
    sources.forEach((s, i) => s && put(i))
    return true
  }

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
    if (sources[i] !== img) sources[i]?.close?.()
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
