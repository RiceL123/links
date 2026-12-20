import { onBeforeUnmount, onMounted, toValue } from 'vue'
import { glassElementsMoved } from './useLiquidGlass.js'

// With the gyro, cards tilt like the mouse hover does (.link[data-gyro] shares the .link.tracking
// rule): the card nearest the screen's centre tilts the most, cards toward the edges barely move.
const EDGE_WEIGHT = 0.05 // share of the centre's tilt a card at the screen's edge gets
const FALLOFF = 1.6 // >1 makes the tilt drop off faster away from the centre
const HOVER_DEG = 10 // degrees of tilt across a card in the hover rule: (--px - 0.5) * 10deg

const cards = new Set()
let centers = null // card -> [x, y] page-coordinate centre of its untranslated layout box
let view = null
let shifted = false

const invalidate = () => {
  centers = null
  view = null
}
let listening = false
const listen = () => {
  if (listening) return
  listening = true
  addEventListener('resize', invalidate, { passive: true })
  new ResizeObserver(invalidate).observe(document.body)
}

const reset = (el) => {
  if (!('gyro' in el.dataset)) return
  delete el.dataset.gyro
  el.style.removeProperty('--px')
  el.style.removeProperty('--py')
  el.style.translate = ''
}

const centerOf = (el) => {
  let x = el.offsetWidth / 2
  let y = el.offsetHeight / 2
  for (let e = el; e; e = e.offsetParent) {
    x += e.offsetLeft
    y += e.offsetTop
  }
  return [x, y]
}

// rx, ry: degrees of tilt (rotateX, rotateY) and dx, dy: px of slide, for a card at the very centre
export function applyCardParallax(rx, ry, dx = 0, dy = 0) {
  const on = Math.abs(rx) + Math.abs(ry) + Math.abs(dx) + Math.abs(dy) > 0.01
  if (!on && !shifted) return
  centers ??= new Map([...cards].map((el) => [el, centerOf(el)]))
  view ??= [innerWidth, innerHeight]
  const [vw, vh] = view
  const cx = scrollX + vw / 2
  const cy = scrollY + vh / 2
  const reach = Math.hypot(vw, vh) / 2
  for (const [el, [x, y]] of centers) {
    if (!on) {
      reset(el)
      continue
    }
    const d = Math.min(Math.hypot(x - cx, y - cy) / reach, 1)
    const w = EDGE_WEIGHT + (1 - EDGE_WEIGHT) * (1 - d) ** FALLOFF
    el.style.setProperty('--px', (0.5 + (ry * w) / HOVER_DEG).toFixed(3))
    el.style.setProperty('--py', (0.5 - (rx * w) / HOVER_DEG).toFixed(3))
    el.style.translate = `${(dx * w).toFixed(2)}px ${(dy * w).toFixed(2)}px`
    el.dataset.gyro = ''
  }
  shifted = on
  glassElementsMoved(...centers.keys())
}

export function useCardParallax(target) {
  let el = null
  onMounted(() => {
    el = toValue(target)
    if (!el) return
    listen()
    cards.add(el)
    invalidate()
  })
  onBeforeUnmount(() => {
    if (!el) return
    cards.delete(el)
    reset(el)
    invalidate()
  })
}
