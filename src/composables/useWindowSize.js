import { shallowRef } from 'vue'
import { useEventListener } from './useEventListener.js'

/** Viewport size + devicePixelRatio as signals. */
export function useWindowSize() {
  const read = () => ({
    width: window.innerWidth,
    height: window.innerHeight,
    dpr: Math.min(window.devicePixelRatio || 1, 2),
  })
  const size = shallowRef(read())
  useEventListener(window, 'resize', () => { size.value = read() })
  return size
}
