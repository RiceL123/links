import { onScopeDispose } from 'vue'
import { useEventListener } from '@/composables/useEventListener.js'

const LEAN_STEP = 15
const MAX_LEAN = 45
const CURSOR_WIDTH = 128

const SMOOTHING = 0.25
const MIN_SPEED = 3
const SETTLE_MS = 120
const EASE_STEP_MS = 90
const MAX_JUMP = 200

export function useCursorDirection() {
  let vx = 0
  let vy = 0
  let lastX = null
  let lastY = 0
  let facing = 'l'
  let shown = { side: 'l', lean: 0 }
  let target = 0
  let settleTimer = 0
  let easeTimer = 0

  const render = () => {
    const key = `${shown.side}${shown.lean}`
    if (key === 'l0') delete document.documentElement.dataset.cursor
    else document.documentElement.dataset.cursor = key
  }

  const stepDown = () => {
    easeTimer = 0
    if (shown.lean <= target) return
    shown = { ...shown, lean: shown.lean - LEAN_STEP }
    render()
    if (shown.lean > target) easeTimer = setTimeout(stepDown, EASE_STEP_MS)
  }

  const setPose = ([side, lean]) => {
    if (side !== shown.side || lean >= shown.lean) {
      clearTimeout(easeTimer)
      easeTimer = 0
      if (side === shown.side && lean === shown.lean) return
      shown = { side, lean }
      render()
      return
    }
    target = lean
    if (!easeTimer) easeTimer = setTimeout(stepDown, EASE_STEP_MS)
  }

  const choose = (x, lean) => {
    const forced = x > window.innerWidth - CURSOR_WIDTH ? 'r' : x < CURSOR_WIDTH ? 'l' : null
    if (forced && forced !== facing) return [forced, 0]
    return [facing, lean]
  }

  onScopeDispose(() => {
    clearTimeout(settleTimer)
    clearTimeout(easeTimer)
  })

  useEventListener(
    () => window,
    'pointermove',
    (e) => {
      if (e.pointerType !== 'mouse') return
      const { clientX: x, clientY: y } = e
      const dx = lastX === null ? 0 : x - lastX
      const dy = y - lastY
      if (Math.abs(dx) > MAX_JUMP || Math.abs(dy) > MAX_JUMP) {
        vx = vy = 0
      } else if (lastX !== null) {
        vx += (dx - vx) * SMOOTHING
        vy += (dy - vy) * SMOOTHING
      }
      lastX = x
      lastY = y

      let lean = 0
      if (Math.hypot(vx, vy) >= MIN_SPEED) {
        if (Math.abs(vx) > 0.5) facing = vx > 0 ? 'r' : 'l'
        const fromUp = (Math.atan2(Math.abs(vx), -vy) * 180) / Math.PI
        lean = Math.min(MAX_LEAN, Math.round(fromUp / LEAN_STEP) * LEAN_STEP)
      }
      setPose(choose(x, lean))

      clearTimeout(settleTimer)
      settleTimer = setTimeout(() => {
        vx = vy = 0
        setPose(choose(lastX, 0))
      }, SETTLE_MS)
    },
  )
}
