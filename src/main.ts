import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './app/App.vue'
import { router } from './app/router'
// Font servito dall'app (niente richieste a Google Fonts): tutti i pesi in un solo file variabile.
import '@fontsource-variable/outfit'
import './core/styles/base.css'
import { installCollapsiblePanels } from './core/ui/collapsiblePanels'
import { applyStoredTheme } from './core/theme/theme'

// Palette scelta su questo dispositivo, prima di disegnare la prima schermata.
applyStoredTheme()

const app = createApp(App)
app.use(createPinia())
app.use(router)
app.config.errorHandler = (err, _instance, info) => {
  console.error(`[app] ${info}`, err)
}
app.mount('#app')
installCollapsiblePanels()

/** Schermata d'avvio (index.html): sfuma appena la prima pagina è pronta, anche se il caricamento fallisce. */
void router.isReady().catch(() => undefined).then(() => {
  const boot = document.getElementById('boot')
  if (!boot) return
  requestAnimationFrame(() => {
    boot.classList.add('is-done')
    setTimeout(() => boot.remove(), 350)
  })
})
