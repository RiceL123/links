<script setup vapor>
import { computed, shallowRef, watch } from 'vue'
import { links } from './links.js'
import WebLink from './components/WebLink.vue'
import CursorTrail from './components/CursorTrail.vue'
import Backdrop from './components/Backdrop.vue'
import { useTicker } from '@/composables/useTicker.js'
import { useLinksVisible } from '@/composables/useLinksVisible.js'
import { useCursorDirection } from '@/composables/useCursorDirection.js'

// ---- intro timeline (ms) --------------------------------------------------
const SUBLINE_START = 350 // first subline letter
const CHAR_STAGGER = 28 // per-letter stagger
const CARDS_START = 600 // --intro-delay handed to WebLink

const { linksVisible } = useLinksVisible()
// once the cards have been sent away, bring them back without the page-load delay
const toggledOnce = shallowRef(false)
watch(linksVisible, () => (toggledOnce.value = true), { once: true })
useCursorDirection()

// The subline is static, so its per-letter spans are built once as an HTML
// string (no reactive v-for over ~40 letters at mount). Each letter carries a
// running index `--i` for the stagger; the counter sits at index `countIndex`.
const esc = (t) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
let charIndex = 0
const lettersHtml = (text) =>
  text
    .split(/(\s+)/)
    .filter(Boolean)
    .map((word) => {
      const chars = [...word].map((ch) => `<span class="char" style="--i:${charIndex++}">${esc(ch)}</span>`).join('')
      return `<span class="${/^\s+$/.test(word) ? 'space' : 'word'}" aria-hidden="true">${chars}</span>`
    })
    .join('')
const sublineBefore = lettersHtml('hello. how are you? have a good x')
const countIndex = charIndex++
const sublineAfter = lettersHtml(' day')

// ---- "have a good x N day" ------------------------------------------------
// Counts up from 0 forever (60/s), and every 500 good days the number grows a pixel.
// 1234567 -> "1,234,567", as Intl.NumberFormat('en') would print it, without
// its ~20 ms of locale-data setup during hydration
const fmt = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
const goodDays = useTicker(60)
const goodDaysText = computed(() => fmt(goodDays.value))

const GROW_EVERY = 500
const BASE_PX = 20
const countSize = computed(() => `${BASE_PX + Math.floor(goodDays.value / GROW_EVERY)}px`)

const introVars = computed(() => ({
  '--subline-start': `${SUBLINE_START}ms`,
  '--char-stagger': `${CHAR_STAGGER}ms`,
  '--intro-delay': toggledOnce.value ? '0ms' : `${CARDS_START}ms`,
}))
</script>

<template>
  <Backdrop />
  <CursorTrail />

  <main class="page" :style="introVars">
    <header class="hero">
      <h1 class="title chromatic">RiceL123 Links</h1>

      <p class="subline">
        <span class="sr-only">hello. how are you? have a good day</span>
        <span class="seg" v-html="sublineBefore" />
        <span class="count char" :style="{ '--i': countIndex, fontSize: countSize }" aria-hidden="true">{{ goodDaysText }}</span>
        <span class="seg" v-html="sublineAfter" />
      </p>
    </header>

    <nav class="links" :class="{ hidden: !linksVisible }" :inert="!linksVisible" aria-label="links">
      <WebLink v-for="(l, i) in links" :key="l.href" v-bind="l" :index="i" />
    </nav>
  </main>
</template>

<style scoped>
.page {
  position: relative;
  z-index: 1;
  width: min(100% - 2rem, 70rem);
  margin-inline: auto;
  padding-block: clamp(2rem, 8dvh, 5rem) 4.5rem;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: clamp(1.5rem, 5dvh, 3rem);
}

.hero {
  text-align: center;
}

/* ---- title: rises in while the RGB split converges ---------------------- */
.title {
  margin: 0;
  font-size: clamp(2.2rem, 7vw, 3.6rem);
  line-height: 1.1;
  letter-spacing: -0.02em;
  animation: title-in 1100ms cubic-bezier(0.2, 0.7, 0.2, 1) both;
}

.chromatic {
  color: azure;
  text-shadow:
    rgb(255 0 0 / 0.4) 10px 3px,
    rgb(0 255 255 / 0.5) -3px 5px,
    rgb(255 255 0 / 0.5) -3px -3px,
    rgb(255 0 255 / 0.3) -10px 3px,
    black 3px 3px;
}

@keyframes title-in {
  from {
    opacity: 0;
    transform: translateY(0.6em);
    filter: blur(6px);
    text-shadow:
      rgb(255 0 0 / 0) 34px 6px,
      rgb(0 255 255 / 0) -18px 14px,
      rgb(255 255 0 / 0) -14px -12px,
      rgb(255 0 255 / 0) -34px 8px,
      rgb(0 0 0 / 0) 3px 3px;
  }
  45% {
    opacity: 1;
    filter: blur(0);
  }
}

/* ---- subline: letters fade/blur in once -------------------------------- */
.subline {
  margin: 0.9rem 0 0;
  padding-inline: 1rem;
  font-size: clamp(1rem, 2.6vw, 1.2rem);
  color: white;
  text-shadow: black 2px 2px;
  line-height: 1.6;
}

/* letters come from v-html, hence :deep() */
.seg {
  display: contents;
}

.subline :deep(.word) {
  display: inline-block;
  white-space: nowrap;
}

.subline :deep(.space) {
  white-space: pre-wrap;
}

.subline :deep(.char) {
  display: inline-block;
  white-space: pre;
  animation: char-in 650ms cubic-bezier(0.2, 0.7, 0.2, 1) both;
  animation-delay: calc(var(--subline-start) + var(--i) * var(--char-stagger));
}

@keyframes char-in {
  from {
    opacity: 0;
    transform: translateY(0.35em);
    filter: blur(5px);
  }
}

/* ---- the big number ----------------------------------------------------- */
.count {
  /* inherits the subline's white text + black shadow, like the original */
  margin-inline: 0.4ch 0.1ch;
  font-variant-numeric: tabular-nums;
}

/* ---- link grid ------------------------------------------------------------ */
.links {
  width: 100%;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr));
  gap: clamp(0.75rem, 1.6vw, 1.1rem);
}

@media (prefers-reduced-motion: reduce) {
  .title,
  .subline :deep(.char) {
    animation: none;
  }
}
</style>
