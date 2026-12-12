/**
 * Ordine delle pagine per lo swipe su mobile: a sinistra la successiva, a destra la precedente.
 * La fila principale segue la barra in basso — Home, poi le pagine di ogni modulo nell'ordine dei
 * suoi menu — così lo swipe porta sempre dove porterebbe il menu accanto. Le file secondarie dei
 * moduli (es. Gestione delle finanze) si sfogliano a parte; le pagine fuori dalle file non si sfogliano.
 */
import type { AppModule, SwipePage } from '../modules'

export interface StripPage extends SwipePage {
  /** Modulo della pagina (null per la Home). */
  module: { id: string; label: string } | null
}

export interface SwipeTarget {
  name: string
  label: string
  /** Riga piccola sopra l'etichetta: il modulo se si cambia modulo, altrimenti la scheda che raccoglie la pagina. */
  caption: string
}

export const HOME_PAGE: SwipePage = { name: 'home', label: 'Home' }

export function buildStrips(mods: AppModule[], home: SwipePage = HOME_PAGE): StripPage[][] {
  const main: StripPage[] = [{ ...home, module: null }]
  const rest: StripPage[][] = []
  for (const m of mods) {
    if (m.status !== 'active' || !m.swipe?.length) continue
    const module = { id: m.id, label: m.label }
    const [first, ...others] = m.swipe.map((strip) => strip.map((p): StripPage => ({ ...p, module })))
    main.push(...first)
    rest.push(...others.filter((s) => s.length > 1))
  }
  return [main, ...rest]
}

function target(from: StripPage, to: StripPage | undefined): SwipeTarget | null {
  if (!to) return null
  const crosses = (from.module?.id ?? null) !== (to.module?.id ?? null)
  const caption = crosses && to.module ? [to.module.label, to.group].filter(Boolean).join(' · ') : (to.group ?? '')
  return { name: to.name, label: to.label, caption }
}

/** Pagine accanto a quella indicata (null ai capi della fila o se la pagina non è in nessuna fila). */
export function neighborsIn(strips: StripPage[][], name: string): { prev: SwipeTarget | null; next: SwipeTarget | null } {
  for (const strip of strips) {
    const i = strip.findIndex((p) => p.name === name)
    if (i >= 0) return { prev: target(strip[i], strip[i - 1]), next: target(strip[i], strip[i + 1]) }
  }
  return { prev: null, next: null }
}
