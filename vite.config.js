import { fileURLToPath, URL } from 'node:url'

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { ssrDev } from './scripts/ssr-dev-plugin.mjs'

/**
 * Inline the (single, ~3 KB gzipped) stylesheet into index.html so first paint
 * doesn't wait on a render-blocking CSS request.
 */
function inlineCss() {
  return {
    name: 'inline-css',
    apply: 'build',
    enforce: 'post',
    transformIndexHtml: {
      order: 'post',
      handler(html, { bundle }) {
        if (!bundle) return html
        return html.replace(/<link rel="stylesheet"[^>]*href="\/([^"]+\.css)"[^>]*>/g, (tag, file) => {
          const asset = bundle[file]
          if (!asset || asset.type !== 'asset') return tag
          delete bundle[file]
          return `<style>${String(asset.source).replaceAll('</style', '<\\/style')}</style>`
        })
      },
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [vue(), inlineCss(), ssrDev()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})
