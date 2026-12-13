import type { IconName } from '@/core/ui/icons'

export interface AgendaPage {
  name: string
  label: string
  icon: IconName
}
export interface AgendaTab extends AgendaPage {
  /** Pagine raccolte nella scheda (la prima è quella che si apre), mostrate come sotto-schede se più di una. */
  pages: AgendaPage[]
}

/**
 * Le quattro schede dell'agenda, ognuna con una domanda sola:
 * - «Oggi»: cosa faccio oggi (impegni, abitudini, check-in, diario);
 * - «Pianifica»: cosa arriva (Calendario; Lista per periodo, con task ed eventi insieme; Gestisci, l'elenco completo
 *   con modelli, pause ed esportazione, all'indirizzo /agenda/scadenze);
 * - «Benessere»: come sto andando (Andamento, Diario);
 * - «Crescita»: dove sto andando (Obiettivi, Abitudini, Traguardi).
 */
export const agendaTabs: AgendaTab[] = [
  { name: 'agenda-today', label: 'Oggi', icon: 'sun', pages: [{ name: 'agenda-today', label: 'Oggi', icon: 'sun' }] },
  {
    name: 'agenda-calendar',
    label: 'Pianifica',
    icon: 'calendar',
    pages: [
      { name: 'agenda-calendar', label: 'Calendario', icon: 'calendar' },
      { name: 'agenda-tasks', label: 'Lista', icon: 'list' },
      { name: 'agenda-commitments', label: 'Gestisci', icon: 'sliders' },
    ],
  },
  {
    name: 'agenda-wellbeing',
    label: 'Benessere',
    icon: 'trend',
    pages: [
      { name: 'agenda-wellbeing', label: 'Andamento', icon: 'trend' },
      { name: 'agenda-journal', label: 'Diario', icon: 'book' },
    ],
  },
  {
    name: 'goals',
    label: 'Crescita',
    icon: 'target',
    pages: [
      { name: 'goals', label: 'Obiettivi', icon: 'target' },
      { name: 'habits', label: 'Abitudini', icon: 'repeat' },
      { name: 'agenda-rewards', label: 'Traguardi', icon: 'flame' },
    ],
  },
]

/** Scheda a cui appartiene una pagina. */
export const tabOfPage = (name: string) => agendaTabs.find((t) => t.pages.some((p) => p.name === name)) ?? null

/** Sottomenu della barra laterale: tutte le pagine, raggruppate per scheda. */
export const agendaSections: (AgendaPage & { group: string })[] = agendaTabs.flatMap((t) => t.pages.map((p) => ({ ...p, group: t.label })))
