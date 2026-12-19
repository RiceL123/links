import { onScopeDispose, readonly, ref } from 'vue'

/** Reactive `matchMedia` signal. */
export function useMediaQuery(query) {
  if (typeof window === 'undefined' || !window.matchMedia) return readonly(ref(false))

  const mql = window.matchMedia(query)
  const matches = ref(mql.matches)
  const onChange = (e) => { matches.value = e.matches }

  mql.addEventListener('change', onChange)
  onScopeDispose(() => mql.removeEventListener('change', onChange))

  return readonly(matches)
}

export const useReducedMotion = () => useMediaQuery('(prefers-reduced-motion: reduce)')
export const useFinePointer = () => useMediaQuery('(hover: hover) and (pointer: fine)')
