import { useEventListener } from '@/composables/useEventListener.js'

// Width of the hand-drawn cursor art (src/assets/cursor*.png).
const CURSOR_WIDTH = 128
// Leave the flipped zone a little further left than where it starts, so the
// cursor doesn't flicker when the pointer hovers right on the boundary.
const HYSTERESIS = 32

/**
 * Browsers won't draw a custom cursor bigger than 32×32 if any of it would hang
 * outside the viewport. Ours points up-left and extends 128px to the right of
 * its tip, so near the right edge it vanishes. When the pointer gets that close,
 * flag <html> so main.css swaps in the mirrored art (tip on the right, extending
 * left). Only the attribute changes: CSS does the rest, nothing re-renders.
 */
export function useCursorFlip() {
  let flipped = false

  useEventListener(
    () => window, // a getter, so nothing touches `window` until mount (SSR-safe)
    'pointermove',
    (e) => {
      if (e.pointerType !== 'mouse') return
      const edge = window.innerWidth - CURSOR_WIDTH
      const next = e.clientX > (flipped ? edge - HYSTERESIS : edge)
      if (next === flipped) return
      flipped = next
      document.documentElement.toggleAttribute('data-cursor-flip', flipped)
    },
  )
}
