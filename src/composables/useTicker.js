import { onMounted, onScopeDispose, readonly, shallowRef } from 'vue'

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
