// Build-time prerender (SSG): https://vite.dev/guide/ssr.html#pre-rendering-ssg
// Follows Vite's playground/ssr-vue/prerender.js, using Vite's JS API so one
// `npm run build` does everything:
//   1. client build           -> dist/            (as before)
//   2. SSR build of the entry -> dist/.ssr/       (temporary)
//   3. render() and inject into dist/index.html at <!--app-html-->
//   4. delete the SSR bundle
import fs from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'vite'

const root = path.resolve(import.meta.dirname, '..')
const dist = path.join(root, 'dist')
const ssrOut = path.join(dist, '.ssr')
const outlet = '<!--app-html-->'

await build({ root })
await build({
  root,
  logLevel: 'warn',
  build: { ssr: 'src/entry-server.js', outDir: ssrOut, emptyOutDir: true, copyPublicDir: false },
})

try {
  const templatePath = path.join(dist, 'index.html')
  const template = await fs.readFile(templatePath, 'utf8')
  if (!template.includes(outlet)) throw new Error(`${outlet} placeholder missing from index.html`)

  const { render } = await import(pathToFileURL(path.join(ssrOut, 'entry-server.js')).href)
  const { html } = await render('/')
  // Vue logs setup errors and still resolves, so an empty render means it crashed
  if (!html.trim()) throw new Error('SSR render produced no HTML (see the error logged above)')
  await fs.writeFile(templatePath, template.replace(outlet, () => html))
  console.log(`prerendered dist/index.html (+${(html.length / 1024).toFixed(1)} KB of HTML)`)
} finally {
  await fs.rm(ssrOut, { recursive: true, force: true })
}
