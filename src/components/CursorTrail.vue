<script setup vapor>
import { computed, onScopeDispose, useTemplateRef, watchEffect } from 'vue'
import { useFinePointer, useReducedMotion } from '@/composables/useMediaQuery.js'
import { useEventListener } from '@/composables/useEventListener.js'
import { useWindowSize } from '@/composables/useWindowSize.js'

const reducedMotion = useReducedMotion()
const finePointer = useFinePointer()
const enabled = computed(() => finePointer.value && !reducedMotion.value)

const canvas = useTemplateRef('canvas')
const viewport = useWindowSize()

let ctx = null
let frame = 0
let last = 0

// keep the backing store in sync with CSS size × devicePixelRatio
watchEffect(() => {
  const el = canvas.value
  if (!el) {
    ctx = null
    return
  }
  const { width, height, dpr } = viewport.value
  el.width = Math.round(width * dpr)
  el.height = Math.round(height * dpr)
  ctx = el.getContext('2d')
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
})

const rand = (min, max) => min + Math.random() * (max - min)

const MAX_STARS = 1800
const SPACING = 7 // px between bubbles along the path, so fast swipes still leave a continuous trail
const TAU = Math.PI * 2

// Struct-of-arrays particle pool: no per-particle objects, no per-frame
// allocations. Live particles are always [0, count), oldest first.
const X = new Float64Array(MAX_STARS)
const Y = new Float64Array(MAX_STARS)
const VX = new Float64Array(MAX_STARS)
const VY = new Float64Array(MAX_STARS)
const SIZE = new Float64Array(MAX_STARS) // final radius; drawn at 2× shrinking to 1× over 2.5s
const AGE = new Float64Array(MAX_STARS)
const ALPHA = new Float64Array(MAX_STARS)
const COLOR = new Array(MAX_STARS) // opaque 'rgb(r g b)'; opacity goes through globalAlpha
let count = 0

function spawnOne(x, y, dx, dy) {
  if (count === MAX_STARS) dropOldest(1)
  const i = count++
  X[i] = x
  Y[i] = y
  // inherit a little of the pointer's motion, then drift gently downward
  VX[i] = dx * 0.015 + rand(-0.35, 0.35)
  VY[i] = dy * 0.015 + rand(0.05, 0.45)
  SIZE[i] = rand(0.6, 2.2)
  AGE[i] = 0
  ALPHA[i] = rand(0.6, 1)
  COLOR[i] = `rgb(${Math.round(rand(155, 210))} ${Math.round(rand(120, 175))} ${Math.round(rand(200, 255))})`
}

function dropOldest(n) {
  for (const a of [X, Y, VX, VY, SIZE, AGE, ALPHA]) a.copyWithin(0, n, count)
  COLOR.copyWithin(0, n, count)
  count -= n
}

let prevX = 0
let prevY = 0
let hasPrev = false

function spawn(x, y, dx, dy) {
  let fx = hasPrev ? prevX : x - dx
  let fy = hasPrev ? prevY : y - dy
  let dist = Math.hypot(x - fx, y - fy)
  // pointer left the window and came back elsewhere: don't draw a line across the page
  if (dist > 300) {
    fx = x
    fy = y
    dist = 0
  }
  const steps = Math.max(1, Math.min(Math.ceil(dist / SPACING), 24))
  for (let n = 1; n <= steps; n++) {
    const t = n / steps
    spawnOne(fx + (x - fx) * t, fy + (y - fy) * t, dx, dy)
  }
  prevX = x
  prevY = y
  hasPrev = true
}

function tick(now) {
  // normalise to a 60fps step so high-refresh displays don't speed things up
  const dt = Math.min(now - (last || now), 50)
  const k = dt / (1000 / 60)
  last = now
  const fx = 0.96 ** k
  const fy = 0.985 ** k

  const { width, height } = viewport.value
  ctx.clearRect(0, 0, width, height)

  let live = 0
  for (let i = 0; i < count; i++) {
    const x = X[i] + (VX[i] + rand(-0.15, 0.15)) * k
    const y = Y[i] + VY[i] * k
    const alpha = ALPHA[i] - 0.0022 * k // ~6–7s lifetime
    const age = AGE[i] + dt
    if (alpha <= 0 || y > height || x < 0 || x > width) continue

    const size = SIZE[i] * (age < 2500 ? 2 - age / 2500 : 1)
    ctx.globalAlpha = alpha
    ctx.fillStyle = COLOR[i]
    ctx.beginPath()
    ctx.arc(x, y, size, 0, TAU)
    ctx.fill()

    // compact survivors to the front, keeping spawn order
    X[live] = x
    Y[live] = y
    VX[live] = VX[i] * fx
    VY[live] = VY[i] * fy + 0.006 * k // slow, floaty fall
    SIZE[live] = SIZE[i]
    AGE[live] = age
    ALPHA[live] = alpha
    COLOR[live] = COLOR[i]
    live++
  }
  count = live
  ctx.globalAlpha = 1

  // idle → stop the loop; the next pointer move restarts it
  frame = count ? requestAnimationFrame(tick) : 0
  if (!frame) last = 0
}

let lastX = 0
let lastY = 0
let seen = false
useEventListener(
  () => (enabled.value ? window : null),
  'pointermove',
  (e) => {
    const { clientX: x, clientY: y } = e
    const dx = seen ? x - lastX : 0
    const dy = seen ? y - lastY : 0
    lastX = x
    lastY = y
    seen = true
    if (!ctx || e.pointerType !== 'mouse') return
    spawn(x, y, dx, dy)
    frame ||= requestAnimationFrame(tick)
  },
)

const stop = () => {
  if (frame) cancelAnimationFrame(frame)
  frame = 0
  last = 0
  count = 0
  hasPrev = false
}

watchEffect(() => {
  if (!enabled.value) stop()
})
onScopeDispose(stop)
</script>

<template>
  <canvas v-if="enabled" ref="canvas" class="trail" aria-hidden="true"></canvas>
</template>

<style scoped>
.trail {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  z-index: 0;
}
</style>
