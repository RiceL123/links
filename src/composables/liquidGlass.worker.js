import { CONTEXT_ATTRS, createGlassRenderer } from './liquidGlassRenderer.js'

let renderer = null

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
