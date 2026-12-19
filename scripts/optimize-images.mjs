import sharp from 'sharp'
import { mkdir, writeFile, rm, readdir, rename } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const finalDir = path.join(root, 'src/assets/img')
const outDir = finalDir + '.tmp'
const WIDTHS = [640, 1280, 1920, 2560, 3840]
const PORTRAIT = 9 / 16
const PORTRAIT_WIDTHS = [480, 720, 960, 1215]
const QUALITY_DROP = { 2560: 6, 3840: 12 }
const tune = (opts, w) => {
  const d = Object.entries(QUALITY_DROP).findLast(([min]) => w >= +min)?.[1] ?? 0
  return { ...opts, quality: opts.quality - d, ...(opts.alphaQuality && { alphaQuality: opts.alphaQuality - d }) }
}

const IMAGES = {
  background: {
    src: 'art/background.png',
    alpha: false,
    avif: { quality: 50, effort: 5, chromaSubsampling: '4:2:0' },
    webp: { quality: 72, effort: 6, smartSubsample: true },
  },
  hero: {
    src: 'art/hero.png',
    alpha: true,
    avif: { quality: 55, effort: 5, chromaSubsampling: '4:2:0' },
    webp: { quality: 78, alphaQuality: 80, effort: 6, smartSubsample: true },
  },
}

const kb = (n) => (n / 1024).toFixed(1) + 'KB'

await rm(outDir, { recursive: true, force: true })
await mkdir(outDir, { recursive: true })

const imports = []
const entries = []

for (const [name, cfg] of Object.entries(IMAGES)) {
  const input = path.join(root, cfg.src)
  const meta = await sharp(input).metadata()
  const base = () => {
    let s = sharp(input)
    if (!cfg.alpha) s = s.removeAlpha()
    return s
  }

  const variants = { avif: [], webp: [] }
  const portrait = { avif: [], webp: [] }
  const jobs = []
  const encode = (list, prefix, w, img, q = w) => {
    for (const fmt of ['avif', 'webp']) {
      const file = `${prefix}-${w}.${fmt}`
      const id = `${prefix.replaceAll('-', '_')}_${w}_${fmt}`
      imports.push(`import ${id} from './${file}'`)
      list[fmt].push({ w, id })
      jobs.push(
        img().resize({ width: w })[fmt](tune(cfg[fmt], q)).toBuffer().then(async (buf) => {
          await writeFile(path.join(outDir, file), buf)
          console.log(`${file.padEnd(28)} ${kb(buf.length)}`)
        }),
      )
    }
  }
  for (const w of WIDTHS.filter((w) => w <= meta.width)) encode(variants, name, w, base)
  const sliceW = Math.round(meta.height * PORTRAIT)
  const slice = () => base().extract({ left: Math.round((meta.width - sliceW) / 2), top: 0, width: sliceW, height: meta.height })
  for (const w of PORTRAIT_WIDTHS.filter((w) => w <= sliceW)) encode(portrait, `${name}-portrait`, w, slice, (w * meta.width) / sliceW)
  await Promise.all(jobs)

  const lqipBuf = await base()
    .resize({ width: cfg.alpha ? 32 : 48 })
    .blur(0.6)
    .webp({ quality: 40, alphaQuality: 40, effort: 6 })
    .toBuffer()
  const lqip = `data:image/webp;base64,${lqipBuf.toString('base64')}`
  console.log(`${(name + ' LQIP').padEnd(24)} ${lqipBuf.length}B`)

  entries.push(`  ${name}: {
    width: ${meta.width},
    height: ${meta.height},
    lqip: ${JSON.stringify(lqip)},
    avif: [${variants.avif.map((v) => `[${v.w}, ${v.id}]`).join(', ')}],
    webp: [${variants.webp.map((v) => `[${v.w}, ${v.id}]`).join(', ')}],
    portrait: {
      aspect: ${sliceW / meta.height},
      avif: [${portrait.avif.map((v) => `[${v.w}, ${v.id}]`).join(', ')}],
      webp: [${portrait.webp.map((v) => `[${v.w}, ${v.id}]`).join(', ')}],
    },
  }`)
}

const manifestSrc = `${imports.join('\n')}

export default {
${entries.join(',\n')},
}
`
await writeFile(path.join(outDir, 'manifest.js'), manifestSrc)
await rm(finalDir, { recursive: true, force: true })
await rename(outDir, finalDir)
console.log('wrote', path.relative(root, path.join(finalDir, 'manifest.js')), (await readdir(finalDir)).length, 'files')
