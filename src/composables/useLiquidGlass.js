import { computed, onBeforeUnmount, onMounted, ref, shallowReactive, toValue, useId } from 'vue'

/**
 * Liquid glass.
 *
 * Every glass element gets its own SVG filter whose displacement map is drawn
 * to match that element's exact size and border-radius (a convex squircle
 * bezel: neutral grey in the flat middle, ramping hard toward the rim). The
 * filter is used through `backdrop-filter: url(#id)`, so whatever is behind
 * the element bends around its edges, splits slightly into R/G/B at the rim
 * and is pushed to ~2x saturation.
 *
 * `backdrop-filter: url()` only renders in Chromium, so everywhere else the
 * `.liquid-glass` class in assets/glass.css falls back to blur + saturate.
 *
 * Filters are rendered by <GlassFilters /> (mount it once); the maps are only
 * regenerated when an element's size changes (ResizeObserver), never per frame.
 */

function detectRefraction() {
  if (typeof navigator === 'undefined' || typeof CSS === 'undefined') return false
  if (!CSS.supports('backdrop-filter', 'url(#a)')) return false
  // UA client hints only exist in Chromium (not Firefox, not any iOS browser).
  const brands = navigator.userAgentData?.brands
  return !!brands?.some((b) => /Chromium|Google Chrome|Microsoft Edge|Opera|Brave/i.test(b.brand))
}

export const supportsRefraction = detectRefraction()

/** id -> { id, w, h, map, scale, dispersion, blur, saturation } */
export const glassRegistry = shallowReactive(new Map())

/** set by <GlassFilters /> once it is in the DOM */
export const glassHostMounted = ref(false)

/**
 * Draw a displacement map for a w×h rounded rect.
 * R/G encode the x/y offset (0.5 = none). Vectors point inward, so the rim
 * samples the backdrop from further in: it looks magnified and bent around
 * the edge, like the thick convex edge of a lens.
 */
export function createDisplacementMap(w, h, radius, bezel) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  const img = ctx.createImageData(w, h)
  const data = img.data

  const hw = w / 2
  const hh = h / 2
  const r = Math.min(radius, hw, hh)
  const bx = hw - r
  const by = hh - r

  for (let y = 0; y < h; y++) {
    const py = y + 0.5 - hh
    const qy = Math.abs(py) - by
    for (let x = 0; x < w; x++) {
      const px = x + 0.5 - hw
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

      const i = (y * w + x) * 4
      let dx = 0
      let dy = 0
      const inside = -dist
      if (inside > -1 && inside < bezel) {
        // 0 at the rim … 1 where the flat top begins
        const t = Math.min(Math.max(inside / bezel, 0), 1)
        // convex bezel: bending follows the surface slope, steepest at the
        // rim and easing (cubically) to flat where it meets the top face.
        const s = 1 - t
        const m = s * s * s
        dx = -nx * m
        dy = -ny * m
      }
      data[i] = Math.round(127.5 + dx * 127.5)
      data[i + 1] = Math.round(127.5 + dy * 127.5)
      data[i + 2] = 128
      data[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  return canvas.toDataURL('image/png')
}

/**
 * @param target  template ref / element getter of the glass element
 * @param opts    { bezel = 16, scale = 40, dispersion = 0.12, blur = 0.6, saturation = 2, radius? }
 *                (radius defaults to the element's computed border-top-left-radius)
 * @returns { id, style, refracting } — bind `style` on the element (sets --lg-filter);
 *          `refracting` is true once the SVG refraction is live (Chromium only)
 */
export function useLiquidGlass(target, opts = {}) {
  const id = `lg-${useId()}`.replace(/[^\w-]/g, '')
  const ready = ref(false)
  let ro
  let lastKey = ''

  const update = (el, w, h) => {
    if (!w || !h) return
    const radius = opts.radius ?? (parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0)
    const key = `${w}x${h}r${radius}`
    if (key === lastKey) return
    lastKey = key
    const bezel = Math.max(2, Math.min(opts.bezel ?? 16, w / 2 - 1, h / 2 - 1))
    glassRegistry.set(id, {
      id,
      w,
      h,
      map: createDisplacementMap(w, h, radius, bezel),
      scale: opts.scale ?? 40,
      dispersion: opts.dispersion ?? 0.12,
      blur: opts.blur ?? 0.6,
      saturation: opts.saturation ?? 2,
    })
    ready.value = true
  }

  onMounted(() => {
    if (!supportsRefraction || typeof ResizeObserver === 'undefined') return
    const el = toValue(target)
    if (!el) return
    ro = new ResizeObserver(([entry]) => {
      const box = entry.borderBoxSize?.[0]
      update(el, Math.round(box ? box.inlineSize : el.offsetWidth), Math.round(box ? box.blockSize : el.offsetHeight))
    })
    ro.observe(el)
  })

  onBeforeUnmount(() => {
    ro?.disconnect()
    glassRegistry.delete(id)
  })

  const refracting = computed(() => ready.value && glassHostMounted.value)
  const style = computed(() => (refracting.value ? { '--lg-filter': `url(#${id})` } : undefined))

  return { id, style, refracting }
}
