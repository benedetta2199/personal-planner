/**
 * Voci dei menu contestuali (tasto destro, pressione prolungata) e del menu «Aggiungi» aperto da tastiera.
 * Solo dati e funzioni pure: il menu lo disegna <UiContextMenuHost>, l'apertura è in contextMenu.ts.
 */
import type { IconName } from './icons'

export interface MenuAction {
  label: string
  icon?: IconName
  run: () => void
  /** Azione distruttiva (in rosso). */
  danger?: boolean
  disabled?: boolean
  /** Tasto che sceglie la voce a menu aperto, mostrato a destra (es. «t» per «Nuovo task»). */
  key?: string
}
export interface MenuSeparator {
  separator: true
}
export interface MenuHeading {
  heading: string
}
export type MenuEntry = MenuAction | MenuSeparator | MenuHeading
/** Le voci facoltative si scrivono `cond && { … }`: `false`, `null` e `undefined` si saltano. */
export type MenuEntries = (MenuEntry | false | null | undefined | '' | 0)[]

export const SEPARATOR: MenuSeparator = { separator: true }

export const isAction = (e: MenuEntry): e is MenuAction => 'run' in e
const isSeparator = (e: MenuEntry): e is MenuSeparator => 'separator' in e

/** Toglie le voci vuote e i separatori in eccesso (doppi, in testa o in coda). */
export function cleanEntries(list: MenuEntries): MenuEntry[] {
  const out: MenuEntry[] = []
  for (const e of list) {
    if (!e) continue
    if (isSeparator(e) && (!out.length || isSeparator(out[out.length - 1]))) continue
    out.push(e)
  }
  while (out.length && isSeparator(out[out.length - 1])) out.pop()
  return out
}

/** Il menu ha almeno un'azione: altrimenti non si apre (e resta quello del browser). */
export const hasActions = (list: MenuEntry[]) => list.some(isAction)

/** Voce che risponde al tasto premuto (senza distinguere maiuscole), tra quelle attive. */
export function actionForKey(list: MenuEntry[], key: string): MenuAction | null {
  const k = key.toLowerCase()
  return list.find((e): e is MenuAction => isAction(e) && !e.disabled && !!e.key && e.key.toLowerCase() === k) ?? null
}

/**
 * Indice della voce attiva successiva (passo +1/-1), saltando separatori, titoli e voci disattivate;
 * si ricomincia dall'altro capo. -1 se non ce n'è nessuna.
 */
export function nextActionIndex(list: MenuEntry[], from: number, step: 1 | -1): number {
  const n = list.length
  // Nessuna voce attiva: giù parte dalla prima, su dall'ultima.
  const base = from < 0 ? (step === 1 ? -1 : n) : from
  for (let i = 1; i <= n; i++) {
    const at = (((base + step * i) % n) + n) % n
    const e = list[at]
    if (isAction(e) && !e.disabled) return at
  }
  return -1
}
