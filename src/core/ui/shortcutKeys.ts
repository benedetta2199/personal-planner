/**
 * Scrittura e confronto delle combinazioni di tasti (funzioni pure, testate).
 *
 * Una combinazione è una stringa: `n`, `?`, `shift+t`, `mod+s` (Ctrl, o ⌘ sul Mac), `ArrowLeft`.
 * Una sequenza sono più combinazioni separate da spazio, da premere una dopo l'altra: `g c`.
 */

/** Tasto come lo vede un KeyboardEvent (solo i campi che servono, per i test). */
export interface KeyLike {
  key: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  shiftKey: boolean
}

/**
 * Combinazione di un evento. Le lettere sono minuscole con `shift+` se serve; per i simboli (?, /) lo Maiusc fa
 * parte del carattere e non si conta, così `?` funziona su ogni tastiera (sull'italiana è Maiusc + ').
 */
export function eventCombo(e: KeyLike): string {
  const parts: string[] = []
  if (e.ctrlKey || e.metaKey) parts.push('mod')
  if (e.altKey) parts.push('alt')
  let key = e.key
  if (key.length === 1) key = key.toLowerCase()
  if (e.shiftKey && (key.length > 1 || /^[a-z0-9]$/.test(key))) parts.push('shift')
  parts.push(key === ' ' ? 'space' : key)
  return parts.join('+')
}

/** Passi di una sequenza (`g c` → [`g`, `c`]). */
export const comboSteps = (keys: string) => keys.trim().split(/\s+/)

export type Match<T> = { kind: 'run'; item: T } | { kind: 'prefix' } | { kind: 'none' }

/**
 * Cosa fare con i tasti premuti finora (`pressed`, es. [`g`] e poi [`g`, `c`]): eseguire una scorciatoia,
 * aspettare il tasto successivo di una sequenza, o niente. A parità vince la prima della lista.
 */
export function matchCombo<T extends { keys: string[] }>(items: T[], pressed: string[]): Match<T> {
  let prefix = false
  for (const item of items) {
    for (const k of item.keys) {
      const steps = comboSteps(k)
      if (steps.length < pressed.length) continue
      if (!pressed.every((p, i) => steps[i] === p)) continue
      if (steps.length === pressed.length) return { kind: 'run', item }
      prefix = true
    }
  }
  return prefix ? { kind: 'prefix' } : { kind: 'none' }
}

const KEY_NAMES: Record<string, string> = {
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  Enter: 'Invio',
  Escape: 'Esc',
  space: 'Spazio',
}

/** Tasti da mostrare per una combinazione o sequenza: `mod+s` → [['Ctrl', 'S']]; `g c` → [['G'], ['C']]. */
export function displayKeys(keys: string, mac: boolean): string[][] {
  return comboSteps(keys).map((step) =>
    step.split('+').map((p) => {
      if (p === 'mod') return mac ? '⌘' : 'Ctrl'
      if (p === 'shift') return mac ? '⇧' : 'Maiusc'
      if (p === 'alt') return mac ? '⌥' : 'Alt'
      return KEY_NAMES[p] ?? (p.length === 1 ? p.toUpperCase() : p)
    }),
  )
}
