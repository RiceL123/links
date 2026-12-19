import { createHash } from 'node:crypto'
import { mkdir, writeFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { links } from '../src/links.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outDir = path.join(root, 'src/assets/previews')
const WIDTH = 480
const FROM_SITE = new Set(['youtube', 'github', 'twitch', 'instagram', 'twitter', 'myanimelist', 'jstris', 'tetrio', 'osu', 'spotify', 'reddit'])
const written = new Map()
const headers = { 'user-agent': 'Mozilla/5.0 (compatible; link-preview-fetcher)', accept: 'text/html,*/*' }

const decode = (s) =>
  s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')

function meta(html, names) {
  for (const name of names) {
    for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
      const key = tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1]
      if (key?.toLowerCase() !== name) continue
      const content = tag.match(/\bcontent\s*=\s*["']([^"']*)["']/i)?.[1]
      if (content) return decode(content)
    }
  }
}

async function looksLike(buf) {
  const px = await sharp(buf).greyscale().resize(8, 8, { fit: 'fill' }).raw().toBuffer()
  const mean = px.reduce((a, b) => a + b, 0) / px.length
  const bits = [...px].map((v) => (v > mean ? '1' : '0')).join('')
  return createHash('sha256').update(bits).digest('hex').slice(0, 10)
}

async function preview(link) {
  const page = FROM_SITE.has(link.icon) ? new URL(link.href).origin + '/' : link.href
  const res = await fetch(page, { headers, redirect: 'follow', signal: AbortSignal.timeout(15000) })
  const html = await res.text()
  const image = meta(html, ['og:image', 'og:image:url', 'twitter:image', 'twitter:image:src'])
  const description = meta(html, ['og:description', 'twitter:description', 'description'])
  if (!image) return { status: res.status, description }
  const url = new URL(image, res.url).href
  if (/favicon/i.test(url)) return { status: res.status, description, image: url, skipped: true }
  const img = await fetch(url, { headers, signal: AbortSignal.timeout(15000) })
  if (!img.ok) return { status: res.status, description, image: url, error: `image ${img.status}` }
  const buf = Buffer.from(await img.arrayBuffer())
  const HEIGHT = Math.round(WIDTH / 1.91)
  const source = sharp(buf, { animated: false, density: 300 })
  const { width, height } = await source.metadata()
  let pipeline
  if (link.fullArt) {
    pipeline = source.resize({ width: WIDTH, height: WIDTH, fit: 'inside' })
  } else if (width / height < 1.4) {
    const { dominant } = await sharp(buf).stats()
    const size = Math.round(HEIGHT * 0.8)
    const logo = await sharp(buf, { density: 300 }).resize({ width: size, height: size, fit: 'contain', background: { ...dominant, alpha: 0 } }).png().toBuffer()
    pipeline = sharp({ create: { width: WIDTH, height: HEIGHT, channels: 3, background: dominant } }).composite([
      { input: logo, top: Math.round((HEIGHT - size) / 2), left: WIDTH - size - Math.round(HEIGHT * 0.1) },
    ])
  } else {
    pipeline = source.resize({ width: WIDTH, height: HEIGHT, fit: 'cover' })
  }
  const { data, info } = await pipeline.webp({ quality: 78 }).toBuffer({ resolveWithObject: true })
  const file = `${await looksLike(buf)}.webp`
  if (!written.has(file)) {
    await writeFile(path.join(outDir, file), data)
    written.set(file, `p${written.size}`)
  }
  return { status: res.status, description, image: url, file, width: info.width, height: info.height }
}

await rm(outDir, { recursive: true, force: true })
await mkdir(outDir, { recursive: true })
const report = {}
for (const link of links) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      report[link.icon] = await preview(link)
      break
    } catch (e) {
      report[link.icon] = { error: e.message }
    }
  }
  console.log(link.icon.padEnd(12), report[link.icon].image?.slice(0, 70) ?? '', report[link.icon].file ?? report[link.icon].error ?? (report[link.icon].skipped ? 'skipped' : 'no image'))
}

const entries = Object.entries(report).filter(([, r]) => r.file)
const manifest = [
  ...[...written].map(([file, id]) => `import ${id} from './${file}?no-inline'`),
  '',
  'export default {',
  ...entries.map(([icon, r]) => `  ${JSON.stringify(icon)}: { src: ${written.get(r.file)}, width: ${r.width}, height: ${r.height} },`),
  '}',
  '',
].join('\n')
await writeFile(path.join(outDir, 'index.js'), manifest)
