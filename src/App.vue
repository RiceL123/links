<script setup vapor>
import { computed } from 'vue'
import { links } from './links.js'
import WebLink from './components/WebLink.vue'
import GlassFilters from './components/GlassFilters.vue'
import CursorTrail from './components/CursorTrail.vue'
import Backdrop from './components/Backdrop.vue'
import { useReducedMotion } from '@/composables/useMediaQuery.js'
import { useCountUp } from '@/composables/useCountUp.js'
import { useLinksVisible } from '@/composables/useLinksVisible.js'

// ---- intro timeline (ms) --------------------------------------------------
const SUBLINE_START = 350 // first subline letter
const CHAR_STAGGER = 28 // per-letter stagger
const CARDS_START = 600 // --intro-delay handed to WebLink
const COUNT_DURATION = 2200

const reducedMotion = useReducedMotion()
const { linksVisible } = useLinksVisible()

/** Split copy into words → chars, carrying a running index for the stagger. */
function splitText(segments) {
  let i = 0
  return segments.map((text) => {
    if (text === null) return { kind: 'count', i: i++ }
    return {
      kind: 'text',
      words: text
        .split(/(\s+)/)
        .filter(Boolean)
        .map((word) => ({
          space: /^\s+$/.test(word),
          chars: [...word].map((ch) => ({ ch, i: i++ })),
        })),
    }
  })
}

// `null` marks where the counter goes.
const subline = computed(() => splitText(['hello. how are you? have a good x', null, ' day']))
const countIndex = computed(() => subline.value.find((s) => s.kind === 'count').i)

// ---- "have a good x N day" ------------------------------------------------
const goodDayTarget = 100_000_000 + Math.floor(Math.random() * 900_000_000)
const fmt = new Intl.NumberFormat('en')

const { value: goodDays, done: counted } = useCountUp(goodDayTarget, {
  duration: COUNT_DURATION,
  delay: SUBLINE_START + countIndex.value * CHAR_STAGGER,
  instant: reducedMotion,
})
const goodDaysText = computed(() => fmt.format(goodDays.value))

// the good days keep piling up, so the number keeps getting bigger:
// +1px for every 500 days counted past the intro (≈ every 8s at 60/s)
const GROW_EVERY = 500
const countGrowth = computed(() => Math.floor(Math.max(0, goodDays.value - goodDayTarget) / GROW_EVERY))

const introVars = {
  '--subline-start': `${SUBLINE_START}ms`,
  '--char-stagger': `${CHAR_STAGGER}ms`,
  '--intro-delay': `${CARDS_START}ms`,
}
</script>

<template>
  <GlassFilters />
  <Backdrop />
  <CursorTrail />

  <main class="page" :style="introVars">
    <header class="hero">
      <h1 class="title chromatic">RiceL123 Links</h1>

      <p class="subline">
        <span class="sr-only">hello. how are you? have a good x{{ fmt.format(goodDayTarget) }} day</span>
        <template v-for="(seg, s) in subline" :key="s">
          <span
            v-if="seg.kind === 'count'"
            class="count char"
            :class="{ settled: counted }"
            :style="{ '--i': seg.i, fontSize: `calc(1em + ${countGrowth}px)` }"
            aria-hidden="true"
          >{{ goodDaysText }}</span>
          <template v-else>
            <span
              v-for="(word, w) in seg.words"
              :key="w"
              :class="word.space ? 'space' : 'word'"
              aria-hidden="true"
            ><span v-for="c in word.chars" :key="c.i" class="char" :style="{ '--i': c.i }">{{ c.ch }}</span></span>
          </template>
        </template>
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

.word {
  display: inline-block;
  white-space: nowrap;
}

.space {
  white-space: pre-wrap;
}

.char {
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
  margin-inline: 0.4ch 0.1ch;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  color: #ffd6f2;
  transform-origin: 50% 70%;
}

.count.settled {
  animation: count-settle 700ms cubic-bezier(0.3, 1.6, 0.5, 1) both;
  text-shadow:
    rgb(255 0 0 / 0.45) 2px 1px,
    rgb(0 255 255 / 0.55) -2px 1px,
    black 2px 2px;
  transition: text-shadow 600ms ease;
}

@keyframes count-settle {
  0% { transform: scale(1); }
  35% { transform: scale(1.14); }
  100% { transform: scale(1); }
}

/* ---- link grid ------------------------------------------------------------ */
.links {
  width: 100%;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr));
  gap: clamp(0.75rem, 1.6vw, 1.1rem);
  transition: opacity 500ms ease, filter 500ms ease, translate 500ms ease;
}

.links.hidden {
  opacity: 0;
  filter: blur(8px);
  translate: 0 1rem;
}

@media (prefers-reduced-motion: reduce) {
  .title,
  .char,
  .count.settled {
    animation: none;
  }
}
</style>
