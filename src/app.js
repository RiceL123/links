// Universal app factory, shared by entry-client.js (browser) and
// entry-server.js (build-time prerender). Mirrors the `app.js` / `createApp()`
// structure from https://vuejs.org/guide/scaling-up/ssr.html#code-structure
// (Vite's SSR guide calls the same file src/main.js).
//
// Vapor deviation: the docs use createSSRApp() on both sides. For an all-Vapor
// app the browser hydrates with createVaporSSRApp() (keeps the VDOM runtime
// out of the bundle), but `vue` in Node is the VDOM-only build — vapor SFCs are
// compiled by compiler-ssr into plain ssrRender components there — so the
// server renders with createSSRApp(). import.meta.env.SSR is replaced at build
// time, so each bundle only keeps its own branch. (Namespace import because
// Node's `vue` has no createVaporSSRApp export, and a named import of it would
// throw under the dev server's unbundled ssrLoadModule.)
import * as Vue from 'vue'
import App from '@/App.vue'

// A fresh app per render (the docs' guard against cross-request state pollution).
export function createApp() {
  const app = import.meta.env.SSR ? Vue.createSSRApp(App) : Vue.createVaporSSRApp(App)
  return { app }
}
