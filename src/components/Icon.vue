<script setup vapor>
// One external SVG sprite (src/assets/icons.svg, one <symbol> per icon).
// `?no-inline` keeps it a real file even if it ever drops under Vite's
// inline limit — <use> can't reference fragments inside data: URLs.
// CSS stroke / stroke-dash* / color set on the <svg> inherit into the
// <use> shadow tree, so all styling and animation lives in CSS.
import spriteUrl from '@/assets/icons.svg?no-inline'

defineProps({
  name: { type: String, required: true },
})
</script>

<template>
  <svg class="icon" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <!-- dark halo under the stroke: the icon carries its own contrast (WCAG 1.4.11)
         no matter how bright or busy the glass/backdrop behind it is -->
    <use class="icon-halo" :href="`${spriteUrl}#${name}`" />
    <use :href="`${spriteUrl}#${name}`" />
  </svg>
</template>

<style>
.icon {
  fill: none;
  stroke: currentColor;
  stroke-width: 1.75px;
  stroke-linecap: round;
  stroke-linejoin: round;
  /* every shape has pathLength="1": one dash = the whole shape, so
     dashoffset 0 = fully drawn, 1 = hidden (gap of 2 avoids wrap-around) */
  stroke-dasharray: 1 2;
  stroke-dashoffset: 0;
  overflow: visible;
}

.icon-halo {
  stroke: var(--icon-halo, #111);
  stroke-width: 4.5px;
}
</style>
