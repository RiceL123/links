import { onScopeDispose, toValue, watchEffect } from 'vue'

/**
 * Attach an event listener for the lifetime of the current effect scope.
 * `target` may be an element, window/document, a ref, or a getter; the
 * listener re-binds if the target changes and is removed on dispose.
 */
export function useEventListener(target, type, handler, options = { passive: true }) {
  let cleanup = () => {}

  const stop = watchEffect(() => {
    cleanup()
    const el = toValue(target)
    if (!el) return
    el.addEventListener(type, handler, options)
    cleanup = () => el.removeEventListener(type, handler, options)
  })

  const dispose = () => {
    stop()
    cleanup()
  }
  onScopeDispose(dispose)
  return dispose
}
