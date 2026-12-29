/**
 * Menu contestuale dell'app: tasto destro del mouse, pressione prolungata con il dito, tasto «Menu» o Maiusc+F10.
 *
 *   <li v-context-menu="() => [{ label: 'Modifica', icon: 'edit', run: edit }, SEPARATOR, { label: 'Elimina', danger: true, run: del }]">
 *
 * La funzione si chiama solo all'apertura, quindi le voci sono sempre aggiornate. Con elementi annidati vince il più interno
 * che ha qualcosa da proporre. Nei campi di testo, o con Maiusc + tasto destro, resta il menu del browser.
 * Il menu è uno solo per tutta l'app, disegnato da <UiContextMenuHost> in App.vue.
 */
import { shallowRef, type Directive } from 'vue'
import { cleanEntries, hasActions, type MenuEntries, type MenuEntry } from './menuEntries'

export * from './menuEntries'

export interface OpenMenu {
  id: number
  entries: MenuEntry[]
  x: number
  y: number
  /** `center`: centrato in orizzontale sul punto (menu aperti da tastiera senza un elemento di partenza). */
  align: 'start' | 'center'
  /** Aperto da tastiera: la prima voce è già evidenziata. */
  keyboard: boolean
  /** Elemento a cui ridare il focus chiudendo da tastiera. */
  returnFocus: HTMLElement | null
  /** Finestra modale da cui è stato aperto: il menu va dentro, perché il resto della pagina è inerte. */
  container: HTMLElement | null
}

export const openMenu = shallowRef<OpenMenu | null>(null)
let seq = 0
/** Ultima apertura: la pressione prolungata e il `contextmenu` di Android arrivano entrambi, si tiene il primo. */
let lastOpenAt = 0

function topDialog(from: Element | null): HTMLElement | null {
  const own = from?.closest<HTMLElement>('dialog[open]')
  if (own) return own
  const all = document.querySelectorAll<HTMLElement>('dialog[open]')
  return all.length ? all[all.length - 1] : null
}

export function openContextMenu(
  entries: MenuEntries,
  at: { x: number; y: number },
  opts: { keyboard?: boolean; trigger?: HTMLElement | null; align?: 'start' | 'center' } = {},
): boolean {
  const list = cleanEntries(entries)
  if (!hasActions(list)) return false
  const trigger = opts.trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null)
  openMenu.value = {
    id: ++seq,
    entries: list,
    x: at.x,
    y: at.y,
    align: opts.align ?? 'start',
    keyboard: !!opts.keyboard,
    returnFocus: trigger,
    container: topDialog(trigger),
  }
  lastOpenAt = performance.now()
  return true
}

export function closeContextMenu(restoreFocus = false) {
  const m = openMenu.value
  if (!m) return
  openMenu.value = null
  if (restoreFocus && m.returnFocus?.isConnected) m.returnFocus.focus({ preventScroll: true })
}

// ---- Collegamento agli elementi -------------------------------------------------------

type Getter = () => MenuEntries
const getters = new WeakMap<Element, Getter>()

const EDITABLE = 'input:not([type=checkbox]):not([type=radio]):not([type=button]), textarea, select, [contenteditable]:not([contenteditable=false])'
const isEditable = (t: EventTarget | null) => t instanceof Element && !!t.closest(EDITABLE)

/** Dal più interno verso l'esterno, il primo elemento con un menu che ha qualcosa da proporre. */
function openFrom(target: Element, at: { x: number; y: number }, keyboard: boolean): boolean {
  for (let el = target.closest('[data-ctx]'); el; el = el.parentElement?.closest('[data-ctx]') ?? null) {
    const get = getters.get(el)
    if (get && openContextMenu(get(), at, { keyboard, trigger: el as HTMLElement })) return true
  }
  return false
}

function onContextMenu(e: MouseEvent) {
  const target = e.target as Element | null
  if (!target?.closest?.('[data-ctx]') || isEditable(target) || e.shiftKey) return
  // Già aperto dalla pressione prolungata (Android manda anche il suo `contextmenu`).
  if (performance.now() - lastOpenAt < 700 && openMenu.value) {
    e.preventDefault()
    return
  }
  // Da tastiera (tasto Menu, Maiusc+F10) l'evento arriva all'elemento con il focus, con il punto a 0,0 o fuori
  // dall'elemento: il menu si apre sotto l'elemento.
  const r = target.getBoundingClientRect()
  const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom
  const keyboard = (e.clientX === 0 && e.clientY === 0) || !inside
  const at = keyboard ? { x: r.left + 8, y: r.bottom + 4 } : { x: e.clientX, y: e.clientY }
  if (openFrom(target, at, keyboard)) {
    e.preventDefault()
    // Android può mandare il suo `contextmenu` prima che scatti la pressione prolungata: questa non serve più.
    cancelPress()
  }
}

// ---- Pressione prolungata (dito o penna) ------------------------------------------------

const LONG_PRESS_MS = 480
const MOVE_TOLERANCE = 10
let press: { id: number; x: number; y: number; target: Element; timer: number } | null = null

function cancelPress() {
  if (press) window.clearTimeout(press.timer)
  press = null
}

/**
 * Il dito che si alza dopo la pressione prolungata può generare un clic: non deve aprire ciò che c'è sotto
 * (né la voce del menu comparsa sotto il dito). Si scarta solo quel clic: poco dopo che il dito si è alzato
 * i tocchi tornano normali, così si può scegliere subito una voce.
 */
function swallowClickOf(pointerId: number) {
  const stop = (e: Event) => {
    e.preventDefault()
    e.stopPropagation()
  }
  const off = () => window.removeEventListener('click', stop, { capture: true })
  const lifted = (e: PointerEvent) => {
    if (e.pointerId !== pointerId) return
    document.removeEventListener('pointerup', lifted, { capture: true })
    document.removeEventListener('pointercancel', lifted, { capture: true })
    window.setTimeout(off, 250)
  }
  window.addEventListener('click', stop, { capture: true, once: true })
  document.addEventListener('pointerup', lifted, { capture: true })
  document.addEventListener('pointercancel', lifted, { capture: true })
  // Rete di sicurezza: se il dito è già stato alzato senza eventi, dopo un po' si smette comunque.
  window.setTimeout(off, 5000)
}

function onPointerDown(e: PointerEvent) {
  cancelPress()
  if (e.pointerType === 'mouse' || !e.isPrimary) return
  const target = e.target as Element | null
  if (!target?.closest?.('[data-ctx]') || isEditable(target)) return
  const p = { id: e.pointerId, x: e.clientX, y: e.clientY, target, timer: 0 }
  p.timer = window.setTimeout(() => {
    if (press !== p) return
    press = null
    if (openFrom(p.target, { x: p.x, y: p.y }, false)) {
      swallowClickOf(p.id)
      navigator.vibrate?.(10)
    }
  }, LONG_PRESS_MS)
  press = p
}

function onPointerMove(e: PointerEvent) {
  if (press && e.pointerId === press.id && Math.hypot(e.clientX - press.x, e.clientY - press.y) > MOVE_TOLERANCE) cancelPress()
}

let installed = false
function install() {
  if (installed || typeof document === 'undefined') return
  installed = true
  document.addEventListener('contextmenu', onContextMenu)
  document.addEventListener('pointerdown', onPointerDown, { passive: true })
  document.addEventListener('pointermove', onPointerMove, { passive: true })
  for (const type of ['pointerup', 'pointercancel'] as const) document.addEventListener(type, cancelPress, { passive: true })
  window.addEventListener('scroll', cancelPress, { capture: true, passive: true })
}

/** `v-context-menu="() => voci"`: importato come `vContextMenu` nei componenti che lo usano. */
export const vContextMenu: Directive<HTMLElement, Getter | null | undefined> = {
  mounted(el, { value }) {
    install()
    // Attributo e non classe: i `:class` dei componenti riscrivono le classi a ogni aggiornamento.
    el.setAttribute('data-ctx', '')
    if (value) getters.set(el, value)
  },
  updated(el, { value }) {
    if (value) getters.set(el, value)
    else getters.delete(el)
  },
  unmounted(el) {
    getters.delete(el)
  },
}
