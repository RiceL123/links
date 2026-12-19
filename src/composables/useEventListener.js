import { onMounted, onScopeDispose, toValue, watchEffect } from 'vue'

/**
 * Attach an event listener for the lifetime of the current component.
 * `target` may be an element, window/document, a ref, or a getter; the
 * listener re-binds if the target changes and is removed on dispose.
 * SSR-safe: nothing touches the target until the component is mounted.
 */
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
