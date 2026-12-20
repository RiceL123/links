<script setup vapor>
import { computed, onMounted, shallowRef, useTemplateRef } from 'vue'
import Icon from './Icon.vue'
import { useLiquidGlass } from '@/composables/useLiquidGlass'
import { useTooltip } from '@/composables/useTooltip'
import { useCardParallax } from '@/composables/useCardParallax.js'
import previews from '@/assets/previews/index.js'

const props = defineProps({
  title: { type: String, required: true },
  href: { type: String, required: true },
  color: { type: String, default: '#ffffff' },
  icon: { type: String, required: true },
  index: { type: Number, default: 0 },
  description: { type: String, default: '' },
  fullArt: { type: Boolean, default: false },
})

const card = useTemplateRef('card')
const { refracting } = useLiquidGlass(card)
useCardParallax(card)

const tip = useTemplateRef('tip')
const tooltip = useTooltip(card, tip)
const { open, seen, below, shift } = tooltip
const tipId = `tip-${props.icon}`

const preview = previews[props.icon] ?? null
const host = (() => {
  const url = new URL(props.href)
  const domain = url.hostname.replace(/^www\./, '')
  const path = url.pathname.replace(/\/$/, '')
  return path && path.length <= 22 ? domain + path : domain
})()

const pointer = shallowRef(null)

function onMove(e) {
  if (e.pointerType !== 'mouse') return
  const el = e.currentTarget
  pointer.value = { x: e.offsetX / el.offsetWidth, y: e.offsetY / el.offsetHeight }
}
const onLeave = () => (pointer.value = null)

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
  <div
    class="link-item"
    :class="{ open, below }"
    :style="{ '--i': index, '--c': color }"
    @pointerenter="tooltip.onPointerEnter"
    @pointerleave="tooltip.onPointerLeave"
  >
    <a
      ref="card"
      class="link liquid-glass"
      :class="{ tracking: pointer, 'lg-refract': refracting }"
      :href="href"
      rel="me noopener"
      :aria-describedby="`${tipId}-desc ${tipId}-host`"
      :style="style"
      @pointermove="onMove"
      @pointerleave="onLeave"
      @pointerdown="tooltip.onPointerDown"
      @focus="tooltip.onFocus"
      @blur="tooltip.onBlur"
    >
      <span class="link-icon">
        <Icon :name="icon" class="icon-base" />
        <Icon :name="icon" class="icon-ink" />
      </span>
      <span class="link-text">{{ title }}</span>
    </a>
    <div :id="tipId" ref="tip" role="tooltip" class="tip" :class="{ below, full: fullArt && preview }" :style="{ '--shift': `${shift}px` }">
      <img
        v-if="preview"
        class="tip-art"
        :src="seen ? preview.src : undefined"
        :width="preview.width"
        :height="preview.height"
        alt=""
        decoding="async"
      />
      <Icon v-else :name="icon" class="tip-mark" />
      <span class="tip-title">{{ title }}</span>
      <span :id="`${tipId}-host`" class="tip-host">{{ host }}</span>
      <p :id="`${tipId}-desc`" class="tip-desc">{{ description }}</p>
    </div>
  </div>
</template>

<style scoped>
.link-item {
  position: relative;
}

.link-item.open {
  z-index: 30;
}

.link {
  --spring: linear(0, 0.068, 0.22, 0.401, 0.576, 0.726, 0.843, 0.927, 0.983, 1.017, 1.033, 1.038, 1.036, 1.031,
      1.024, 1.017, 1.011, 1.007, 1.003, 1.001, 0.999, 1);
  --delay: calc(var(--intro-delay, 500ms) + var(--i, 0) * 110ms);
  --away-translate: var(--from-x, -100vw) -10vh;
  --away-rotate: -24deg;
  --away-scale: 0.85;
  --sx: 3;
  --sy: -2;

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

  animation: link-slide 950ms cubic-bezier(0.16, 0.84, 0.24, 1) var(--delay) backwards;
}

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

/* data-gyro: the same tilt, driven by the phone's gyro (see useCardParallax.js) */
.link.tracking,
.link[data-gyro] {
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

.link-icon > .icon-base {
  color: azure;
  animation: icon-draw 1100ms cubic-bezier(0.65, 0, 0.35, 1) calc(var(--delay) + 120ms) backwards;
}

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

.link-item.open::before {
  content: '';
  position: absolute;
  inset-inline: 0;
  bottom: 100%;
  height: 14px;
}

.link-item.open.below::before {
  top: 100%;
  bottom: auto;
}

.tip {
  position: absolute;
  bottom: calc(100% + 12px);
  left: 50%;
  z-index: 1;
  isolation: isolate;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  box-sizing: border-box;
  width: min(19rem, calc(100vw - 16px));
  min-height: 9.5rem;
  padding: 0.9rem 1rem 0.95rem;
  overflow: hidden;
  border-radius: 18px;
  --deep: color-mix(in srgb, var(--c) 22%, #15121d);
  color: azure;
  text-align: left;
  background: var(--deep);
  -webkit-backdrop-filter: blur(14px) saturate(170%) brightness(1.05);
  backdrop-filter: blur(14px) saturate(170%) brightness(1.05);
  box-shadow:
    inset 0 0 0 1px color-mix(in srgb, var(--c) 30%, transparent),
    0 14px 34px -10px rgb(0 0 0 / 0.6),
    0 0 28px -8px color-mix(in srgb, var(--c) 40%, transparent);
  transform-origin: 50% 100%;
  translate: calc(-50% + var(--shift, 0px)) 6px;
  scale: 0.96;
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
  transition:
    opacity 140ms ease,
    translate 200ms cubic-bezier(0.2, 0.8, 0.2, 1),
    scale 200ms cubic-bezier(0.2, 0.8, 0.2, 1),
    visibility 0s linear 200ms;
}

.tip::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: inherit;
  background:
    linear-gradient(
      to top,
      color-mix(in srgb, var(--deep) 97%, transparent) 40%,
      color-mix(in srgb, var(--deep) 80%, transparent) 70%,
      color-mix(in srgb, var(--deep) 35%, transparent)
    ),
    linear-gradient(100deg, color-mix(in srgb, var(--c) 26%, transparent), transparent 65%);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--c) 30%, transparent);
}

.tip.below {
  top: calc(100% + 12px);
  bottom: auto;
  transform-origin: 50% 0;
  translate: calc(-50% + var(--shift, 0px)) -6px;
}

.link-item.open > .tip {
  translate: calc(-50% + var(--shift, 0px)) 0;
  scale: 1;
  opacity: 1;
  visibility: visible;
  pointer-events: auto;
  transition:
    opacity 160ms ease,
    translate 240ms cubic-bezier(0.2, 0.8, 0.2, 1),
    scale 240ms cubic-bezier(0.2, 0.8, 0.2, 1),
    visibility 0s;
}

.links.hidden .tip {
  display: none;
}

.tip-art {
  position: absolute;
  inset: 0;
  z-index: -2;
  width: 100%;
  height: 100%;
  object-fit: cover;
  opacity: 1;
  filter: saturate(1.15);
  scale: 1.04;
  transition: scale 2.4s cubic-bezier(0.2, 0.8, 0.2, 1);
}

.link-item.open .tip-art {
  scale: 1;
}

.tip.full {
  justify-content: flex-start;
  min-height: 0;
}

.tip.full .tip-art {
  position: relative;
  inset: auto;
  z-index: 0;
  width: calc(100% + 2rem);
  max-width: none;
  height: auto;
  margin: -0.9rem -1rem 0.35rem;
  object-fit: contain;
  opacity: 1;
  filter: none;
  -webkit-mask-image: linear-gradient(to bottom, #000 78%, transparent);
  mask-image: linear-gradient(to bottom, #000 78%, transparent);
}

.tip.full::after {
  background: linear-gradient(100deg, color-mix(in srgb, var(--c) 20%, transparent), transparent 65%);
}

.tip-mark {
  position: absolute;
  top: -12%;
  right: -6%;
  z-index: -2;
  width: 62%;
  height: auto;
  aspect-ratio: 1;
  color: var(--c);
  opacity: 0.4;
  rotate: -12deg;
}

.tip-title {
  font-size: 1.1rem;
  font-weight: bolder;
  text-shadow: black 1px 1px;
}

.tip-host {
  overflow: hidden;
  font-size: 0.78rem;
  color: #d3d9e3;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-shadow: black 1px 1px;
}

.tip-desc {
  margin: 0.5rem 0 0;
  font-size: 0.86rem;
  line-height: 1.4;
  text-wrap: pretty;
  text-shadow: black 1px 1px 2px;
}

@keyframes link-slide {
  from {
    translate: var(--away-translate);
    rotate: var(--away-rotate);
    scale: var(--away-scale);
  }
}

.links.hidden .link {
  animation: link-leave 650ms cubic-bezier(0.55, 0, 0.75, 0.2) calc(var(--i, 0) * 40ms) both;
}

@keyframes link-leave {
  to {
    translate: var(--away-translate);
    rotate: var(--away-rotate);
    scale: var(--away-scale);
  }
}

@keyframes icon-draw {
  from {
    stroke-dashoffset: 1.05;
  }
}

@media (prefers-reduced-motion: reduce) {
  .links.hidden .link {
    animation: none;
    opacity: 0;
  }

  .link,
  .link.tracking,
  .link[data-gyro],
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

  .tip,
  .tip.below,
  .link-item.open > .tip {
    translate: calc(-50% + var(--shift, 0px)) 0;
    scale: none;
  }

  .tip-art,
  .link-item.open .tip-art {
    scale: none;
    transition: none;
  }
}
</style>
