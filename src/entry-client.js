import '@/assets/base.css'
import '@/assets/main.css'
import '@/assets/glass.css'

import { createApp } from '@/app.js'

// #app already holds the prerendered HTML, so this hydrates instead of re-rendering.
createApp().app.mount('#app')
