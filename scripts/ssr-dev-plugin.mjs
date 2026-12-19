// Dev-server counterpart of scripts/prerender.mjs: `vite` (dev) serves the
// server-rendered page too, so the client always hydrates real markup and
// mismatches show up while developing instead of only in production.
// Same steps as the dev handler in https://vite.dev/guide/ssr.html#setting-up-the-dev-server
// (ssrLoadModule the server entry, render, replace the placeholder), done in
// transformIndexHtml so Vite keeps serving index.html itself (no express server).
//
// In dev, Vite loads CSS through JS modules, i.e. only after the page has
// painted, so server-rendered markup would flash unstyled first. The production
// build inlines the CSS into index.html; to match, this also inlines every
// stylesheet the client entry imports (global CSS and each SFC's <style>) as
// <style data-vite-dev-id> tags, which Vite's dev client adopts and keeps
// hot-updating instead of adding duplicates.
const outlet = '<!--app-html-->'
const clientEntry = '/src/entry-client.js'

const isCss = (url) => /\.css(?:$|\?)|[?&]type=style\b/.test(url)

/** Walk the client module graph from the entry and return its CSS modules, in import order. */
async function collectCss(env) {
  const seen = new Set()
  const css = []
  const visit = async (url) => {
    if (seen.has(url)) return
    seen.add(url)
    await env.transformRequest(url) // makes sure the module's imports are in the graph
    const mod = await env.moduleGraph.getModuleByUrl(url)
    for (const dep of mod?.importedModules ?? []) {
      if (!dep.url || dep.url.includes('/node_modules/')) continue
      if (isCss(dep.url)) {
        if (!seen.has(dep.url)) css.push(dep)
        seen.add(dep.url)
      } else await visit(dep.url)
    }
  }
  await visit(clientEntry)
  return css
}

/** The raw CSS of a module (Vite serves CSS as text for `?direct` requests). */
async function cssText(env, mod) {
  const direct = mod.url + (mod.url.includes('?') ? '&' : '?') + 'direct'
  const res = await env.transformRequest(direct)
  return res?.code ?? ''
}

/** @returns {import('vite').Plugin} */
export function ssrDev() {
  return {
    name: 'ssr-dev',
    apply: 'serve',
    transformIndexHtml: {
      order: 'post',
      async handler(html, { server }) {
        if (!server || !html.includes(outlet)) return html
        try {
          const { render } = await server.ssrLoadModule('/src/entry-server.js')
          const { html: appHtml } = await render('/')

          const env = server.environments.client
          const styles = []
          for (const mod of await collectCss(env)) {
            const code = (await cssText(env, mod)).replaceAll('</style', '<\\/style')
            styles.push(`<style data-vite-dev-id="${mod.id}">${code}</style>`)
          }

          return html.replace('</head>', () => `${styles.join('\n')}\n</head>`).replace(outlet, () => appHtml)
        } catch (e) {
          server.ssrFixStacktrace(e)
          throw e
        }
      },
    },
  }
}
