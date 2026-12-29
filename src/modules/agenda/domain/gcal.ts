/**
 * Collegamento con Google Calendar, la parte comune a browser e server:
 *  - impegni → eventi del calendario «Growth Planner» (sempre e solo in quella direzione);
 *  - eventi degli altri calendari Google → voci in sola lettura nell'agenda.
 *
 * Gli eventi del planner portano nelle proprietà private la chiave dell'impegno e un'impronta del
 * contenuto: il server confronta le impronte e tocca solo gli eventi cambiati, senza bisogno di
 * ricordarsi da nessuna parte quale evento Google corrisponde a quale impegno.
 */
import { addDaysTo, type IsoDay } from '../../../core/utils/dates.js'
import { categoryOf } from './catalog.js'
import { rrule } from './ics.js'
import { extraDays, isEvent, nextDue, type Commitment, type Completion } from './recurrence.js'

/** Nome del calendario creato sul tuo account Google per gli impegni del planner. */
export const PLANNER_CALENDAR = 'Growth Planner'

/** Evento da tenere nel calendario del planner. */
export interface PlannerEvent {
  /** Chiave stabile: l'id dell'impegno. */
  key: string
  summary: string
  description: string
  /** Primo giorno. */
  start: IsoDay
  /** Giorno dopo l'ultimo (esclusivo, come vuole Google per gli eventi di un giorno intero). */
  end: IsoDay
  /** Regola di ripetizione (senza il prefisso «RRULE:»), null se non si ripete. */
  rrule: string | null
  /** Promemoria in minuti prima dell'inizio (0 = nessuno). */
  remindMinutes: number
}

/** Google accetta promemoria fino a 4 settimane prima. */
const MAX_REMIND_MINUTES = 28 * 24 * 60

/**
 * Eventi del planner, come nell'esportazione .ics: gli impegni a calendario fisso diventano eventi
 * ricorrenti, quelli «dal completamento» un evento solo alla prossima scadenza (si sposta quando li fai).
 */
export function plannerEvents(commitments: Commitment[], completions: Completion[], today: IsoDay): PlannerEvent[] {
  const out: PlannerEvent[] = []
  for (const c of commitments) {
    if (c.paused) continue
    const fixed = isEvent(c) || c.mode === 'fixed' || c.repeat.unit === 'none'
    const start = fixed ? c.start : nextDue(c, completions, today)
    if (!start) continue
    const cat = categoryOf(c.category)
    out.push({
      key: c.id,
      summary: cat.emoji ? `${cat.emoji} ${c.title}` : c.title,
      description: [c.notes?.trim(), [isEvent(c) ? 'Evento' : 'Task', cat.id ? cat.label : '', 'dal Growth Planner'].filter(Boolean).join(' · ')].filter(Boolean).join('\n\n'),
      start,
      end: addDaysTo(start, 1 + extraDays(c)),
      rrule: fixed ? rrule(c) : null,
      remindMinutes: Math.min(MAX_REMIND_MINUTES, Math.max(0, c.remindDays) * 24 * 60),
    })
  }
  return out.sort((a, b) => a.key.localeCompare(b.key))
}

/** Impronta del contenuto di un evento (FNV-1a a 32 bit): cambia se cambia qualcosa da mandare a Google. */
export function eventHash(e: PlannerEvent): string {
  const text = JSON.stringify([e.key, e.summary, e.description, e.start, e.end, e.rrule, e.remindMinutes])
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36)
}

/** Impronta dell'intero elenco: il browser la ricorda per non rimandare ciò che Google ha già. */
export const eventsHash = (list: PlannerEvent[]) => list.map(eventHash).join('.')

/** Controllo dei dati ricevuti dal server (vengono dal browser). */
export function isPlannerEvent(v: unknown): v is PlannerEvent {
  if (!v || typeof v !== 'object') return false
  const e = v as Record<string, unknown>
  const day = (x: unknown) => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x)
  return (
    typeof e.key === 'string' && e.key.length > 0 && e.key.length <= 200 &&
    typeof e.summary === 'string' && e.summary.length <= 1000 &&
    typeof e.description === 'string' && e.description.length <= 8000 &&
    day(e.start) && day(e.end) && (e.end as string) > (e.start as string) &&
    (e.rrule === null || (typeof e.rrule === 'string' && /^FREQ=[A-Z]+[A-Z0-9=;,\-]*$/.test(e.rrule))) &&
    typeof e.remindMinutes === 'number' && Number.isInteger(e.remindMinutes) && e.remindMinutes >= 0 && e.remindMinutes <= MAX_REMIND_MINUTES
  )
}

// ---- Eventi letti da Google ---------------------------------------------------------

/** Evento di un altro calendario Google, in sola lettura. */
export interface GoogleEvent {
  /** Id dell'evento (per le ripetizioni, della singola occorrenza). */
  id: string
  calendar: string
  /** Colore del calendario (#rrggbb). */
  color: string
  title: string
  /** Primo e ultimo giorno (compreso). */
  start: IsoDay
  end: IsoDay
  /** Ore di inizio e fine (HH:MM), null per gli eventi di un giorno intero. */
  time: string | null
  endTime: string | null
  location: string | null
  /** Indirizzo dell'evento su Google Calendar. */
  link: string | null
}

/** Inizio o fine di un evento come la restituisce la Calendar API. */
export interface GoogleTime {
  date?: string
  dateTime?: string
}

/**
 * Giorni e ore di un evento Google. Le date-ora arrivano già nel fuso richiesto (parametro timeZone),
 * quindi giorno e ora si leggono dal testo. La fine di un evento di un giorno intero è esclusiva;
 * quella di un evento a orario che finisce a mezzanotte appartiene al giorno prima.
 */
export function googleSpan(start: GoogleTime, end: GoogleTime): Pick<GoogleEvent, 'start' | 'end' | 'time' | 'endTime'> | null {
  if (start.date) {
    const last = end.date ? addDaysTo(end.date, -1) : start.date
    return { start: start.date, end: last < start.date ? start.date : last, time: null, endTime: null }
  }
  if (!start.dateTime) return null
  const s = start.dateTime
  const e = end.dateTime ?? s
  let last = e.slice(0, 10)
  const endTime = e.slice(11, 16)
  if (endTime === '00:00' && last > s.slice(0, 10)) last = addDaysTo(last, -1)
  return { start: s.slice(0, 10), end: last, time: s.slice(11, 16), endTime }
}

/** Eventi Google che toccano un giorno, prima quelli di un giorno intero e poi per ora. */
export function googleEventsOn(list: GoogleEvent[], day: IsoDay): GoogleEvent[] {
  return list
    .filter((e) => e.start <= day && e.end >= day)
    .sort((a, b) => Number(a.time !== null) - Number(b.time !== null) || (a.time ?? '').localeCompare(b.time ?? '') || a.title.localeCompare(b.title, 'it'))
}
