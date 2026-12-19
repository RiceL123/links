import { onMounted, shallowRef } from 'vue'
import { useEventListener } from './useEventListener.js'

export function useWindowSize() {
  const read = () => ({
    width: window.innerWidth,
    height: window.innerHeight,
    dpr: Math.min(window.devicePixelRatio || 1, 2),
  })
  const size = shallowRef({ width: 0, height: 0, dpr: 1 })
  onMounted(() => { size.value = read() })
  useEventListener(() => (typeof window === 'undefined' ? null : window), 'resize', () => { size.value = read() })
  return size
}
