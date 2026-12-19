import { computed, onBeforeUnmount, onMounted, ref, shallowReactive, toValue } from 'vue'

/**
 * Liquid glass.
 *
 * Each glass element is modelled as a pane with a thick convex bezel running
 * round its rounded-rect outline. For every pixel we take the bezel's surface
 * slope, refract a straight-down view ray through it and see how far sideways
 * it lands on the backdrop. That offset becomes a displacement map, so the
 * backdrop really bends: pinched into a thin band at the rim, stretched across
 * the bezel, slightly magnified under the flat top.
 *
 * Per distinct size the composable draws, once (ResizeObserver, never per frame):
 *   - a displacement map, used by an SVG filter that <GlassFilters /> renders
 *     and the element applies with `backdrop-filter: url(#id)`
 *   - a specular image (rim highlight lit from the top-left with a weaker
 *     bottom-right bounce, a faint rainbow fringe at the rim, an inner glow),
 *     painted as a plain CSS background via `--lg-specular`
 *
 * Perf: the backdrop moves every frame (parallax, cursor trail), so the filter
 * re-runs every frame. It is kept to one feDisplacementMap + one feColorMatrix
 * (saturation and brightness folded into a single matrix); everything static
 * (highlights, fringe) lives in the specular image instead of the filter, and
 * identically sized elements share one filter.
 *
 * `backdrop-filter: url()` only renders in Chromium, so everywhere else the
 * `.liquid-glass` class in assets/glass.css falls back to plain CSS.
 */

function detectRefraction() {
  if (typeof navigator === 'undefined' || typeof CSS === 'undefined') return false
  if (!CSS.supports('backdrop-filter', 'url(#a)')) return false
  // Safari/Firefox parse url() here but don't render SVG backdrop filters.
  // UA client hints only exist in Chromium (not Firefox, not any iOS browser).
  const brands = navigator.userAgentData?.brands
  return !!brands?.some((b) => /Chromium|Google Chrome|Microsoft Edge|Opera|Brave/i.test(b.brand))
}

export const supportsRefraction = detectRefraction()

/** filter id -> { id, w, h, map, specular, scale, matrix } */
export const glassRegistry = shallowReactive(new Map())

/** set by <GlassFilters /> once it is in the DOM */
export const glassHostMounted = ref(false)

/**
 * Bezel model (after https://liquidglass.archisvaze.com, which follows the
 * kube.io write-up): a convex squircle cross-section
 *   h(t) = (1 - (1 - t)^4)^(1/4),  t: 0 at the rim … 1 where the top goes flat
 * of height `thickness`. A view ray hitting the surface at slope angle a is
 * refracted to r = asin(sin a / IOR) and travels sideways
 *   D = h · thickness · (tan a − tan r)
 * before it reaches the backdrop. D is 0 at the very rim, shoots up just inside
 * it (the thin pinched band that makes the edge read as thick glass) and eases
 * back to 0 where the top is flat. IOR is exaggerated (real glass ≈ 1.5) so
 * the bend reads at UI sizes.
 */
const IOR = 3
const height = (t) => Math.pow(1 - Math.pow(1 - t, 4), 0.25)

/** inward sideways travel (px) of a ray entering the bezel at t */
function refractOffset(t, bezel, thickness) {
  const dt = 1e-3
  const slope = ((height(Math.min(t + dt, 1)) - height(t)) / dt) * (thickness / bezel)
  const a = Math.atan(slope)
  const r = Math.asin(Math.min(1, Math.sin(a) / IOR))
  return height(t) * thickness * (Math.tan(a) - Math.tan(r))
}

const smooth = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1)
  return t * t * (3 - 2 * t)
}

/** saturate + brightness + lift as one feColorMatrix (sRGB luma weights) */
function colorMatrix(saturation, brightness, lift) {
  const L = [0.2126, 0.7152, 0.0722]
  const rows = [0, 1, 2].map((i) =>
    [...L.map((l, j) => ((1 - saturation) * l + (i === j ? saturation : 0)) * brightness), 0, lift]
      .map((v) => +v.toFixed(4))
      .join(' '),
  )
  return [...rows, '0 0 0 1 0'].join('  ')
}

/**
 * Draw the maps for a w×h (CSS px) rounded rect.
 *   bezel       width of the curved rim (px)
 *   refraction  clamp for the inward bend (px)
 *   magnify     extra magnification of the whole pane (0.1 = 10 %)
 *   fringe      strength of the rainbow fringe painted at the rim (0..1)
 *   res         map pixels per CSS px (use the device pixel ratio so the bend
 *               doesn't stair-step on high-DPI screens)
 * Returns { map, specular, scale } where `scale` is the feDisplacementMap
 * scale that turns the encoded map back into pixels.
 */
export function createGlassMaps(w, h, { radius, bezel, refraction, magnify, fringe = 1, res = 1 }) {
  const hw = w / 2
  const hh = h / 2
  const r = Math.min(radius, hw, hh)
  const bx = hw - r
  const by = hh - r
  const thickness = 0.8 * bezel

  // refraction profile, normalised so its peak is 1. Right at the rim the raw
  // offset spikes far past the element (the squircle is vertical there); clamp
  // it so that band stays a thin pinch instead of a smeared mirror image.
  const profile = new Float32Array(257)
  let peak = 0
  for (let i = 0; i <= 256; i++) {
    profile[i] = Math.min(refractOffset(i / 256, bezel, thickness), refraction)
    peak = Math.max(peak, profile[i])
  }
  for (let i = 0; i <= 256; i++) profile[i] /= peak || 1

  const W = Math.round(w * res)
  const H = Math.round(h * res)
  const n = W * H
  const vx = new Float32Array(n)
  const vy = new Float32Array(n)
  const disp = new Uint8ClampedArray(n * 4)
  const spec = new Uint8ClampedArray(n * 4)
  let maxLen = 1

  // key light from the top-left, bounce from the bottom-right
  const L = Math.SQRT1_2

  for (let Y = 0; Y < H; Y++) {
    const py = (Y + 0.5) / res - hh
    const qy = Math.abs(py) - by
    for (let X = 0; X < W; X++) {
      const px = (X + 0.5) / res - hw
      const qx = Math.abs(px) - bx

      // signed distance to the rounded rect (negative inside) + outward normal
      let dist, nx, ny
      if (qx > 0 && qy > 0) {
        const len = Math.hypot(qx, qy)
        dist = len - r
        nx = (qx / len) * Math.sign(px)
        ny = (qy / len) * Math.sign(py)
      } else if (qx > qy) {
        dist = qx - r
        nx = Math.sign(px)
        ny = 0
      } else {
        dist = qy - r
        nx = 0
        ny = Math.sign(py)
      }
      const inside = Math.max(-dist, 0)
      const i = Y * W + X

      // flat-top magnification: sample closer to the centre
      let dx = -px * magnify
      let dy = -py * magnify

      // specular colour + alpha
      let cr = 255
      let cg = 255
      let cb = 255
      let a = 0

      if (inside < bezel) {
        const t = inside / bezel
        const p = profile[Math.round(t * 256)] * peak
        dx -= nx * p
        dy -= ny * p

        // crisp line right on the rim + a broad sheen over the bezel, both
        // brightest where the rim faces the light
        const facing = -(nx + ny) * L
        const lit = 0.3 + 0.7 * Math.max(0, facing) ** 1.5 + 0.4 * Math.max(0, -facing) ** 1.5
        const line = 1 - smooth(0.8, 2.4, inside)
        const sheen = (1 - t) ** 3 * 0.5
        a = (line + sheen) * lit

        // static dispersion fringe just inside the rim line: cool → warm,
        // strongest on the corners and the lit sides
        const band = smooth(1.6, 2.6, inside) * (1 - smooth(3.4, 5.5, inside))
        if (band > 0 && fringe > 0) {
          const k = smooth(1.8, 4.6, inside) // 0 = cool, 1 = warm
          const f = band * fringe * (0.3 + 0.7 * Math.abs(facing)) * 0.22
          cr = 140 + 115 * k
          cg = 200 - 40 * k
          cb = 255 - 75 * k
          a = Math.max(a, f) + f * 0.5
        }
      }
      // gentle inner glow pooling in the lower half of the pane
      a += 0.07 * smooth(-hh, hh, py) * smooth(0, bezel * 1.5, inside)

      spec[i * 4] = cr
      spec[i * 4 + 1] = cg
      spec[i * 4 + 2] = cb
      spec[i * 4 + 3] = Math.min(1, a) * 255

      vx[i] = dx
      vy[i] = dy
      maxLen = Math.max(maxLen, Math.abs(dx), Math.abs(dy))
    }
  }

  for (let i = 0; i < n; i++) {
    disp[i * 4] = Math.round(127.5 + (vx[i] / maxLen) * 127.5)
    disp[i * 4 + 1] = Math.round(127.5 + (vy[i] / maxLen) * 127.5)
    disp[i * 4 + 2] = 128
    disp[i * 4 + 3] = 255
  }

  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  const toURL = (data) => {
    ctx.putImageData(new ImageData(data, W, H), 0, 0)
    return canvas.toDataURL('image/png')
  }

  // feDisplacementMap: offset = scale * (C - 0.5), C in 0..1
  return { map: toURL(disp), specular: toURL(spec), scale: maxLen * 2 }
}

/**
 * Filters are shared: every element with the same size, radius and options
 * (e.g. all the cards in the grid) points at one filter.
 * key -> { id, refs }
 */
const shared = new Map()
let nextId = 0

function acquire(key, build) {
  let s = shared.get(key)
  if (!s) {
    s = { id: `lg-${nextId++}`, refs: 0 }
    shared.set(key, s)
    glassRegistry.set(s.id, { id: s.id, ...build() })
  }
  s.refs++
  return s.id
}

function release(key) {
  const s = key && shared.get(key)
  if (!s || --s.refs > 0) return
  shared.delete(key)
  glassRegistry.delete(s.id)
}

/**
 * @param target  template ref / element getter of the glass element
 * @param opts    {
 *   bezel      = 0.45  rim width, as a fraction of the shorter side (or px if > 1)
 *   refraction = 0.6   clamp for the bend, as a fraction of the bezel (or px if > 1)
 *   magnify    = 0.1   magnification of the flat top
 *   fringe     = 1     rainbow fringe at the rim (0 = off)
 *   saturation = 1.9, brightness = 1.06
 *   radius?    defaults to the element's computed border-top-left-radius
 * }
 * @returns { style, refracting } — bind `style` on the element (sets --lg-filter
 *          and --lg-specular); `refracting` is true once the SVG refraction is
 *          live (Chromium only)
 */
export function useLiquidGlass(target, opts = {}) {
  const filterId = ref('')
  let ro
  let key = ''

  const update = (el, w, h) => {
    if (!w || !h) return
    const radius = opts.radius ?? (parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0)
    // maps are drawn at the device pixel ratio (capped: 2x is already smooth)
    const res = Math.min(Math.ceil(globalThis.devicePixelRatio || 1), 2)
    const next = `${w}x${h}r${radius}@${res}${JSON.stringify(opts)}`
    if (next === key) return
    const prev = key
    key = next

    filterId.value = acquire(key, () => {
      const short = Math.min(w, h)
      const b = opts.bezel ?? 0.45
      const bezel = Math.max(2, Math.min(b > 1 ? b : b * short, short / 2 - 1))
      const rf = opts.refraction ?? 0.6
      const maps = createGlassMaps(w, h, {
        radius,
        bezel,
        refraction: rf > 1 ? rf : rf * bezel,
        magnify: opts.magnify ?? 0.1,
        fringe: opts.fringe ?? 1,
        res,
      })
      return { w, h, ...maps, matrix: colorMatrix(opts.saturation ?? 1.9, opts.brightness ?? 1.06, 0.015) }
    })
    release(prev)
  }

  onMounted(() => {
    if (!supportsRefraction || typeof ResizeObserver === 'undefined') return
    const el = toValue(target)
    if (!el) return
    ro = new ResizeObserver(([entry]) => {
      // border-box size ignores transforms, which is what the filter needs:
      // backdrop-filter works in the element's own (untransformed) space
      const box = entry.borderBoxSize?.[0]
      update(el, Math.round(box ? box.inlineSize : el.offsetWidth), Math.round(box ? box.blockSize : el.offsetHeight))
    })
    ro.observe(el)
  })

  onBeforeUnmount(() => {
    ro?.disconnect()
    release(key)
    key = ''
  })

  const refracting = computed(() => !!filterId.value && glassHostMounted.value)
  const style = computed(() => {
    const g = refracting.value && glassRegistry.get(filterId.value)
    return g ? { '--lg-filter': `url(#${g.id})`, '--lg-specular': `url(${g.specular})` } : undefined
  })

  return { style, refracting }
}
