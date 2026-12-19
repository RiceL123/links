/**
 * Runs the liquid glass renderer off the main thread, on the page canvas
 * transferred as an OffscreenCanvas (see useLiquidGlass.js). Its frames go
 * straight to the compositor, so the page's own frames never wait on the GPU
 * shading the glass.
 *
 * in:  { probe } | { canvas } | { layer, src: url or ImageBitmap } | { frame }
 * out: { probe: ok } | { ready: ok } | { layer, uploaded } | { lost } | { restored }
 */
import { CONTEXT_ATTRS, createGlassRenderer } from './liquidGlassRenderer.js'

let renderer = null

// Draw only the newest frame, once per display frame: if shading falls behind
// (a slow GPU), the frames in between are dropped instead of queueing up.
let latest = null
let scheduled = false
const nextFrame = self.requestAnimationFrame?.bind(self) ?? ((fn) => setTimeout(fn, 0))
const drawLatest = () => {
  scheduled = false
  const f = latest
  latest = null
  if (f) renderer?.draw(f)
}

self.onmessage = ({ data }) => {
  if (data.frame) {
    latest = data.frame
    if (!scheduled) (scheduled = true), nextFrame(drawLatest)
    return
  }
  if (data.layer !== undefined) {
    const { layer, src } = data
    return void renderer?.upload(layer, src).then((uploaded) => self.postMessage({ layer, uploaded, ...(typeof src === 'string' && { src }) }))
  }
  if (data.probe) {
    // can this browser do WebGL2 in a worker at all? (before the page gives up its canvas)
    let ok = false
    try {
      const gl = new OffscreenCanvas(1, 1).getContext('webgl2', CONTEXT_ATTRS)
      ok = !!gl
      gl?.getExtension('WEBGL_lose_context')?.loseContext()
    } catch {}
    return void self.postMessage({ probe: ok })
  }
  if (data.canvas) {
    const canvas = data.canvas
    renderer = createGlassRenderer(canvas)
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault()
      self.postMessage({ lost: true })
    })
    canvas.addEventListener('webglcontextrestored', () => self.postMessage({ restored: renderer.init() }))
    self.postMessage({ ready: renderer.init() })
  }
}
