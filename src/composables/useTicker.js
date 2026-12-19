import { onMounted, onScopeDispose, readonly, shallowRef } from 'vue'

/**
 * A count that goes up by `rate` per second from 0, forever. Time-based, so it
 * keeps the same pace on any refresh rate; the signal only changes when the
 * integer does. rAF already stops while the tab is hidden. SSR-safe: renders 0
 * on the server and starts ticking on mount.
 */
export function useTicker(rate = 60) {
  const count = shallowRef(0)
  let frame = 0
  onMounted(() => {
    let t0 = 0
    frame = requestAnimationFrame(function tick(now) {
      t0 ||= now
      count.value = Math.floor(((now - t0) / 1000) * rate)
      frame = requestAnimationFrame(tick)
    })
  })
  onScopeDispose(() => frame && cancelAnimationFrame(frame))
  return readonly(count)
}
