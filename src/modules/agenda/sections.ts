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
 * Le quattro schede dell'agenda. «Traguardi» non è una scheda: si apre dal badge del livello nella barra del gioco
 * in «Oggi» (e dal menu laterale e dalla Home).
 * «Tutti» (indirizzo /agenda/scadenze) è l'elenco completo di task ed eventi, con i modelli e l'esportazione.
 */
export const agendaTabs: AgendaTab[] = [
  { name: 'agenda-today', label: 'Oggi', icon: 'sun', pages: [{ name: 'agenda-today', label: 'Oggi', icon: 'sun' }] },
  {
    name: 'agenda-tasks',
    label: 'Impegni',
    icon: 'checkCircle',
    pages: [
      { name: 'agenda-tasks', label: 'Task', icon: 'checkCircle' },
      { name: 'agenda-calendar', label: 'Calendario', icon: 'calendar' },
      { name: 'agenda-events', label: 'Eventi', icon: 'flag' },
      { name: 'agenda-commitments', label: 'Tutti', icon: 'list' },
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
    ],
  },
]

/** Scheda a cui appartiene una pagina (null per Traguardi). */
export const tabOfPage = (name: string) => agendaTabs.find((t) => t.pages.some((p) => p.name === name)) ?? null

/** Sottomenu della barra laterale: tutte le pagine, raggruppate per scheda, più Traguardi. */
type SidebarSection = AgendaPage & { group: string }
export const agendaSections: SidebarSection[] = [
  ...agendaTabs.flatMap((t) => t.pages.map((p): SidebarSection => ({ ...p, group: t.label }))),
  { name: 'agenda-rewards', label: 'Traguardi', icon: 'flame', group: 'Oggi' } satisfies SidebarSection,
].sort((a, b) => agendaTabs.findIndex((t) => t.label === a.group) - agendaTabs.findIndex((t) => t.label === b.group))
