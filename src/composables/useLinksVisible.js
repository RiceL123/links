import { ref } from 'vue'

export const linksVisible = ref(true)

export function toggleLinks() {
  linksVisible.value = !linksVisible.value
}

export function useLinksVisible() {
  return { linksVisible, toggleLinks }
}
