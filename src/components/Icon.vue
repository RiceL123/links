<script setup vapor>
import spriteUrl from '@/assets/icons.svg?no-inline'

defineProps({
  name: { type: String, required: true },
})
</script>

<template>
  <svg class="icon" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <use :href="`${spriteUrl}#${name}`" />
  </svg>
</template>

<style>
.icon {
  fill: none;
  stroke: currentColor;
  stroke-width: 2px;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-dasharray: 1 2;
  stroke-dashoffset: 0;
  overflow: visible;
  filter: drop-shadow(1.5px 1.5px 0 #000);
}

</style>
