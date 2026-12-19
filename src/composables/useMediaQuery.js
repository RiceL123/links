import { onMounted, onScopeDispose, readonly, ref } from 'vue'

/**
 * Reactive `matchMedia` signal. SSR-safe: starts `false` (so the first client
 * render matches the prerendered HTML) and reads the real value on mount.
 */
export function useMediaQuery(query) {
  const matches = ref(false)
  let off = () => {}

  onMounted(() => {
    if (!window.matchMedia) return
    const mql = window.matchMedia(query)
    const onChange = (e) => { matches.value = e.matches }
    matches.value = mql.matches
    mql.addEventListener('change', onChange)
    off = () => mql.removeEventListener('change', onChange)
  })
  onScopeDispose(() => off())

  return readonly(matches)
}

export const useReducedMotion = () => useMediaQuery('(prefers-reduced-motion: reduce)')
export const useFinePointer = () => useMediaQuery('(hover: hover) and (pointer: fine)')
