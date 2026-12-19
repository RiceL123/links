<script setup vapor>
import { computed, onMounted, onScopeDispose, ref, shallowRef, watch } from 'vue'
import art from '@/assets/img/manifest.js'
import { linksVisible, toggleLinks } from '@/composables/useLinksVisible.js'
import { useMediaQuery } from '@/composables/useMediaQuery.js'
import { useEventListener } from '@/composables/useEventListener.js'

/* ---------- network-aware source selection ---------- */
const conn = typeof navigator !== 'undefined' ? navigator.connection : undefined
const slowNet = !!conn && (conn.saveData || /(^|-)2g$/.test(conn.effectiveType ?? ''))
const midNet = !!conn && conn.effectiveType === '3g'
// Cap the largest candidate the browser may pick; `sizes` stays honest, we just withhold the big files.
const maxWidth = slowNet ? 1280 : midNet ? 1920 : Infinity

const toSrcset = (list) =>
  list
    .filter(([w], i) => w <= maxWidth || i === 0)
    .map(([w, url]) => `${url} ${w}w`)
    .join(', ')
const toFallback = (list) => list.filter(([w]) => w <= Math.min(maxWidth, 1920)).at(-1)[1]
const toLayer = (img) => ({
  avif: toSrcset(img.avif),
  webp: toSrcset(img.webp),
  src: toFallback(img.webp),
  lqip: `url("${img.lqip}")`,
})

// object-fit: cover on a 16:9 image renders at max(100vw, 16/9 × 100vh) wide
const sizes = 'max(100vw, 178vh)'
const layers = { background: toLayer(art.background), hero: toLayer(art.hero) }

/* ---------- load signals ---------- */
const bgLoaded = ref(false)
const heroLoaded = ref(false)
const heroRequested = ref(false) // hero is only requested once the background is in (or after a grace period)
const heroEntered = ref(false) // drives the glide-up

// decode before revealing so the fade never janks on a huge image
const whenDecoded = (e) => Promise.resolve(e.target.decode?.()).catch(() => {})

const timers = new Set()
const later = (ms, fn) => timers.add(setTimeout(fn, ms))
onScopeDispose(() => timers.forEach(clearTimeout))

const mountedAt = performance.now()
const onBgLoad = async (e) => {
  heroRequested.value = true
  await whenDecoded(e)
  bgLoaded.value = true
}
const onHeroLoad = async (e) => {
  await whenDecoded(e)
  heroLoaded.value = true
  // keep the bg -> hero sequence readable even when both come from cache
  later(Math.max(0, 350 - (performance.now() - mountedAt)), () => (heroEntered.value = true))
}

onMounted(() => {
  // start the hero download even if the background is dragging on a slow link
  later(slowNet ? 2500 : 900, () => (heroRequested.value = true))
  // and glide it in with its blurred placeholder if it isn't sharp yet
  later(1800, () => (heroEntered.value = true))
})

/* ---------- pointer parallax: pointer signal -> lerped tilt -> CSS custom properties ---------- */
const CLAMP = 3 // degrees
const EASE = 0.08 // lerp factor per frame
const parallax = useMediaQuery('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)')

const target = { x: 0, y: 0 } // plain object: written at pointer rate, read in rAF only
const tilt = shallowRef({ x: 0, y: 0 })
let raf = 0
const tick = () => {
  const { x, y } = tilt.value
  const nx = x + (target.x - x) * EASE
  const ny = y + (target.y - y) * EASE
  tilt.value = { x: nx, y: ny }
  raf = Math.abs(target.x - nx) + Math.abs(target.y - ny) > 0.002 ? requestAnimationFrame(tick) : 0
}
const aimAt = (x, y) => {
  target.x = x
  target.y = y
  raf ||= requestAnimationFrame(tick)
}
onScopeDispose(() => cancelAnimationFrame(raf))

const clamp = (v) => Math.max(-CLAMP, Math.min(v * CLAMP, CLAMP))
useEventListener(
  () => (parallax.value ? window : null),
  'pointermove',
  (e) => {
    const cx = window.innerWidth / 2
    const cy = window.innerHeight / 2
    aimAt(clamp((e.clientY - cy) / cy), clamp((e.clientX - cx) / cx)) // rotateX ← vertical, rotateY ← horizontal
  },
)
watch(parallax, (on) => on || aimAt(0, 0)) // ease back to rest when disabled

const rootStyle = computed(() => ({
  '--rx': `${tilt.value.x.toFixed(3)}deg`,
  '--ry': `${tilt.value.y.toFixed(3)}deg`,
}))
</script>

<template>
  <div class="backdrop" :style="rootStyle" aria-hidden="true">
    <div class="layer layer--bg">
      <div class="intro intro--bg">
        <div class="lqip" :style="{ backgroundImage: layers.background.lqip }" />
        <picture>
          <source type="image/avif" :srcset="layers.background.avif" :sizes="sizes" />
          <source type="image/webp" :srcset="layers.background.webp" :sizes="sizes" />
          <img class="full" :class="{ 'is-loaded': bgLoaded }" :src="layers.background.src" alt=""
            fetchpriority="high" decoding="async" width="3840" height="2160" @load="onBgLoad"
            @error="heroRequested = true" />
        </picture>
      </div>
    </div>

    <div class="layer layer--hero">
      <div class="intro intro--hero" :class="{ 'is-entered': heroEntered }">
        <div class="lqip lqip--hero" :class="{ 'is-hidden': heroLoaded }"
          :style="{ backgroundImage: layers.hero.lqip }" />
        <picture v-if="heroRequested">
          <source type="image/avif" :srcset="layers.hero.avif" :sizes="sizes" />
          <source type="image/webp" :srcset="layers.hero.webp" :sizes="sizes" />
          <img class="full" :class="{ 'is-loaded': heroLoaded }" :src="layers.hero.src" alt="" decoding="async"
            width="3840" height="2160" @load="onHeroLoad" />
        </picture>
      </div>
    </div>
  </div>

  <button type="button" class="art-credit liquid-glass" :aria-pressed="!linksVisible"
    :title="linksVisible ? 'Hide links to see the art' : 'Show links'" @click="toggleLinks">
    background art by me 💀
    <span class="art-credit__tip" role="tooltip">cursor as well 😁</span>
  </button>
</template>

<style scoped>
.backdrop {
  position: fixed;
  inset: 0;
  height: 100vh;
  height: 100dvh;
  z-index: -10;
  overflow: hidden;
  pointer-events: none;
  background: #1a1420;
  --ease-out: cubic-bezier(0.22, 1, 0.36, 1);
}

.layer,
.intro,
.lqip,
picture,
.full {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

/* tilt layers — transform driven purely by the --rx/--ry custom properties */
.layer {
  will-change: transform;
  transform: perspective(1000px) rotateX(var(--rx, 0deg)) rotateY(var(--ry, 0deg)) scale(1.1);
}

.layer--hero {
  transform: perspective(1000px) rotateX(calc(var(--rx, 0deg) * -0.5)) rotateY(calc(var(--ry, 0deg) * -0.5)) scale(1.1);
}

.lqip {
  background-size: cover;
  background-position: center;
  filter: blur(24px) saturate(1.15);
  transform: scale(1.08);
  /* blurred edges bleed transparent — scale hides it */
}

.full {
  object-fit: cover;
  object-position: center;
  opacity: 0;
  filter: blur(14px);
  transform: scale(1.03);
  transition:
    opacity 0.9s var(--ease-out),
    filter 1.2s var(--ease-out),
    transform 1.6s var(--ease-out);
}

.full.is-loaded {
  opacity: 1;
  filter: none;
  transform: none;
}

/* background: settles gently from a slight zoom on first paint */
.intro--bg {
  animation: bg-settle 2.4s var(--ease-out) both;
}

@keyframes bg-settle {
  from {
    transform: scale(1.06);
  }
}

/* hero: waits, then glides up */
.intro--hero {
  opacity: 0;
  transform: translate3d(0, 7vh, 0);
  transition:
    opacity 1s var(--ease-out),
    transform 1.3s var(--ease-out);
}

.intro--hero.is-entered {
  opacity: 1;
  transform: none;
}

.lqip--hero {
  transition: opacity 0.8s var(--ease-out) 0.2s;
}

.lqip--hero.is-hidden {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {

  .intro--bg {
    animation: none;
  }

  .intro--hero,
  .full {
    transform: none;
    filter: none;
    transition: opacity 0.4s linear;
  }
}

/* ---------- credit / links toggle ---------- */
.art-credit {
  position: fixed;
  right: max(1rem, env(safe-area-inset-right));
  bottom: max(0.75rem, env(safe-area-inset-bottom));
  z-index: 20;
  padding: 0.4rem 0.75rem;
  font: inherit;
  font-size: 0.8rem;
  color: inherit;
  cursor: pointer;
  border: 1px solid rgb(255 255 255 / 0.35);
  border-radius: 999px;
  /* fallback when the global .liquid-glass is absent */
  background-color: rgb(255 255 255 / 0.25);
  -webkit-backdrop-filter: blur(8px) saturate(1.6);
  backdrop-filter: blur(8px) saturate(1.6);
  animation: credit-in 0.8s var(--ease-out, ease-out) 1.2s both;
}

.art-credit:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 3px;
}

.art-credit__tip {
  position: absolute;
  bottom: calc(100% + 0.5rem);
  left: 50%;
  translate: -50% 4px;
  white-space: nowrap;
  padding: 0.3rem 0.6rem;
  border-radius: 0.5rem;
  background: rgb(0 0 0 / 0.8);
  color: #fff;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.2s, translate 0.2s;
}

.art-credit:hover .art-credit__tip,
.art-credit:focus-visible .art-credit__tip {
  opacity: 1;
  translate: -50% 0;
}

@keyframes credit-in {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
}
</style>
