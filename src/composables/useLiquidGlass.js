import { onBeforeUnmount, onMounted, readonly, shallowRef, toValue } from 'vue'
import { FRAME } from './liquidGlassFrame.js'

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
 * The shader (refraction after archisvaze/liquid-glass) is in
 * liquidGlassRenderer.js.
 *
 * Cost: frames are drawn on demand only — while the parallax moves, while a
 * CSS animation/transition runs, on scroll/resize/texture upload. Idle = no
 * frames, and nothing else on the page (counter, cursor trail) makes the
 * canvas redraw. Only the glass rects are shaded (one quad each), no maps or
 * per-size work at all. WebGL is set up after first paint, when the browser is
 * idle, in a worker on an OffscreenCanvas where possible (see below), so the
 * shading never holds up the page's own frames. Without WebGL2 (or after a context loss) `glassActive` is false and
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
  // the elements the glass depends on that have a running CSS animation or
  // transition (finished animations with a fill mode stay listed, hence the
  // playState test): keep drawing while there are any, and only re-read the
  // ones they move. Animations elsewhere on the page don't matter. One still
  // waiting out its delay holds its pose: it is read once, and its
  // animationstart restarts the loop when it does begin to move.
  const lastMoving = moving
  const lastHolding = holding
  moving = new Set()
  holding = new Set()
  // (one document-wide query: per-element getAnimations() costs far more)
  const deps = watched()
  for (const a of document.getAnimations()) {
    const el = a.effect?.target
    if (a.playState !== 'running' || !deps.has(el)) continue
    if (a.currentTime < (a.effect.getTiming().delay || 0)) holding.add(el)
    else moving.add(el)
  }
  // re-read an element when it moves, once more after it stops, when it
  // starts holding a pose, and when something says it was moved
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
const touched = new Set() // see glassElementsMoved
const dirty = new Set() // this frame: elements to read again
const read = new Set() // this frame: elements already read again
const matrices = new WeakMap() // el -> own transform, as last read
const opacities = new WeakMap() // el -> opacity, as last read
const changed = (el) => staleAll || dirty.has(el)
const isStale = (el) => changed(el) && !read.has(el)

/**
 * Tell the glass these elements' transforms/opacity just changed without a
 * CSS animation or transition (e.g. a transform written from script each
 * frame, inside an onGlassFrame hook).
 */
export function glassElementsMoved(...els) {
  for (const el of els) el && touched.add(el)
}

// every element whose transform or opacity the glass reproduces
let watchedEls = null
const watched = () =>
  (watchedEls ??= new Set([...[...glassEls.values()].flatMap((g) => g.fade), ...layers.flatMap((L) => [...L.chain, ...L.fade])].filter(Boolean)))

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

/* ---------------------------------------------------------------- renderer */
// The WebGL side lives in liquidGlassRenderer.js. Where the browser can, it
// runs in a worker on the canvas transferred as an OffscreenCanvas: the page
// then never waits on the GPU (a WebGL canvas on the main thread makes every
// page frame wait at commit until the glass is shaded, which on a slow or
// software GPU means hundreds of ms per frame). Otherwise it runs right here.
// Either way this side measures the DOM and sends one Float32Array per frame.

const glassEls = new Map() // el -> { opts, w, h, fade: [el, …ancestors] }
let layers = [] // set by Backdrop.vue, see setGlassLayers
const sources = [null, null, null, null] // decoded <img> per layer
let canvas = null
let renderer = null // main-thread renderer, or …
let worker = null // … the worker that renders
let ready = false
let viewport = [0, 0] // the canvas's css size

const active = shallowRef(false)
/** true while the WebGL glass is live (otherwise the CSS fallback shows) */
export const glassActive = readonly(active)

// The renderer fetches the layer's image again (from the HTTP cache) and
// decodes it itself, off the main thread: handing it the <img> would decode a
// second copy synchronously, here.
function upload(i) {
  const img = sources[i]
  if (!img) return
  const src = img.currentSrc || img.src
  if (renderer) renderer.upload(i, src).then((ok) => (ok || (img === sources[i] && renderer?.upload(i, img)), requestGlassFrame()))
  else worker?.postMessage({ layer: i, src })
}

// the worker couldn't fetch/decode it: decode here instead, as a last resort
function uploadFailed(i, src) {
  const img = sources[i]
  if (!img || !worker || src !== (img.currentSrc || img.src)) return
  createImageBitmap(img, { premultiplyAlpha: 'premultiply' }).then(
    (bitmap) => (img === sources[i] && worker ? worker.postMessage({ layer: i, src: bitmap }, [bitmap]) : bitmap.close()),
    () => {},
  )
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
  watchedEls = null
  requestGlassFrame()
}

// an element's own transform and opacity, read again only when it may have changed
function matrixOf(el, cs) {
  if (isStale(el) || !matrices.has(el)) {
    cs ??= getComputedStyle(el)
    matrices.set(el, ownMatrix(cs))
    opacities.set(el, +cs.opacity)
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

/** where a glass element is on screen (local px -> screen css px) and how opaque */
function measure(el, g) {
  const cs = getComputedStyle(el)
  const own = matrixOf(el, cs)
  const pts = [apply(own, 0, 0), apply(own, g.w, 0), apply(own, 0, g.h), apply(own, g.w, g.h)]
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  // Where the untransformed box sits on screen (ancestors' translation
  // included) only changes with layout, scroll or an ancestor moving: then the
  // bounding rect, the box round the transformed corners, pins it down. In
  // between (the element's own animation) it is reused, so a frame needs no
  // layout.
  if (staleAll || !g.origin || g.fade.slice(1).some(changed)) {
    const rect = el.getBoundingClientRect()
    g.origin = [rect.left - Math.min(...xs), rect.top - Math.min(...ys)]
  }
  const [ox, oy] = g.origin
  const rect = { left: ox + Math.min(...xs), top: oy + Math.min(...ys), right: ox + Math.max(...xs), bottom: oy + Math.max(...ys) }
  const fwd = mul(move(ox, oy), own)
  const radius = Math.min(parseFloat(cs.borderTopLeftRadius) || 0, g.w / 2, g.h / 2)
  return { fwd, inv: inv(fwd), rect, radius, opacity: opacityOf(g.fade) }
}

/** measure what moved and send the frame; returns false when there is nothing to draw with */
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
      if (staleAll || !L.size) L.size = [box.offsetWidth, box.offsetHeight] // resizes come with staleAll
      const [w, h] = L.size
      // object-fit / background-size: cover, centred
      const dh = Math.max(w / L.aspect, h)
      const dw = dh * L.aspect
      const cover = [1 / dw, 0, (dw - w) / 2 / dw, 0, 1 / dh, (dh - h) / 2 / dh, 0, 0, 1]
      let m = I3
      for (const el of L.chain) m = mul(m, matrixOf(el))
      f.set(mul(cover, inv(m)), FRAME.UV + i * 9)
    })

    let n = 0
    for (const [el, g] of glassEls) {
      if (!g.w || !g.h || !el.isConnected) continue
      // re-measure only what may have moved: everything after a scroll/resize,
      // else elements (or their ancestors) that are animating, plus one last
      // time on the frame after their animation ends
      if (!g.m || g.fade.some(changed)) g.m = measure(el, g)
      const { fwd, rect, radius, opacity: op } = g.m
      if (op < 0.004) continue
      const x0 = Math.max(0, Math.floor(rect.left) - 1)
      const y0 = Math.max(0, Math.floor(rect.top) - 1)
      const x1 = Math.min(vw, Math.ceil(rect.right) + 1)
      const y1 = Math.min(vh, Math.ceil(rect.bottom) + 1)
      if (x1 <= x0 || y1 <= y0) continue
      const o = g.opts
      const bezel = Math.max(1, Math.min(o.bezel ?? radius - 1, radius - 1, Math.min(g.w, g.h) / 2 - 1))
      // prettier-ignore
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

/**
 * Backdrop.vue hands over its canvas once mounted (client only). WebGL is set
 * up when the browser is next idle, after first paint. Returns a cleanup.
 */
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
  // the canvas's css size, kept here so a frame never has to ask for layout
  // (read when a resize is reported, when layout is up to date anyway)
  const measureViewport = () => canvas && (viewport = [canvas.clientWidth, canvas.clientHeight])
  const ro = new ResizeObserver(() => {
    measureViewport()
    invalidate()
  })
  const live = () => {
    ready = true
    measureViewport()
    // anything starting to animate (intro, hover tilt, links toggle) restarts the loop
    document.addEventListener('transitionrun', kick, true)
    document.addEventListener('transitionstart', kick, true) // (one that waited out a delay)
    document.addEventListener('animationstart', kick, true)
    addEventListener('scroll', invalidate, { passive: true })
    ro.observe(canvas)
    sources.forEach((_, i) => upload(i))
    invalidate()
  }
  // no worker WebGL2: render on the page's own canvas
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
        // the canvas is the worker's now: if its WebGL fails, the CSS glass stays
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
    removeEventListener('scroll', invalidate)
    worker?.terminate()
    worker = null
    renderer = null
    ready = false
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
 *   dispersion = 0.08, saturation = 1.4, brightness = 1.06, specular = 0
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
    watchedEls = null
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
    watchedEls = null
    invalidate()
  })
  return { refracting: glassActive }
}
