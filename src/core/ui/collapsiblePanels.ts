import { readJson, writeJson } from '../utils/storage'

/**
 * Rende collassabili tutti i pannelli `.panel` che hanno un `.panel__head > .panel__title`:
 * un click (o Invio/Spazio) sul titolo nasconde il contenuto lasciando visibile solo l'intestazione,
 * un nuovo click lo riapre. Lo stato è ricordato per pagina + titolo.
 *
 * Usa un attributo `data-collapsed` (che Vue non gestisce) invece di una classe, così i re-render
 * dei `:class` dei componenti non lo sovrascrivono.
 */
const KEY = 'gp.panels.collapsed'
const TITLE_SEL = '.panel > .panel__head .panel__title'
const INTERACTIVE = 'button, a, input, select, textarea, label, [role="button"]:not(.panel__title)'

let collapsed = new Set<string>(readJson<string[]>(KEY) ?? [])

function persist() {
  writeJson(KEY, [...collapsed])
}

function panelKey(title: HTMLElement): string {
  // Primo testo "proprio" del titolo (esclude contatori/badge annidati), con fallback all'id.
  let label = ''
  for (const n of title.childNodes) {
    if (n.nodeType === Node.TEXT_NODE && n.textContent?.trim()) { label = n.textContent.trim(); break }
  }
  if (!label) label = title.id || title.textContent?.trim() || ''
  return `${location.pathname}::${label}`
}

function setState(panel: HTMLElement, title: HTMLElement, isCollapsed: boolean) {
  if (isCollapsed) panel.setAttribute('data-collapsed', '')
  else panel.removeAttribute('data-collapsed')
  title.setAttribute('aria-expanded', String(!isCollapsed))
}

function enhance(title: HTMLElement) {
  const panel = title.closest<HTMLElement>('.panel')
  if (!panel) return
  if (!title.hasAttribute('data-collapsible')) {
    title.setAttribute('data-collapsible', '')
    title.setAttribute('role', 'button')
    title.tabIndex = 0
    title.title = 'Clicca per comprimere/espandere'
  }
  setState(panel, title, collapsed.has(panelKey(title)))
}

function scan(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>(TITLE_SEL).forEach(enhance)
}

function toggle(title: HTMLElement) {
  const panel = title.closest<HTMLElement>('.panel')
  if (!panel) return
  const key = panelKey(title)
  const next = !panel.hasAttribute('data-collapsed')
  if (next) collapsed.add(key)
  else collapsed.delete(key)
  setState(panel, title, next)
  persist()
}

function titleFromEvent(e: Event): HTMLElement | null {
  const target = e.target as HTMLElement | null
  if (!target?.closest) return null
  const title = target.closest<HTMLElement>('.panel__title[data-collapsible]')
  if (!title) return null
  // Bottoni/link dentro il titolo mantengono il loro comportamento.
  const inner = target.closest(INTERACTIVE)
  if (inner && inner !== title && title.contains(inner)) return null
  return title
}

export function installCollapsiblePanels() {
  collapsed = new Set<string>(readJson<string[]>(KEY) ?? [])

  document.addEventListener('click', (e) => {
    const title = titleFromEvent(e)
    if (title) toggle(title)
  })
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    const title = titleFromEvent(e)
    if (!title || e.target !== title) return
    e.preventDefault()
    toggle(title)
  })

  // I pannelli compaiono/cambiano con la navigazione e il caricamento dati: li aggancio appena entrano nel DOM.
  let queued = false
  new MutationObserver(() => {
    if (queued) return
    queued = true
    requestAnimationFrame(() => { queued = false; scan() })
  }).observe(document.body, { childList: true, subtree: true })
  scan()
}
