<script setup vapor>
// Mount once (e.g. in App.vue). Renders one SVG filter per liquid-glass element
// registered through useLiquidGlass(); each filter is sized to its element.
import { computed, onBeforeUnmount, onMounted } from 'vue'
import { glassHostMounted, glassRegistry } from '@/composables/useLiquidGlass'

const filters = computed(() => [...glassRegistry.values()])

const R = '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0'
const G = '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0'
const B = '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0'

onMounted(() => (glassHostMounted.value = true))
onBeforeUnmount(() => (glassHostMounted.value = false))
</script>

<template>
  <svg class="glass-filters" aria-hidden="true" focusable="false" width="0" height="0">
    <defs>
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

        <!-- refraction, with each colour channel bent by a slightly different amount -->
        <feDisplacementMap in="SourceGraphic" in2="map" :scale="g.scale" xChannelSelector="R" yChannelSelector="G" result="dr" />
        <feColorMatrix in="dr" type="matrix" :values="R" result="r" />
        <feDisplacementMap in="SourceGraphic" in2="map" :scale="g.scale * (1 - g.dispersion)" xChannelSelector="R" yChannelSelector="G" result="dg" />
        <feColorMatrix in="dg" type="matrix" :values="G" result="g" />
        <feDisplacementMap in="SourceGraphic" in2="map" :scale="g.scale * (1 - 2 * g.dispersion)" xChannelSelector="R" yChannelSelector="G" result="db" />
        <feColorMatrix in="db" type="matrix" :values="B" result="b" />
        <feBlend in="r" in2="g" mode="screen" result="rg" />
        <feBlend in="rg" in2="b" mode="screen" result="rgb" />

        <!-- a whisper of softness, then the glass soaks the colour up -->
        <feGaussianBlur in="rgb" :stdDeviation="g.blur" result="soft" />
        <feColorMatrix in="soft" type="saturate" :values="g.saturation" result="sat" />
        <feComponentTransfer in="sat">
          <feFuncR type="linear" slope="1.05" intercept="0.02" />
          <feFuncG type="linear" slope="1.05" intercept="0.02" />
          <feFuncB type="linear" slope="1.05" intercept="0.02" />
        </feComponentTransfer>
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
