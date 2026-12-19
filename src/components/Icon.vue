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
  /* every shape has pathLength="1": one dash = the whole shape, so
     dashoffset 0 = fully drawn, 1 = hidden (gap of 2 avoids wrap-around) */
  stroke-dasharray: 1 2;
  stroke-dashoffset: 0;
  overflow: visible;
  /* same hard offset shadow as the titles: a dark edge always sits against
     the light stroke, so it stays legible over bright or busy backdrops */
  filter: drop-shadow(1.5px 1.5px 0 #000);
}

</style>
