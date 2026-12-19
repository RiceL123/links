import { onScopeDispose, readonly, ref, shallowRef, toValue, watch } from 'vue'

const easeOutExpo = (t) => (t >= 1 ? 1 : 1 - 2 ** (-10 * t))

/**
 * Animate a number signal from 0 to `to` with requestAnimationFrame, then keep
 * counting upward forever at `rate` per second.
 * `instant` (ref/getter/bool) — when true, skips the intro and starts at `to`.
 * `done` flips true once the intro count-up has landed on `to`.
 */
export function useCountUp(
  to,
  { duration = 2200, delay = 0, ease = easeOutExpo, instant = false, rate = 60 } = {},
) {
  const value = shallowRef(0)
  const done = ref(false)
  let frame = 0
  let timer = 0

  // after landing on `to`, keep ticking up — the good days never stop
  const finish = () => {
    cancelAnimationFrame(frame)
    value.value = to
    done.value = true
    let t0 = 0
    const tick = (now) => {
      t0 ||= now
      value.value = to + Math.floor(((now - t0) / 1000) * rate)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
  }

  const start = () => {
    let t0 = 0
    const tick = (now) => {
      t0 ||= now
      const p = Math.min((now - t0) / duration, 1)
      value.value = Math.round(to * ease(p))
      if (p < 1) frame = requestAnimationFrame(tick)
      else finish()
    }
    timer = setTimeout(() => { frame = requestAnimationFrame(tick) }, delay)
  }

  const cancel = () => {
    clearTimeout(timer)
    cancelAnimationFrame(frame)
  }

  watch(
    () => toValue(instant),
    (skip) => {
      if (done.value) return
      cancel()
      skip ? finish() : start()
    },
    { immediate: true },
  )

  onScopeDispose(cancel)

  return { value: readonly(value), done: readonly(done) }
}
