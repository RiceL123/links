import fs from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'

const root = path.resolve(import.meta.dirname, '..')
const srcDir = path.join(root, 'art/cursors')
const outDir = path.join(root, 'src/assets/cursors')

const LEAN_STEP = 15
const MAX_LEAN = 45
const SCALE = 0.78
const TIP = { x: 12, y: 0 }
const MAX_CURSOR = 128

const kinds = [
  { name: 'default', file: 'cursor_1.png', fallback: 'auto' },
  { name: 'pointer', file: 'cursor.png', fallback: 'pointer' },
]
const leans = Array.from({ length: MAX_LEAN / LEAN_STEP + 1 }, (_, i) => i * LEAN_STEP)

await fs.rm(outDir, { recursive: true, force: true })
await fs.mkdir(outDir, { recursive: true })

const rules = new Map()

for (const kind of kinds) {
  const src = path.join(srcDir, kind.file)
  const { width: W, height: H } = await sharp(src).metadata()
  const w = Math.round(W * SCALE)
  const h = Math.round(H * SCALE)

  for (const side of ['l', 'r']) {
    const tip = side === 'l' ? { x: TIP.x * SCALE, y: TIP.y * SCALE } : { x: w - TIP.x * SCALE, y: TIP.y * SCALE }

    for (const lean of leans) {
      const deg = side === 'r' ? lean : -lean
      let img = sharp(src).resize(w, h)
      if (side === 'r') img = img.flop()
      const { data, info } = await img
        .rotate(deg, { background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .png()
        .toBuffer({ resolveWithObject: true })
      if (info.width > MAX_CURSOR || info.height > MAX_CURSOR) {
        throw new Error(`${kind.name}-${side}${lean}: ${info.width}×${info.height} exceeds ${MAX_CURSOR}px; lower SCALE`)
      }

      const t = (deg * Math.PI) / 180
      const dx = tip.x - w / 2
      const dy = tip.y - h / 2
      const hx = Math.round(info.width / 2 + dx * Math.cos(t) - dy * Math.sin(t))
      const hy = Math.round(info.height / 2 + dx * Math.sin(t) + dy * Math.cos(t))
      const clamp = (v, max) => Math.min(Math.max(v, 0), max - 1)

      const file = `${kind.name}-${side}${lean}.png`
      await fs.writeFile(path.join(outDir, file), data)

      const key = `${side}${lean}`
      if (!rules.has(key)) rules.set(key, [])
      rules
        .get(key)
        .push(`--cursor-${kind.name}: url('./${file}') ${clamp(hx, info.width)} ${clamp(hy, info.height)}, ${kind.fallback};`)
    }
  }
}

const css = [
  ...[...rules].map(([key, decls]) => {
    const selector = key === 'l0' ? ':root' : `:root[data-cursor='${key}']`
    return `${selector} {\n${decls.map((d) => `  ${d}`).join('\n')}\n}\n`
  }),
].join('\n')
await fs.writeFile(path.join(outDir, 'cursors.css'), css)

console.log(`wrote ${rules.size * kinds.length} cursors + cursors.css to ${path.relative(root, outDir)}/`)
