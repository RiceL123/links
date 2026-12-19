import { ref } from 'vue'

/**
 * Shared, module-level signal: are the link cards visible?
 * Toggled by the "background art by me" credit in Backdrop.vue so the art can be admired unobstructed.
 */
export const linksVisible = ref(true)

export function toggleLinks() {
  linksVisible.value = !linksVisible.value
}

export function useLinksVisible() {
  return { linksVisible, toggleLinks }
}
