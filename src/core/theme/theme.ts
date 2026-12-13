/**
 * Palette scelta, ricordata su questo dispositivo. `applyStoredTheme()` va chiamata prima di montare
 * l'app (main.ts), così la prima schermata ha già i colori giusti; `setTheme()` la cambia al volo.
 */
import { ref } from 'vue'
import { readJson, writeJson } from '../utils/storage'
import { prefersReducedMotion } from '../gestures/motion'
import { DEFAULT_THEME, isThemeId, themeById, type ThemeId } from './themes'

const KEY = 'gp.theme'

function stored(): ThemeId {
  const v = readJson<unknown>(KEY)
  return isThemeId(v) ? v : DEFAULT_THEME
}

export const themeId = ref<ThemeId>(stored())

/** Finestra di scelta della palette (montata una volta in App.vue). */
export const themePickerOpen = ref(false)
export const openThemePicker = () => (themePickerOpen.value = true)

function apply(id: ThemeId) {
  const root = document.documentElement
  if (id === DEFAULT_THEME) delete root.dataset.theme
  else root.dataset.theme = id
  // Barra del browser e della PWA dello stesso colore della pagina.
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeById(id).preview.page)
}

export function applyStoredTheme() {
  apply(themeId.value)
}

let fadeTimer: ReturnType<typeof setTimeout> | undefined
export function setTheme(id: ThemeId) {
  if (id === themeId.value) return
  // Passaggio morbido tra le due palette (non con il movimento ridotto).
  const root = document.documentElement
  if (!prefersReducedMotion()) {
    root.classList.add('theme-fade')
    clearTimeout(fadeTimer)
    fadeTimer = setTimeout(() => root.classList.remove('theme-fade'), 450)
  }
  apply(id)
  themeId.value = id
  writeJson(KEY, id)
}
