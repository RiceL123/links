const outlet = '<!--app-html-->'
const clientEntry = '/src/entry-client.js'

const isCss = (url) => /\.css(?:$|\?)|[?&]type=style\b/.test(url)

async function collectCss(env) {
  const seen = new Set()
  const css = []
  const visit = async (url) => {
    if (seen.has(url)) return
    seen.add(url)
    await env.transformRequest(url)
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

async function cssText(env, mod) {
  const direct = mod.url + (mod.url.includes('?') ? '&' : '?') + 'direct'
  const res = await env.transformRequest(direct)
  return res?.code ?? ''
}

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
