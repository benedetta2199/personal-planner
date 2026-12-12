/**
 * Movimento degli elementi durante e dopo un gesto: seguono il dito (stile in linea), poi tornano
 * al loro posto o escono e rientrano con la Web Animations API. A fine animazione non resta nessuno
 * stile: niente trasformazioni permanenti che cambierebbero il riferimento degli elementi `fixed`.
 */
import type { SwipeDir } from './swipeTracker'

export const prefersReducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** Curva delle uscite morbide dell'app (--ease-out) e una con un leggero rimbalzo per i ritorni. */
const EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)'
const EASE_BACK = 'cubic-bezier(0.34, 1.25, 0.64, 1)'
const EASE_IN = 'cubic-bezier(0.4, 0, 1, 1)'

/** Verso dello spostamento sullo schermo: lo swipe a sinistra sposta il contenuto a sinistra. */
const sign = (dir: SwipeDir) => (dir === 'left' ? -1 : 1)

/** Le animazioni dei gesti hanno questo id: si fermano solo quelle, non le animazioni CSS dell'elemento. */
const ID = 'gesture'

function stop(el: Element) {
  for (const a of el.getAnimations?.() ?? []) if (a.id === ID) a.cancel()
}

/** Sposta l'elemento sotto il dito (senza animazione). */
export function follow(el: HTMLElement, x: number, opacity = 1) {
  stop(el)
  el.style.transform = x ? `translate3d(${x}px, 0, 0)` : ''
  el.style.opacity = opacity < 1 ? String(opacity) : ''
}

/** Toglie ogni stile lasciato dal gesto. */
export function clear(el: HTMLElement) {
  stop(el)
  el.style.transform = ''
  el.style.opacity = ''
}

function current(el: HTMLElement): Keyframe {
  return { transform: el.style.transform || 'none', opacity: el.style.opacity || '1' }
}

/** Torna a riposo dalla posizione in cui l'ha lasciato il dito. */
export function release(el: HTMLElement): Promise<void> {
  const from = current(el)
  clear(el)
  if (prefersReducedMotion() || (from.transform === 'none' && from.opacity === '1')) return Promise.resolve()
  const a = el.animate([from, { transform: 'none', opacity: 1 }], { id: ID, duration: 320, easing: EASE_BACK })
  return a.finished.then(
    () => undefined,
    () => undefined,
  )
}

/** Esce nel verso dello swipe e resta nascosto finché `slideIn` o `clear` non lo rimettono a posto. */
export function slideOut(el: HTMLElement, dir: SwipeDir, distance = Math.min(140, innerWidth * 0.35)): Promise<void> {
  const from = current(el)
  clear(el)
  const to = { transform: `translate3d(${sign(dir) * distance}px, 0, 0)`, opacity: 0 }
  const a = el.animate([from, to], { id: ID, duration: prefersReducedMotion() ? 1 : 130, easing: EASE_IN, fill: 'forwards' })
  return a.finished.then(
    () => undefined,
    () => undefined,
  )
}

/** Entra dal lato opposto (lo swipe a sinistra porta il contenuto successivo da destra). */
export function slideIn(el: HTMLElement, dir: SwipeDir, distance = Math.min(90, innerWidth * 0.22)): Promise<void> {
  clear(el)
  if (prefersReducedMotion()) return Promise.resolve()
  const from = { transform: `translate3d(${-sign(dir) * distance}px, 0, 0)`, opacity: 0 }
  const a = el.animate([from, { transform: 'none', opacity: 1 }], { id: ID, duration: 300, easing: EASE_OUT })
  return a.finished.then(
    () => undefined,
    () => undefined,
  )
}

/** Piccola vibrazione quando un gesto arriva al punto in cui, lasciando, si conferma (dove supportata). */
export function haptic() {
  try {
    navigator.vibrate?.(8)
  } catch {
    /* non supportata */
  }
}
