<script setup vapor>
import { computed, onScopeDispose, useTemplateRef, watchEffect } from 'vue'
import { useFinePointer, useReducedMotion } from '@/composables/useMediaQuery.js'
import { usePointer } from '@/composables/usePointer.js'
import { useWindowSize } from '@/composables/useWindowSize.js'

const reducedMotion = useReducedMotion()
const finePointer = useFinePointer()
const enabled = computed(() => finePointer.value && !reducedMotion.value)

const canvas = useTemplateRef('canvas')
const viewport = useWindowSize()

let ctx = null
let stars = []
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
let prev = null

function spawnOne(x, y, dx, dy) {
  const finalSize = rand(0.6, 2.2)
  stars.push({
    x,
    y,
    // inherit a little of the pointer's motion, then drift gently downward
    vx: dx * 0.015 + rand(-0.35, 0.35),
    vy: dy * 0.015 + rand(0.05, 0.45),
    finalSize,
    size: finalSize * 2,
    age: 0,
    alpha: rand(0.6, 1),
    rgb: `${Math.round(rand(155, 210))} ${Math.round(rand(120, 175))} ${Math.round(rand(200, 255))}`,
  })
}

function spawn({ x, y, dx, dy }) {
  const from = prev ?? { x: x - dx, y: y - dy }
  let dist = Math.hypot(x - from.x, y - from.y)
  // pointer left the window and came back elsewhere: don't draw a line across the page
  if (dist > 300) {
    from.x = x
    from.y = y
    dist = 0
  }
  const steps = Math.max(1, Math.min(Math.ceil(dist / SPACING), 24))
  for (let n = 1; n <= steps; n++) {
    const t = n / steps
    spawnOne(from.x + (x - from.x) * t, from.y + (y - from.y) * t, dx, dy)
  }
  prev = { x, y }
  if (stars.length > MAX_STARS) stars.splice(0, stars.length - MAX_STARS)
}

function tick(now) {
  // normalise to a 60fps step so high-refresh displays don't speed things up
  const dt = Math.min(now - (last || now), 50)
  const k = dt / (1000 / 60)
  last = now

  const { width, height } = viewport.value
  ctx.clearRect(0, 0, width, height)

  stars = stars.filter((s) => {
    s.x += (s.vx + rand(-0.15, 0.15)) * k
    s.vx *= 0.96 ** k
    s.y += s.vy * k
    s.vy = s.vy * 0.985 ** k + 0.006 * k // slow, floaty fall
    s.alpha -= 0.0022 * k // ~6–7s lifetime
    s.age += dt
    s.size = s.finalSize * (s.age < 2500 ? 2 - s.age / 2500 : 1)

    if (s.alpha <= 0 || s.y > height || s.x < 0 || s.x > width) return false

    ctx.fillStyle = `rgb(${s.rgb} / ${s.alpha})`
    ctx.beginPath()
    ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2)
    ctx.fill()
    return true
  })

  // idle → stop the loop; the next pointer move restarts it
  frame = stars.length ? requestAnimationFrame(tick) : 0
  if (!frame) last = 0
}

usePointer((p) => {
  if (!enabled.value || !ctx || p.type !== 'mouse') return
  spawn(p)
  if (!frame) frame = requestAnimationFrame(tick)
})

const stop = () => {
  cancelAnimationFrame(frame)
  frame = 0
  last = 0
  stars = []
  prev = null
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
