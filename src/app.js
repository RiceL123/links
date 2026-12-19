import * as Vue from 'vue'
import App from '@/App.vue'

export function createApp() {
  const app = import.meta.env.SSR ? Vue.createSSRApp(App) : Vue.createVaporSSRApp(App)
  return { app }
}
