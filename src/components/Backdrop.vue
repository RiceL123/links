<script setup vapor>
import { onMounted, onScopeDispose, ref, useTemplateRef, watch } from 'vue'
import art from '@/assets/img/manifest.js'
import { linksVisible, toggleLinks } from '@/composables/useLinksVisible.js'
import { useMediaQuery } from '@/composables/useMediaQuery.js'
import { useEventListener } from '@/composables/useEventListener.js'
import {
  attachGlassCanvas,
  glassElementsMoved,
  onGlassFrame,
  requestGlassFrame,
  setGlassLayers,
  setGlassLayerSource,
  useLiquidGlass,
} from '@/composables/useLiquidGlass.js'
import { applyCardParallax } from '@/composables/useCardParallax.js'

const glassCanvas = useTemplateRef('glassCanvas')
const credit = useTemplateRef('credit')
const { refracting: creditRefracting } = useLiquidGlass(credit)

function pickMaxWidth() {
  const conn = navigator.connection
  const slowNet = !!conn && (conn.saveData || /(^|-)2g$/.test(conn.effectiveType ?? ''))
  const midNet = !!conn && conn.effectiveType === '3g'
  const phone = matchMedia('(pointer: coarse)').matches
  return { slowNet, maxWidth: slowNet ? 1280 : midNet ? 1920 : phone ? 2560 : Infinity }
}

const toSrcset = (list, maxWidth) =>
  list
    .filter(([w], i) => w <= maxWidth || i === 0)
    .map(([w, url]) => `${url} ${w}w`)
    .join(', ')
const toFallback = (list, maxWidth) => list.filter(([w]) => w <= Math.min(maxWidth, 1920)).at(-1)[1]
const toSources = (img, maxWidth) => ({
  avif: toSrcset(img.avif, maxWidth),
  webp: toSrcset(img.webp, maxWidth),
  src: toFallback(img.webp, maxWidth),
  portraitAvif: toSrcset(img.portrait.avif, maxWidth),
  portraitWebp: toSrcset(img.portrait.webp, maxWidth),
})

const sizes = 'max(100vw, 178vh)'
const portraitMedia = `(max-aspect-ratio: ${Math.round(art.background.portrait.aspect * 1e4)}/10000)`
const portraitSizes = `max(100vw, ${(art.background.portrait.aspect * 100).toFixed(2)}vh)`
const lqip = { background: `url("${art.background.lqip}")`, hero: `url("${art.hero.lqip}")` }
const layers = { background: null, hero: null }

const bgLoaded = ref(false)
const heroLoaded = ref(false)
const heroRequested = ref(false)
const heroEntered = ref(false)

const whenDecoded = (img) => Promise.resolve(img.decode?.()).catch(() => {})

const timers = new Set()
const later = (ms, fn) => timers.add(setTimeout(fn, ms))
onScopeDispose(() => timers.forEach(clearTimeout))

let mountedAt = 0
const onBgLoad = async (e) => {
  const img = e.target
  heroRequested.value = true
  await whenDecoded(img)
  bgLoaded.value = true
  syncGlassLayers()
  setGlassLayerSource(1, img)
}
const onHeroLoad = async (e) => {
  const img = e.target
  await whenDecoded(img)
  heroLoaded.value = true
  syncGlassLayers()
  setGlassLayerSource(3, img)
  later(Math.max(0, 350 - (performance.now() - mountedAt)), () => (heroEntered.value = true))
}

const bgRequested = ref(false)
const afterLargestPaint = (fn) => {
  if (!globalThis.PerformanceObserver?.supportedEntryTypes?.includes('largest-contentful-paint')) return fn()
  let done = false
  const go = () => {
    if (done) return
    done = true
    po.disconnect()
    fn()
  }
  const po = new PerformanceObserver(go)
  po.observe({ type: 'largest-contentful-paint', buffered: true })
  later(1000, go)
}
const requestArt = () =>
  afterLargestPaint(() => {
    const idle = globalThis.requestIdleCallback
    const go = () => (bgRequested.value = true)
    idle ? idle(go, { timeout: 800 }) : later(50, go)
  })

const backdrop = useTemplateRef('backdrop')
function syncGlassLayers() {
  const root = backdrop.value
  if (!root) return
  const L = (layer, el) => {
    const chain = [root.querySelector(`.layer--${layer}`), root.querySelector(`.intro--${layer}`), root.querySelector(`.layer--${layer} ${el}`)]
    const img = chain[2]
    const aspect = img?.naturalWidth ? img.naturalWidth / img.naturalHeight : art.background.width / art.background.height
    return { chain, fade: chain.slice(1), aspect }
  }
  setGlassLayers([L('bg', '.lqip'), L('bg', '.full'), L('hero', '.lqip'), L('hero', '.full')])
}

let detachGlass = null
onMounted(() => {
  mountedAt = performance.now()
  const { slowNet, maxWidth } = pickMaxWidth()
  layers.background = toSources(art.background, maxWidth)
  layers.hero = toSources(art.hero, maxWidth)

  if (document.readyState === 'complete') requestArt()
  else addEventListener('load', requestArt, { once: true })
  later(slowNet ? 3500 : 1900, () => (heroRequested.value = true))
  later(1800, () => (heroEntered.value = true))

  detachGlass = attachGlassCanvas(glassCanvas.value)
  syncGlassLayers()
  ;[art.background.lqip, art.hero.lqip].forEach((src, i) => {
    const img = new Image()
    img.onload = () => setGlassLayerSource(i * 2, img)
    img.src = src
  })
})
onScopeDispose(() => detachGlass?.())

const CLAMP = 3
const EASE = 0.08
const parallax = useMediaQuery('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)')

const bgLayer = useTemplateRef('bgLayer')
const heroLayer = useTemplateRef('heroLayer')
const tiltCss = (x, y) => `perspective(1000px) rotateX(${x.toFixed(3)}deg) rotateY(${y.toFixed(3)}deg) scale(1.1)`

const CARD_TILT = 1.6 // degrees the centre card tilts per degree of background tilt (gyro only)
const CARD_PX = 3 // px the centre card slides per degree of background tilt (gyro only)

const target = { x: 0, y: 0 }
const tilt = { x: 0, y: 0 }
let cardTarget = 0 // 1 while the gyro drives the tilt, 0 for the mouse
let cardMix = 0
let moving = false
const tick = () => {
  if (!moving) return false
  tilt.x += (target.x - tilt.x) * EASE
  tilt.y += (target.y - tilt.y) * EASE
  cardMix += (cardTarget - cardMix) * EASE
  if (bgLayer.value) bgLayer.value.style.transform = tiltCss(tilt.x, tilt.y)
  if (heroLayer.value) heroLayer.value.style.transform = tiltCss(tilt.x * -0.5, tilt.y * -0.5)
  glassElementsMoved(bgLayer.value, heroLayer.value)
  const m = cardMix
  applyCardParallax(-tilt.x * CARD_TILT * m, tilt.y * CARD_TILT * m, -tilt.y * CARD_PX * m, tilt.x * CARD_PX * m)
  return (moving = Math.abs(target.x - tilt.x) + Math.abs(target.y - tilt.y) + Math.abs(cardTarget - cardMix) > 0.002)
}
let offTick = null
onMounted(() => (offTick = onGlassFrame(tick)))
onScopeDispose(() => offTick?.())
const aimAt = (x, y, cards = 0) => {
  cardTarget = cards
  target.x = x
  target.y = y
  moving = true
  requestGlassFrame()
}

const clamp = (v) => Math.max(-CLAMP, Math.min(v * CLAMP, CLAMP))
let pointerAt = -Infinity
useEventListener(
  () => (parallax.value ? window : null),
  'pointermove',
  (e) => {
    pointerAt = performance.now()
    const cx = window.innerWidth / 2
    const cy = window.innerHeight / 2
    aimAt(clamp((e.clientY - cy) / cy), clamp((e.clientX - cx) / cx))
  },
)
watch(parallax, (on) => on || gyro.value || aimAt(0, 0))

// Gyro parallax for touch/tablet: device tilt drives the same target while the pointer is idle.
const POINTER_IDLE_MS = 2000
const GYRO_RANGE = 20 // degrees of tilt from the resting angle for full parallax
const GYRO_RECENTER = 0.004 // how fast the resting angle drifts toward how the device is held
const gyro = useMediaQuery('(prefers-reduced-motion: no-preference)')
const wrap = (d) => ((((d + 180) % 360) + 360) % 360) - 180
let rest = null
useEventListener(
  () => (gyro.value ? window : null),
  'deviceorientation',
  (e) => {
    if (e.beta == null || e.gamma == null) return
    if (!rest) rest = { beta: e.beta, gamma: e.gamma }
    const db = wrap(e.beta - rest.beta)
    const dg = e.gamma - rest.gamma
    rest.beta = wrap(rest.beta + db * GYRO_RECENTER)
    rest.gamma += dg * GYRO_RECENTER
    if (performance.now() - pointerAt < POINTER_IDLE_MS) return
    const angle = screen.orientation?.angle ?? globalThis.orientation ?? 0
    const [h, v] = { 90: [db, -dg], 180: [-dg, -db], 270: [-db, dg], [-90]: [-db, dg] }[angle] ?? [dg, db]
    const x = clamp(v / GYRO_RANGE)
    const y = clamp(h / GYRO_RANGE)
    // ignore sensor noise so a resting phone doesn't redraw the glass every frame
    if (cardTarget === 1 && Math.abs(x - target.x) + Math.abs(y - target.y) < 0.01) return
    aimAt(x, y, 1)
  },
)
watch(gyro, (on) => on || parallax.value || aimAt(0, 0))
// scrolling changes which card is nearest the centre, so re-weight the shifted cards
useEventListener(
  () => (gyro.value ? window : null),
  'scroll',
  () => {
    if (cardMix < 0.01) return
    moving = true
    requestGlassFrame()
  },
)

// iOS only grants motion access from a user gesture: ask on the first tap.
const stopAsking = () => {
  if (typeof window === 'undefined') return
  removeEventListener('touchend', askMotion)
  removeEventListener('click', askMotion)
}
const askMotion = () => {
  stopAsking()
  globalThis.DeviceOrientationEvent?.requestPermission?.().catch(() => {})
}
onMounted(() => {
  if (typeof globalThis.DeviceOrientationEvent?.requestPermission !== 'function') return
  addEventListener('touchend', askMotion, { passive: true })
  addEventListener('click', askMotion)
})
onScopeDispose(stopAsking)
</script>

<template>
  <div ref="backdrop" class="backdrop" aria-hidden="true">
    <div ref="bgLayer" class="layer layer--bg">
      <div class="intro intro--bg">
        <div class="lqip" :class="{ 'is-covered': bgLoaded }" :style="{ backgroundImage: lqip.background }" />
        <picture v-if="bgRequested">
          <source type="image/avif" :media="portraitMedia" :srcset="layers.background.portraitAvif" :sizes="portraitSizes" />
          <source type="image/webp" :media="portraitMedia" :srcset="layers.background.portraitWebp" :sizes="portraitSizes" />
          <source type="image/avif" :srcset="layers.background.avif" :sizes="sizes" />
          <source type="image/webp" :srcset="layers.background.webp" :sizes="sizes" />
          <img class="full" :class="{ 'is-loaded': bgLoaded }" :src="layers.background.src" alt=""
            fetchpriority="high" decoding="async" width="3840" height="2160" @load="onBgLoad"
            @error="heroRequested = true" />
        </picture>
      </div>
    </div>

    <div ref="heroLayer" class="layer layer--hero">
      <div class="intro intro--hero" :class="{ 'is-entered': heroEntered }">
        <div class="lqip lqip--hero" :class="{ 'is-hidden': heroLoaded }"
          :style="{ backgroundImage: lqip.hero }" />
        <picture v-if="heroRequested">
          <source type="image/avif" :media="portraitMedia" :srcset="layers.hero.portraitAvif" :sizes="portraitSizes" />
          <source type="image/webp" :media="portraitMedia" :srcset="layers.hero.portraitWebp" :sizes="portraitSizes" />
          <source type="image/avif" :srcset="layers.hero.avif" :sizes="sizes" />
          <source type="image/webp" :srcset="layers.hero.webp" :sizes="sizes" />
          <img class="full" :class="{ 'is-loaded': heroLoaded }" :src="layers.hero.src" alt="" decoding="async"
            width="3840" height="2160" @load="onHeroLoad" />
        </picture>
      </div>
    </div>
  </div>

  <canvas ref="glassCanvas" class="glass-canvas" aria-hidden="true" />

  <button ref="credit" type="button" class="art-credit liquid-glass" :class="{ 'lg-refract': creditRefracting }"
    :aria-pressed="!linksVisible"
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
  height: 100lvh;
  z-index: -10;
  overflow: hidden;
  pointer-events: none;
  background: #1a1420;
  --ease-out: cubic-bezier(0.22, 1, 0.36, 1);
}

.glass-canvas {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100vh;
  height: 100lvh;
  z-index: -9;
  pointer-events: none;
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

.layer {
  will-change: transform;
  transform: perspective(1000px) rotateX(0deg) rotateY(0deg) scale(1.1);
}

.lqip {
  background-size: cover;
  background-position: center;
  filter: blur(24px) saturate(1.15);
  transform: scale(1.08);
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

.intro--bg {
  animation: bg-settle 2.4s var(--ease-out) both;
}

@keyframes bg-settle {
  from {
    transform: scale(1.06);
  }
}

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
  visibility: hidden;
  filter: none;
  transition:
    opacity 0.8s var(--ease-out) 0.2s,
    visibility 0s linear 1s,
    filter 0s linear 1s;
}

/* The blurred placeholder is a full-screen filter Safari keeps compositing while
   scrolling, even under the opaque full image. Drop it once the full image has faded in. */
.lqip.is-covered {
  visibility: hidden;
  filter: none;
  transition:
    visibility 0s linear 1s,
    filter 0s linear 1s;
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

.art-credit {
  position: fixed;
  right: max(1rem, env(safe-area-inset-right));
  bottom: max(0.75rem, env(safe-area-inset-bottom));
  z-index: 20;
  padding: 0.4rem 0.75rem;
  font: inherit;
  font-size: 0.8rem;
  color: azure;
  text-shadow: black 1px 1px;
  cursor: pointer;
  border: 0;
  --lg-radius: 999px;
  --lg-tint: #0d0b12;
  --lg-tint-strength: 62%;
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
