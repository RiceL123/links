import { renderToString } from 'vue/server-renderer'
import { createApp } from '@/app.js'

/**
 * Render the app to an HTML string (used by scripts/prerender.mjs at build time).
 * Same shape as create-vite-extra's template-ssr-vue entry-server.js.
 * @param {string} _url  unused: one page, no router
 */
export async function render(_url) {
  const { app } = createApp()
  // SSR context; @vitejs/plugin-vue records used component module ids on ctx.modules.
  const ctx = {}
  const html = await renderToString(app, ctx)
  return { html }
}
