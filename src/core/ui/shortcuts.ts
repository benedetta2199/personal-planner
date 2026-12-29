/**
 * Scorciatoie da tastiera. Ogni vista registra le sue con `useShortcuts([...])` (valgono finché è montata);
 * a parità di tasti vince la vista più interna, come per l'azione «+» (primaryAction.ts).
 *
 *   useShortcuts([{ keys: ['ArrowLeft', 'k'], label: 'Giorno precedente', run: prev }])
 *
 * Mentre si scrive in un campo, con una finestra aperta o con un menu aperto le scorciatoie tacciono
 * (salvo `inInputs` / `inDialogs`). L'elenco di quelle attive si apre con «?» (AppShortcutsDialog).
 */
import { computed, getCurrentInstance, onBeforeUnmount, ref, shallowReactive, toValue, type MaybeRefOrGetter } from 'vue'
import { eventCombo, matchCombo } from './shortcutKeys'
import { openMenu } from './contextMenu'

export interface Shortcut {
  /** Combinazioni equivalenti: `n`, `?`, `mod+s`, `ArrowLeft`, `g c` (sequenza). */
  keys: string[]
  label: string
  run: (e: KeyboardEvent) => void
  /** Titolo del gruppo nell'elenco (predefinito: «Questa pagina»). */
  group?: string
  /** Anche mentre si scrive in un campo di testo (es. Ctrl+S). */
  inInputs?: boolean
  /** Anche con una finestra aperta. */
  inDialogs?: boolean
  /** Attiva solo se restituisce vero (es. c'è una casella di ricerca). */
  when?: () => boolean
  /** Non elencata (alias o casi particolari). */
  hidden?: boolean
}

type Source = { list: MaybeRefOrGetter<Shortcut[]> }
const sources = shallowReactive<Source[]>([])

/** Scorciatoie attive, dalla vista più interna: la prima che corrisponde vince. */
export const activeShortcuts = computed<Shortcut[]>(() => [...sources].reverse().flatMap((s) => toValue(s.list)))

/** Registra scorciatoie fuori da un componente; restituisce la funzione che le toglie. */
export function registerShortcuts(list: MaybeRefOrGetter<Shortcut[]>): () => void {
  install()
  const s: Source = { list }
  sources.push(s)
  return () => {
    const i = sources.indexOf(s)
    if (i >= 0) sources.splice(i, 1)
  }
}

/** Scorciatoie della vista corrente, tolte quando la vista si smonta. */
export function useShortcuts(list: MaybeRefOrGetter<Shortcut[]>) {
  if (!getCurrentInstance()) return
  onBeforeUnmount(registerShortcuts(list))
}

/** Frecce ← → (anche K e J) per il periodo precedente e successivo, T per tornare a quello attuale. */
export function usePeriodShortcuts(nav: MaybeRefOrGetter<{ unit: string; prev: () => void; next: () => void; current?: () => void } | null>) {
  useShortcuts(() => {
    const n = toValue(nav)
    if (!n) return []
    // «Settimana successiva», «Mese successivo».
    const next = /a$/i.test(n.unit) ? 'successiva' : 'successivo'
    return [
      { keys: ['ArrowLeft', 'k'], label: `${n.unit} precedente`, run: n.prev },
      { keys: ['ArrowRight', 'j'], label: `${n.unit} ${next}`, run: n.next },
      ...(n.current ? [{ keys: ['t'], label: 'Torna a oggi', run: n.current }] : []),
    ]
  })
}

/** Elenco delle scorciatoie aperto. */
export const shortcutsHelpOpen = ref(false)

// ---- Ascolto dei tasti ---------------------------------------------------------------

const EDITABLE = 'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]), textarea, select, [contenteditable]:not([contenteditable=false])'
/** Elementi che usano già le frecce (griglie, schede, selettori): lì le frecce restano loro. */
const ARROW_WIDGETS = '[role=grid], [role=tablist], [role=radiogroup], [role=listbox], [role=menu], [role=slider], [role=tree], [role=spinbutton]'

/** Primo tasto di una sequenza (es. «g»), in attesa del secondo. */
let pending: string | null = null
let pendingTimer = 0
const SEQUENCE_MS = 1500

function onKeydown(e: KeyboardEvent) {
  if (e.defaultPrevented || e.isComposing || openMenu.value) return
  if (['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock'].includes(e.key)) return
  const target = e.target instanceof Element ? e.target : null
  const editable = !!target?.closest(EDITABLE)
  const inDialog = !!document.querySelector('dialog[open]')
  const combo = eventCombo(e)
  if (combo.startsWith('Arrow') && target?.closest(ARROW_WIDGETS)) return

  const usable = activeShortcuts.value.filter((s) => (!editable || s.inInputs) && (!inDialog || s.inDialogs) && (!s.when || s.when()))
  const pressed = pending ? [pending, combo] : [combo]
  window.clearTimeout(pendingTimer)
  pending = null
  let m = matchCombo(usable, pressed)
  // Secondo tasto che non completa la sequenza: vale da solo.
  if (m.kind === 'none' && pressed.length > 1) m = matchCombo(usable, [combo])
  if (m.kind === 'prefix') {
    e.preventDefault()
    pending = combo
    pendingTimer = window.setTimeout(() => (pending = null), SEQUENCE_MS)
  } else if (m.kind === 'run') {
    e.preventDefault()
    m.item.run(e)
  }
}

let installed = false
function install() {
  if (installed || typeof document === 'undefined') return
  installed = true
  document.addEventListener('keydown', onKeydown)
}
