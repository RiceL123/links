<script setup vapor>
// Mount once (e.g. in App.vue). Renders one SVG filter per distinct liquid-glass
// size registered through useLiquidGlass(); see that file for the model.
import { computed, onBeforeUnmount, onMounted } from 'vue'
import { glassHostMounted, glassRegistry } from '@/composables/useLiquidGlass'

const filters = computed(() => [...glassRegistry.values()])

onMounted(() => (glassHostMounted.value = true))
onBeforeUnmount(() => (glassHostMounted.value = false))
</script>

<template>
  <svg class="glass-filters" aria-hidden="true" focusable="false" width="0" height="0">
    <defs>
      <!-- Runs every frame the backdrop moves, so it is kept to two primitives.
           The map goes straight from feImage into feDisplacementMap: Chromium
           mangles displacement maps that come out of other primitives. -->
      <filter
        v-for="g in filters"
        :id="g.id"
        :key="g.id"
        x="0"
        y="0"
        :width="g.w"
        :height="g.h"
        filterUnits="userSpaceOnUse"
        primitiveUnits="userSpaceOnUse"
        color-interpolation-filters="sRGB"
      >
        <feImage :href="g.map" x="0" y="0" :width="g.w" :height="g.h" preserveAspectRatio="none" result="map" />
        <feDisplacementMap in="SourceGraphic" in2="map" :scale="g.scale" xChannelSelector="R" yChannelSelector="G" />
        <!-- saturate ×1.9, brighten ×1.06, lift +1.5 % in one pass -->
        <feColorMatrix type="matrix" :values="g.matrix" />
      </filter>
    </defs>
  </svg>
</template>

<style>
.glass-filters {
  position: absolute;
  width: 0;
  height: 0;
  overflow: hidden;
  pointer-events: none;
}
</style>
