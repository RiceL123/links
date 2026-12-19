<script setup vapor>
import { computed, onMounted, shallowRef, useTemplateRef } from 'vue'
import Icon from './Icon.vue'
import { useLiquidGlass } from '@/composables/useLiquidGlass'

const props = defineProps({
  title: { type: String, required: true },
  href: { type: String, required: true },
  color: { type: String, default: '#ffffff' },
  icon: { type: String, required: true },
  index: { type: Number, default: 0 },
})

const card = useTemplateRef('card')
const { refracting } = useLiquidGlass(card)

// pointer position inside the card, 0..1 (null when not hovered by a mouse)
const pointer = shallowRef(null)

// children have pointer-events: none, so offsetX/Y are always card-local
function onMove(e) {
  if (e.pointerType !== 'mouse') return
  const el = e.currentTarget
  pointer.value = { x: e.offsetX / el.offsetWidth, y: e.offsetY / el.offsetHeight }
}
const onLeave = () => (pointer.value = null)

// Entrance: each card starts just past the left edge of the viewport, wherever
// it sits in the grid. offsetLeft ignores transforms, so this measures the
// card's resting spot even while the (backwards-filled) entrance pose is applied.
// Until this runs (before hydration), CSS falls back to -100vw.
const fromX = shallowRef(null)
onMounted(() => {
  let left = 0
  for (let el = card.value; el; el = el.offsetParent) left += el.offsetLeft
  fromX.value = -(left + card.value.offsetWidth + 24)
})

const style = computed(() => ({
  '--i': props.index,
  '--c': props.color,
  ...(fromX.value !== null && { '--from-x': `${fromX.value}px` }),
  ...(pointer.value && {
    '--px': pointer.value.x.toFixed(3),
    '--py': pointer.value.y.toFixed(3),
  }),
}))
</script>

<template>
  <a
    ref="card"
    class="link liquid-glass"
    :class="{ tracking: pointer, 'lg-refract': refracting }"
    :href="href"
    rel="me noopener"
    :style="style"
    @pointermove="onMove"
    @pointerleave="onLeave"
  >
    <!-- two copies of the same symbol: a base that is always fully drawn, and
         an "ink" layer in the card colour that draws over it on hover. -->
    <span class="link-icon">
      <Icon :name="icon" class="icon-base" />
      <Icon :name="icon" class="icon-ink" />
    </span>
    <span class="link-text">{{ title }}</span>
  </a>
</template>

<style scoped>
.link {
  /* gentle critically-ish damped spring (~4% overshoot) */
  --spring: linear(0, 0.068, 0.22, 0.401, 0.576, 0.726, 0.843, 0.927, 0.983, 1.017, 1.033, 1.038, 1.036, 1.031,
      1.024, 1.017, 1.011, 1.007, 1.003, 1.001, 0.999, 1);
  --delay: calc(var(--intro-delay, 500ms) + var(--i, 0) * 110ms);
  /* the off-screen pose: where cards fly in from, and back out to when hidden */
  --away-translate: var(--from-x, -100vw) -10vh;
  --away-rotate: -24deg;
  --away-scale: 0.85;
  /* chromatic text-shadow offsets (px); follow the pointer while hovered */
  --sx: 3;
  --sy: -2;

  /* liquid glass: rounder corners read as a thick moulded pane */
  --lg-radius: 20px;

  display: flex;
  align-items: center;
  gap: 1rem;
  height: 4.5em;
  padding: 1em;
  color: azure;
  text-decoration: none;
  cursor: var(--cursor-pointer, pointer);
  -webkit-tap-highlight-color: transparent;

  transform: perspective(600px) rotateX(0deg) rotateY(0deg);
  transition:
    transform 0.35s cubic-bezier(0.2, 0.8, 0.2, 1),
    scale 0.45s var(--spring),
    box-shadow 0.3s ease;

  animation:
    link-fade 450ms ease-out var(--delay) backwards,
    link-slide 950ms cubic-bezier(0.16, 0.84, 0.24, 1) var(--delay) backwards;
}

/* colour tint + a soft specular spot that follows the pointer */
.link::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: inherit;
  pointer-events: none;
  background:
    radial-gradient(
      circle at calc(var(--px, 0.3) * 100%) calc(var(--py, 0.2) * 100%),
      rgb(255 255 255 / 0.2),
      transparent 55%
    ),
    color-mix(in srgb, var(--c) 18%, transparent);
  opacity: 0;
  transition: opacity 0.35s ease;
}

.link > * {
  pointer-events: none;
}

.link:hover,
.link:focus-visible {
  scale: 1.04;
}

.link:hover::after,
.link:focus-visible::after {
  opacity: 1;
}

.link.tracking {
  transform: perspective(600px) rotateX(calc((0.5 - var(--py)) * 10deg)) rotateY(calc((var(--px) - 0.5) * 10deg));
  transition:
    transform 0.12s linear,
    scale 0.45s var(--spring),
    box-shadow 0.3s ease;
  --sx: calc((var(--px) - 0.5) * 10);
  --sy: calc((var(--py) - 0.5) * 10);
}

.link:focus-visible {
  outline: 2px solid var(--c);
  outline-offset: 3px;
}

.link-icon {
  position: relative;
  flex: none;
  width: 3em;
  height: 3em;
}

.link-icon > :deep(svg) {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

/* always fully drawn in the rest colour; its one-off intro draw-in lives here
   and nothing about hover ever touches this `animation` */
.link-icon > .icon-base {
  /* light stroke on the icon's own dark halo: ~18:1, matches the titles */
  color: azure;
  animation: icon-draw 1100ms cubic-bezier(0.65, 0, 0.35, 1) calc(var(--delay) + 120ms) backwards;
}

/* colour layer: hidden at dashoffset 1, drawn at 0. A transition (not a
   keyframe) so leaving mid-hover reverses smoothly from wherever it is. */
.link-icon > .icon-ink {
  color: var(--c);
  stroke-dashoffset: 1.05;
  transition: stroke-dashoffset 600ms cubic-bezier(0.4, 0, 0.6, 1);
}

.link:hover .icon-ink,
.link:focus-visible .icon-ink {
  stroke-dashoffset: 0;
  transition-duration: 900ms;
  transition-timing-function: cubic-bezier(0.65, 0, 0.35, 1);
}

.link-text {
  font-size: larger;
  font-weight: bolder;
  text-shadow:
    rgb(255 0 0 / 0.4) calc(var(--sx) * 1px) calc(var(--sy) * 1px),
    rgb(0 255 255 / 0.5) calc(var(--sx) * -1px) calc(var(--sy) * -1px),
    black 2px 2px;
}

@keyframes link-fade {
  from {
    opacity: 0;
  }
}

/* the original's vibe: sweep in from just off the left edge (and a little
   above), tipped back, and swing level as it lands */
@keyframes link-slide {
  from {
    translate: var(--away-translate);
    rotate: var(--away-rotate);
    scale: var(--away-scale);
  }
}

/* "background art by me" toggle: the cards fly back out to the same pose,
   clearing the screen for the art. Showing them again swaps back to the
   entrance animations above, which replay (App.vue drops the load delay). */
.links.hidden .link {
  animation: link-leave 650ms cubic-bezier(0.55, 0, 0.75, 0.2) calc(var(--i, 0) * 40ms) both;
}

@keyframes link-leave {
  to {
    translate: var(--away-translate);
    rotate: var(--away-rotate);
    scale: var(--away-scale);
    opacity: 0;
  }
}

/* pathLength="1" on every shape: offset 1 = undrawn, 0 = fully drawn */
@keyframes icon-draw {
  from {
    stroke-dashoffset: 1.05;
  }
}

@media (prefers-reduced-motion: reduce) {
  /* no fly-out: just hide */
  .links.hidden .link {
    animation: none;
    opacity: 0;
  }

  .link,
  .link.tracking,
  .link-icon > .icon-base,
  .link-icon > .icon-ink {
    animation: none;
    transform: none;
    transition: none;
  }
  .link:hover,
  .link:focus-visible {
    scale: none;
  }
}
</style>
