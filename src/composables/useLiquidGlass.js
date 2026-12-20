import { onBeforeUnmount, onMounted, readonly, shallowRef, toValue } from 'vue'
import { FRAME } from './liquidGlassFrame.js'



const hooks = new Set()
let raf = 0

export function requestGlassFrame() {
  if (typeof requestAnimationFrame !== 'undefined') raf ||= requestAnimationFrame(frame)
}

export function onGlassFrame(fn) {
  hooks.add(fn)
  return () => hooks.delete(fn)
}

let staleAll = true

function frame(now) {
  raf = 0
  let more = false
  for (const fn of hooks) more = fn(now) || more
  const lastMoving = moving
  const lastHolding = holding
  moving = new Set()
  holding = new Set()
  const deps = watched()
  for (const a of document.getAnimations()) {
    const el = a.effect?.target
    if (a.playState !== 'running' || !deps.has(el)) continue
    if (a.currentTime < (a.effect.getTiming().delay || 0)) holding.add(el)
    else moving.add(el)
  }
  dirty.clear()
  for (const el of moving) dirty.add(el)
  for (const el of lastMoving) dirty.add(el)
  for (const el of holding) if (!lastHolding.has(el)) dirty.add(el)
  for (const el of touched) dirty.add(el)
  touched.clear()
  read.clear()
  if (draw()) more ||= moving.size > 0
  if (more) requestGlassFrame()
}

let moving = new Set()
let holding = new Set()
const touched = new Set()
const dirty = new Set()
const read = new Set()
const matrices = new WeakMap()
const opacities = new WeakMap()
const fixedEls = new WeakMap()
const changed = (el) => staleAll || dirty.has(el)
const isStale = (el) => changed(el) && !read.has(el)

export function glassElementsMoved(...els) {
  for (const el of els) el && touched.add(el)
}

let watchedEls = null
const watched = () =>
  (watchedEls ??= new Set([...[...glassEls.values()].flatMap((g) => g.fade), ...layers.flatMap((L) => [...L.chain, ...L.fade])].filter(Boolean)))

function invalidate() {
  staleAll = true
  requestGlassFrame()
}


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


const glassEls = new Map()
let layers = []
const sources = [null, null, null, null]
let canvas = null
let renderer = null
let worker = null
let ready = false
let viewport = [0, 0]

const active = shallowRef(false)
export const glassActive = readonly(active)

function upload(i) {
  const img = sources[i]
  if (!img) return
  const src = img.currentSrc || img.src
  if (renderer) renderer.upload(i, src).then((ok) => (ok || (img === sources[i] && renderer?.upload(i, img)), requestGlassFrame()))
  else worker?.postMessage({ layer: i, src })
}

function uploadFailed(i, src) {
  const img = sources[i]
  if (!img || !worker || src !== (img.currentSrc || img.src)) return
  createImageBitmap(img, { premultiplyAlpha: 'premultiply' }).then(
    (bitmap) => (img === sources[i] && worker ? worker.postMessage({ layer: i, src: bitmap }, [bitmap]) : bitmap.close()),
    () => {},
  )
}

export function setGlassLayerSource(i, img) {
  sources[i] = img
  upload(i)
  requestGlassFrame()
}

export function setGlassLayers(list) {
  layers = list
  watchedEls = null
  requestGlassFrame()
}

function matrixOf(el, cs) {
  if (isStale(el) || !matrices.has(el)) {
    cs ??= getComputedStyle(el)
    matrices.set(el, ownMatrix(cs))
    opacities.set(el, +cs.opacity)
    fixedEls.set(el, cs.position === 'fixed')
    read.add(el)
  }
  return matrices.get(el)
}
const opacityOf = (els) => {
  let o = 1
  for (const el of els) {
    matrixOf(el)
    o *= opacities.get(el)
  }
  return o
}

// Positions are kept in page coordinates (viewport + scroll at measure time), so
// scrolling only needs the current scroll offset subtracted, not a re-measure.
// Elements inside a position: fixed ancestor don't move with scroll.
const scrollPos = () => [globalThis.scrollX || 0, globalThis.scrollY || 0]

function measure(el, g) {
  const cs = getComputedStyle(el)
  const own = matrixOf(el, cs)
  const pts = [apply(own, 0, 0), apply(own, g.w, 0), apply(own, 0, g.h), apply(own, g.w, g.h)]
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  const opacity = opacityOf(g.fade)
  if (staleAll || !g.origin || g.fade.slice(1).some(changed)) {
    g.fixed = g.fade.some((e) => fixedEls.get(e))
    const [sx, sy] = g.fixed ? [0, 0] : scrollPos()
    const rect = el.getBoundingClientRect()
    g.origin = [rect.left + sx - Math.min(...xs), rect.top + sy - Math.min(...ys)]
  }
  const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
  const radius = Math.min(parseFloat(cs.borderTopLeftRadius) || 0, g.w / 2, g.h / 2)
  return { own, box, radius, opacity }
}

function place(g, [sx, sy]) {
  const [px, py] = g.origin
  const ox = g.fixed ? px : px - sx
  const oy = g.fixed ? py : py - sy
  const m = g.m
  if (m.at?.[0] !== ox || m.at[1] !== oy) {
    m.at = [ox, oy]
    m.fwd = mul(move(ox, oy), m.own)
    m.inv = inv(m.fwd)
    m.rect = { left: ox + m.box[0], top: oy + m.box[1], right: ox + m.box[2], bottom: oy + m.box[3] }
  }
  return m
}

function draw() {
  if (!ready) return false
  const [vw, vh] = viewport
  const px = Math.min(globalThis.devicePixelRatio || 1, 2)

  const f = new Float32Array(FRAME.GLASS_START + glassEls.size * FRAME.GLASS)
  f.set([Math.round(vw * px), Math.round(vh * px), vw, vh, 0])
  if (layers.length && vw && vh) {
    layers.forEach((L, i) => {
      const o = sources[i] && L.chain.every((e) => e?.isConnected) ? opacityOf(L.fade) : 0
      f[FRAME.ALPHA + i] = o
      if (!o) return f.set(I3, FRAME.UV + i * 9)
      const box = L.chain.at(-1)
      if (staleAll || !L.size) L.size = [box.offsetWidth, box.offsetHeight]
      const [w, h] = L.size
      const dh = Math.max(w / L.aspect, h)
      const dw = dh * L.aspect
      const cover = [1 / dw, 0, (dw - w) / 2 / dw, 0, 1 / dh, (dh - h) / 2 / dh, 0, 0, 1]
      let m = I3
      for (const el of L.chain) m = mul(m, matrixOf(el))
      f.set(mul(cover, inv(m)), FRAME.UV + i * 9)
    })

    let n = 0
    const scroll = scrollPos()
    for (const [el, g] of glassEls) {
      if (!g.w || !g.h || !el.isConnected) continue
      if (!g.m || g.fade.some(changed)) g.m = measure(el, g)
      const { fwd, rect, radius, opacity: op } = place(g, scroll)
      if (op < 0.004) continue
      const x0 = Math.max(0, Math.floor(rect.left) - 1)
      const y0 = Math.max(0, Math.floor(rect.top) - 1)
      const x1 = Math.min(vw, Math.ceil(rect.right) + 1)
      const y1 = Math.min(vh, Math.ceil(rect.bottom) + 1)
      if (x1 <= x0 || y1 <= y0) continue
      const o = g.opts
      const bezel = Math.max(1, Math.min(o.bezel ?? radius - 1, radius - 1, Math.min(g.w, g.h) / 2 - 1))
      f.set([
        x0, y0, x1 - x0, y1 - y0, ...fwd, ...g.m.inv, g.w, g.h,
        radius, bezel, (o.thickness ?? 2.6) * bezel, o.ior ?? 3, (o.maxDisplacement ?? 2.5) * bezel, o.dispersion ?? 0.08, op,
        o.saturation ?? 1.4, o.brightness ?? 1.06, o.specular ?? 0,
      ], FRAME.GLASS_START + n++ * FRAME.GLASS)
    }
    f[4] = n
  }
  staleAll = false

  if (worker) worker.postMessage({ frame: f }, [f.buffer])
  else if (!renderer.draw(f)) return false
  if (!active.value) active.value = true
  return true
}

export function attachGlassCanvas(el) {
  canvas = el
  const kick = () => requestGlassFrame()
  const lost = () => {
    ready = false
    active.value = false
  }
  const restored = (ok) => {
    ready = ok
    if (ok) invalidate()
  }
  const measureViewport = () => canvas && (viewport = [canvas.clientWidth, canvas.clientHeight])
  const ro = new ResizeObserver(() => {
    measureViewport()
    invalidate()
  })
  const live = () => {
    ready = true
    measureViewport()
    document.addEventListener('transitionrun', kick, true)
    document.addEventListener('transitionstart', kick, true)
    document.addEventListener('animationstart', kick, true)
    addEventListener('scroll', kick, { passive: true })
    ro.observe(canvas)
    sources.forEach((_, i) => upload(i))
    invalidate()
  }
  const onMainThread = async () => {
    worker?.terminate()
    worker = null
    const { createGlassRenderer } = await import('./liquidGlassRenderer.js')
    if (!canvas) return
    renderer = createGlassRenderer(canvas)
    if (!renderer.init()) return void (renderer = null)
    canvas.addEventListener('webglcontextlost', onLostEvent)
    canvas.addEventListener('webglcontextrestored', onRestoredEvent)
    live()
  }
  const onLostEvent = (e) => {
    e.preventDefault()
    lost()
  }
  const onRestoredEvent = () => restored(renderer.init())
  const start = () => {
    if (!canvas) return
    if (!canvas.transferControlToOffscreen || typeof Worker === 'undefined') return onMainThread()
    try {
      worker = new Worker(new URL('./liquidGlass.worker.js', import.meta.url), { type: 'module' })
    } catch {
      return onMainThread()
    }
    worker.onerror = () => !ready && onMainThread()
    worker.onmessage = ({ data }) => {
      if ('probe' in data) {
        if (!data.probe || !canvas) return onMainThread()
        const offscreen = canvas.transferControlToOffscreen()
        worker.postMessage({ canvas: offscreen }, [offscreen])
      } else if ('ready' in data) {
        if (data.ready) live()
      } else if ('layer' in data) {
        if (data.uploaded) requestGlassFrame()
        else if (typeof data.src === 'string') uploadFailed(data.layer, data.src)
      } else if (data.lost) lost()
      else if ('restored' in data) restored(data.restored)
    }
    worker.postMessage({ probe: true })
  }
  const idle = globalThis.requestIdleCallback
  const handle = idle ? idle(start, { timeout: 1500 }) : setTimeout(start, 200)

  return () => {
    ;(idle ? cancelIdleCallback : clearTimeout)(handle)
    ro.disconnect()
    canvas?.removeEventListener('webglcontextlost', onLostEvent)
    canvas?.removeEventListener('webglcontextrestored', onRestoredEvent)
    document.removeEventListener('transitionrun', kick, true)
    document.removeEventListener('transitionstart', kick, true)
    document.removeEventListener('animationstart', kick, true)
    removeEventListener('scroll', kick)
    worker?.terminate()
    worker = null
    renderer = null
    ready = false
    canvas = null
    active.value = false
  }
}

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
    watchedEls = null
    ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.target !== el) continue
        const box = entry.borderBoxSize?.[0]
        g.w = box ? box.inlineSize : el.offsetWidth
        g.h = box ? box.blockSize : el.offsetHeight
      }
      invalidate()
    })
    for (const e of fade) ro.observe(e)
  })
  onBeforeUnmount(() => {
    ro?.disconnect()
    if (el) glassEls.delete(el)
    watchedEls = null
    invalidate()
  })
  return { refracting: glassActive }
}
