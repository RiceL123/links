import { useEventListener } from '@/composables/useEventListener.js'

// Must match scripts/make-cursors.mjs.
const LEAN_STEP = 15
const MAX_LEAN = 45
const CURSOR_WIDTH = 128 // widest generated variant

const SMOOTHING = 0.25 // weight of the newest movement in the velocity average
const MIN_SPEED = 3 // px per event below which she stops leaning
const SETTLE_MS = 160 // straighten up this long after the pointer stops
const MAX_JUMP = 200 // px between events; more means the pointer re-entered the window

/**
 * Make the hand-drawn cursor face and point the way the mouse travels.
 *
 * She faces left or right with horizontal travel, and leans her finger toward
 * the direction of travel by up to MAX_LEAN degrees (never upside down). When the
 * pointer slows or stops she straightens up again. Near the left/right edge she is
 * forced to face inward, because browsers won't draw a large cursor that hangs
 * outside the viewport.
 *
 * Only `html[data-cursor]` changes, and only when the variant changes;
 * src/assets/cursors/cursors.css (generated) maps each value to its image and
 * hotspot. Nothing re-renders.
 */
export function useCursorDirection() {
  let vx = 0
  let vy = 0
  let lastX = null
  let lastY = 0
  let facing = 'l'
  let current = 'l0'
  let settleTimer = 0

  const apply = (key) => {
    if (key === current) return
    current = key
    if (key === 'l0') delete document.documentElement.dataset.cursor
    else document.documentElement.dataset.cursor = key
  }

  // facing + lean (0 = upright). Near an edge she must face inward; if that's
  // against the direction of travel she stands upright rather than lean backwards.
  const choose = (x, lean) => {
    const forced = x > window.innerWidth - CURSOR_WIDTH ? 'r' : x < CURSOR_WIDTH ? 'l' : null
    if (forced && forced !== facing) return `${forced}0`
    return `${facing}${lean}`
  }

  useEventListener(
    () => window, // getter: nothing touches `window` until mount (SSR-safe)
    'pointermove',
    (e) => {
      if (e.pointerType !== 'mouse') return
      const { clientX: x, clientY: y } = e
      const dx = lastX === null ? 0 : x - lastX
      const dy = y - lastY
      if (Math.abs(dx) > MAX_JUMP || Math.abs(dy) > MAX_JUMP) {
        vx = vy = 0 // left the window and came back elsewhere: not real motion
      } else if (lastX !== null) {
        vx += (dx - vx) * SMOOTHING
        vy += (dy - vy) * SMOOTHING
      }
      lastX = x
      lastY = y

      let lean = 0
      if (Math.hypot(vx, vy) >= MIN_SPEED) {
        if (Math.abs(vx) > 0.5) facing = vx > 0 ? 'r' : 'l'
        // angle of travel away from straight up, 0..180°, toward the facing side
        const fromUp = (Math.atan2(Math.abs(vx), -vy) * 180) / Math.PI
        lean = Math.min(MAX_LEAN, Math.round(fromUp / LEAN_STEP) * LEAN_STEP)
      }
      apply(choose(x, lean))

      clearTimeout(settleTimer)
      settleTimer = setTimeout(() => {
        vx = vy = 0
        apply(choose(lastX, 0))
      }, SETTLE_MS)
    },
  )
}
