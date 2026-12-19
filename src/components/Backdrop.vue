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

/* ---------- liquid glass ---------- */
// The canvas redraws the art refracted inside every glass element (the cards
// and the credit pill); see useLiquidGlass.js.
const glassCanvas = useTemplateRef('glassCanvas')
const credit = useTemplateRef('credit')
const { refracting: creditRefracting } = useLiquidGlass(credit)

/* ---------- network-aware source selection (client only, picked on mount) ---------- */
function pickMaxWidth() {
  const conn = navigator.connection
  const slowNet = !!conn && (conn.saveData || /(^|-)2g$/.test(conn.effectiveType ?? ''))
  const midNet = !!conn && conn.effectiveType === '3g'
  // phones: ~2560 device px is already sharper than the screen
  const phone = matchMedia('(pointer: coarse)').matches
  // Cap the largest candidate the browser may pick; `sizes` stays honest, we just withhold the big files.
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

// object-fit: cover on a 16:9 image renders at max(100vw, 16/9 × 100vh) wide
const sizes = 'max(100vw, 178vh)'
// Portrait screens only ever see the centre 9:16 slice of the art, so they
// load just that slice (see scripts/optimize-images.mjs): cover centres it
// exactly where the full image's middle would be, so nothing on screen changes.
const portraitMedia = `(max-aspect-ratio: ${Math.round(art.background.portrait.aspect * 1e4)}/10000)`
const portraitSizes = `max(100vw, ${(art.background.portrait.aspect * 100).toFixed(2)}vh)`
const lqip = { background: `url("${art.background.lqip}")`, hero: `url("${art.hero.lqip}")` }
// filled on mount (the <picture>s only render client-side, after that)
const layers = { background: null, hero: null }

/* ---------- load signals ---------- */
const bgLoaded = ref(false)
const heroLoaded = ref(false)
const heroRequested = ref(false) // hero is only requested once the background is in (or after a grace period)
const heroEntered = ref(false) // drives the glide-up

// decode before revealing so the fade never janks on a huge image
const whenDecoded = (img) => Promise.resolve(img.decode?.()).catch(() => {})

const timers = new Set()
const later = (ms, fn) => timers.add(setTimeout(fn, ms))
onScopeDispose(() => timers.forEach(clearTimeout))

let mountedAt = 0
const onBgLoad = async (e) => {
  const img = e.target // grab it now: the event is done with after the await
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
  // keep the bg -> hero sequence readable even when both come from cache
  later(Math.max(0, 350 - (performance.now() - mountedAt)), () => (heroEntered.value = true))
}

// The art only starts downloading once the page has loaded, its largest
// paint (the title, which fades in) is on screen, and the browser is idle:
// ~800 KB of images would otherwise compete with the page itself (and its
// LCP) on slow links. The blurred LQIP is inline, so the backdrop is never
// empty meanwhile.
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
  later(1000, go) // don't wait on it forever
}
const requestArt = () =>
  afterLargestPaint(() => {
    const idle = globalThis.requestIdleCallback
    const go = () => (bgRequested.value = true)
    idle ? idle(go, { timeout: 800 }) : later(50, go)
  })

// Tell the glass which elements it reproduces: per layer, the transforms
// that stack (tilt layer → intro → image) and the opacities that multiply.
const backdrop = useTemplateRef('backdrop')
function syncGlassLayers() {
  const root = backdrop.value
  if (!root) return
  const L = (layer, el) => {
    const chain = [root.querySelector(`.layer--${layer}`), root.querySelector(`.intro--${layer}`), root.querySelector(`.layer--${layer} ${el}`)]
    // the image actually showing: the full art or its portrait slice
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
  // start the hero download even if the background is dragging on a slow link
  later(slowNet ? 3500 : 1900, () => (heroRequested.value = true))
  // and glide it in with its blurred placeholder if it isn't sharp yet
  later(1800, () => (heroEntered.value = true))

  // glass: the placeholders are tiny inline images, decoded straight away
  detachGlass = attachGlassCanvas(glassCanvas.value)
  syncGlassLayers()
  ;[art.background.lqip, art.hero.lqip].forEach((src, i) => {
    const img = new Image()
    img.onload = () => setGlassLayerSource(i * 2, img)
    img.src = src
  })
})
onScopeDispose(() => detachGlass?.())

/* ---------- pointer parallax: pointer -> lerped tilt -> transforms on the two layers ---------- */
const CLAMP = 3 // degrees
const EASE = 0.08 // lerp factor per frame
const parallax = useMediaQuery('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)')

// Written straight to the two layers' inline transform: no reactive state and
// no inherited custom properties restyling the whole subtree; compositor-only.
const bgLayer = useTemplateRef('bgLayer')
const heroLayer = useTemplateRef('heroLayer')
const tiltCss = (x, y) => `perspective(1000px) rotateX(${x.toFixed(3)}deg) rotateY(${y.toFixed(3)}deg) scale(1.1)`

const target = { x: 0, y: 0 } // written at pointer rate, read per frame only
const tilt = { x: 0, y: 0 }
let moving = false
// Runs inside the glass frame loop (one rAF for parallax + glass), before the
// glass draws, so the refracted art never lags the tilt by a frame.
const tick = () => {
  if (!moving) return false
  tilt.x += (target.x - tilt.x) * EASE
  tilt.y += (target.y - tilt.y) * EASE
  if (bgLayer.value) bgLayer.value.style.transform = tiltCss(tilt.x, tilt.y)
  if (heroLayer.value) heroLayer.value.style.transform = tiltCss(tilt.x * -0.5, tilt.y * -0.5)
  glassElementsMoved(bgLayer.value, heroLayer.value)
  // settled → stop; the next pointer move restarts it
  return (moving = Math.abs(target.x - tilt.x) + Math.abs(target.y - tilt.y) > 0.002)
}
let offTick = null
onMounted(() => (offTick = onGlassFrame(tick)))
onScopeDispose(() => offTick?.())
const aimAt = (x, y) => {
  target.x = x
  target.y = y
  moving = true
  requestGlassFrame()
}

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
</script>

<template>
  <div ref="backdrop" class="backdrop" aria-hidden="true">
    <div ref="bgLayer" class="layer layer--bg">
      <div class="intro intro--bg">
        <div class="lqip" :style="{ backgroundImage: lqip.background }" />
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

  <!-- liquid glass: the art, refracted, inside each glass element only -->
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
  height: 100dvh;
  z-index: -10;
  overflow: hidden;
  pointer-events: none;
  background: #1a1420;
  --ease-out: cubic-bezier(0.22, 1, 0.36, 1);
}

/* above the art, below the cursor trail (z 0) and the page (z 1) */
.glass-canvas {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100vh;
  height: 100dvh;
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

/* tilt layers — at rest here; the pointer parallax writes their inline transform */
.layer {
  will-change: transform;
  transform: perspective(1000px) rotateX(0deg) rotateY(0deg) scale(1.1);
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
  color: azure;
  text-shadow: black 1px 1px;
  cursor: pointer;
  border: 0;
  /* material and refraction come from .liquid-glass (assets/glass.css).
     A dark tint keeps the text readable over the brightest art:
     worst case (white behind) ≈ #686868 → azure text ≈ 5.4:1 (WCAG AA). */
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
