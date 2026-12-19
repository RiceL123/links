import { onMounted, onScopeDispose, toValue, watchEffect } from 'vue'

export function useEventListener(target, type, handler, options = { passive: true }) {
  let cleanup = () => {}
  let stop = () => {}
  let disposed = false

  onMounted(() => {
    if (disposed) return
    stop = watchEffect(() => {
      cleanup()
      cleanup = () => {}
      const el = toValue(target)
      if (!el) return
      el.addEventListener(type, handler, options)
      cleanup = () => el.removeEventListener(type, handler, options)
    })
  })

  const dispose = () => {
    disposed = true
    stop()
    cleanup()
  }
  onScopeDispose(dispose)
  return dispose
}
