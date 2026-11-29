import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './app/App.vue'
import { router } from './app/router'
import './core/styles/base.css'
import { installCollapsiblePanels } from './core/ui/collapsiblePanels'

const app = createApp(App)
app.use(createPinia())
app.use(router)
app.config.errorHandler = (err, _instance, info) => {
  console.error(`[app] ${info}`, err)
}
app.mount('#app')
installCollapsiblePanels()
