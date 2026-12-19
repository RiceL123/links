// Dev-server counterpart of scripts/prerender.mjs: `vite` (dev) serves the
// server-rendered page too, so the client always hydrates real markup and
// mismatches show up while developing instead of only in production.
// Same steps as the dev handler in https://vite.dev/guide/ssr.html#setting-up-the-dev-server
// (ssrLoadModule the server entry, render, replace the placeholder), done in
// transformIndexHtml so Vite keeps serving index.html itself (no express server).
const outlet = '<!--app-html-->'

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
          return html.replace(outlet, () => appHtml)
        } catch (e) {
          server.ssrFixStacktrace(e)
          throw e
        }
      },
    },
  }
}
