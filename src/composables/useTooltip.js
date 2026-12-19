import { onScopeDispose, shallowRef } from 'vue'
import { useEventListener } from '@/composables/useEventListener.js'

const SHOW_DELAY = 380
const WARM_MS = 400
const HIDE_GRACE = 140
const GAP = 12
const MARGIN = 8

let lastClosed = -Infinity
let closeOpen = null

export function useTooltip(anchor, tip) {
  const open = shallowRef(false)
  const seen = shallowRef(false)
  const below = shallowRef(false)
  const shift = shallowRef(0)
  let showTimer = 0
  let hideTimer = 0

  const place = () => {
    const a = anchor.value.getBoundingClientRect()
    const { offsetWidth: w, offsetHeight: h } = tip.value
    below.value = a.top - GAP - h < MARGIN && window.innerHeight - a.bottom > a.top
    const left = a.left + a.width / 2 - w / 2
    shift.value = Math.round(Math.min(Math.max(left, MARGIN), window.innerWidth - MARGIN - w) - left)
  }

  const close = () => {
    clearTimeout(showTimer)
    clearTimeout(hideTimer)
    if (!open.value) return
    open.value = false
    lastClosed = performance.now()
    if (closeOpen === close) closeOpen = null
  }

  const reveal = () => {
    if (closeOpen && closeOpen !== close) closeOpen()
    closeOpen = close
    place()
    open.value = true
  }

  const show = (immediately = false) => {
    clearTimeout(hideTimer)
    seen.value = true
    if (open.value) return
    clearTimeout(showTimer)
    if (immediately || closeOpen || performance.now() - lastClosed < WARM_MS) reveal()
    else showTimer = setTimeout(reveal, SHOW_DELAY)
  }

  const hideSoon = () => {
    clearTimeout(showTimer)
    clearTimeout(hideTimer)
    hideTimer = setTimeout(close, HIDE_GRACE)
  }

  const keyboardFocused = () => anchor.value?.matches(':focus-visible')

  useEventListener(() => window, 'keydown', (e) => {
    if (e.key === 'Escape' && open.value) close()
  })

  onScopeDispose(close)

  return {
    open,
    seen,
    below,
    shift,
    onPointerEnter: (e) => e.pointerType !== 'touch' && show(),
    onPointerLeave: () => !keyboardFocused() && hideSoon(),
    onFocus: () => keyboardFocused() && show(true),
    onBlur: close,
    onPointerDown: close,
  }
}
