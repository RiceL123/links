import { shallowRef } from 'vue'
import { useEventListener } from './useEventListener.js'

/**
 * Last pointer position + per-event velocity as a signal.
 * `onMove` (optional) fires synchronously for consumers that need every event.
 */
export function usePointer(onMove) {
  const pointer = shallowRef({ x: 0, y: 0, dx: 0, dy: 0, type: 'mouse' })
  let seen = false

  useEventListener(window, 'pointermove', (e) => {
    const prev = pointer.value
    const next = {
      x: e.clientX,
      y: e.clientY,
      dx: seen ? e.clientX - prev.x : 0,
      dy: seen ? e.clientY - prev.y : 0,
      type: e.pointerType,
    }
    seen = true
    pointer.value = next
    onMove?.(next, e)
  })

  return pointer
}
