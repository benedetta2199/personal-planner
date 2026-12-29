/**
 * Notifiche push: preferenze, quali promemoria sono dovuti in questo momento e il loro testo.
 *
 * Logica pura, usata sia dal browser (finestra «Notifiche») sia dal server (server/notifications.ts),
 * che ogni pochi minuti la esegue con l'ora attuale. Ogni promemoria ha una chiave (es. `water:2026-12-22:11:00`):
 * il server la registra una volta inviato, così non parte mai due volte. Gli import sono relativi:
 * questo file gira anche nelle funzioni del server, dove l'alias `@/` non esiste.
 */
import { addDaysTo, daysBetween, type IsoDay } from '../../../core/utils/dates.js'
import { isEvent, nextDue, occurrencesOf, type Commitment, type Completion } from '../../agenda/domain/recurrence.js'
import { dayLink, OPEN_COMMITMENTS } from './links.js'

/** Chiave della riga in `user_settings`. */
export const PREFS_KEY = 'notify.prefs'

export interface NotifyPrefs {
  version: 1
  /** Fuso orario del dispositivo da cui sono state salvate: gli orari valgono lì. */
  timeZone: string
  /** Bere: un promemoria ogni `everyMinutes` tra `from` e `to`, finché non si arriva a `target` bicchieri. */
  water: { on: boolean; from: string; to: string; everyMinutes: number; target: number }
  /** Riepilogo dei task e degli eventi di oggi (più quelli in ritardo), una volta al giorno. */
  tasks: { on: boolean; at: string }
  /**
   * Scadenze in arrivo, una volta al giorno: gli impegni con preavviso (il primo giorno del preavviso
   * e il giorno prima) e obiettivi e tappe con una data, ai giorni di anticipo scelti.
   */
  deadlines: { on: boolean; at: string; daysBefore: number[] }
}

export const WATER_INTERVALS = [60, 90, 120, 180] as const
export const DEADLINE_OFFSETS = [0, 1, 3, 7, 14, 30] as const
const MAX_GLASSES = 30

export const defaultPrefs = (timeZone = 'Europe/Rome'): NotifyPrefs => ({
  version: 1,
  timeZone,
  water: { on: true, from: '09:00', to: '21:00', everyMinutes: 120, target: 8 },
  tasks: { on: true, at: '08:00' },
  deadlines: { on: true, at: '09:00', daysBefore: [7, 1, 0] },
})

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/
/** Minuti dalla mezzanotte di un orario «hh:mm». */
export const minutesOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`

export function validTimeZone(tz: unknown): string | null {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return null
  try {
    new Intl.DateTimeFormat('it', { timeZone: tz })
    return tz
  } catch {
    return null
  }
}

/** Preferenze lette dal database (o da un modulo): tutto ciò che manca o non è valido torna al valore predefinito. */
export function normalizePrefs(raw: unknown): NotifyPrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {})
  const def = defaultPrefs(validTimeZone(r.timeZone) ?? 'Europe/Rome')
  const time = (v: unknown, d: string) => (typeof v === 'string' && HHMM.test(v) ? v : d)
  const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d)

  const w = obj(r.water)
  let from = time(w.from, def.water.from)
  let to = time(w.to, def.water.to)
  if (minutesOf(to) <= minutesOf(from)) [from, to] = [def.water.from, def.water.to]
  const every = WATER_INTERVALS.includes(w.everyMinutes as never) ? (w.everyMinutes as number) : def.water.everyMinutes
  const target = Number.isInteger(w.target) && (w.target as number) >= 1 && (w.target as number) <= MAX_GLASSES ? (w.target as number) : def.water.target

  const t = obj(r.tasks)
  const d = obj(r.deadlines)
  const offsets = Array.isArray(d.daysBefore)
    ? [...new Set(d.daysBefore.filter((x): x is number => DEADLINE_OFFSETS.includes(x as never)))].sort((a, b) => b - a)
    : def.deadlines.daysBefore

  return {
    version: 1,
    timeZone: def.timeZone,
    water: { on: bool(w.on, def.water.on), from, to, everyMinutes: every, target },
    tasks: { on: bool(t.on, def.tasks.on), at: time(t.at, def.tasks.at) },
    deadlines: { on: bool(d.on, def.deadlines.on), at: time(d.at, def.deadlines.at), daysBefore: offsets },
  }
}

export const anyOn = (p: NotifyPrefs) => p.water.on || p.tasks.on || p.deadlines.on

// ---- Che ore sono, dove vive l'utente -------------------------------------------------

export interface LocalNow {
  day: IsoDay
  /** Minuti dalla mezzanotte. */
  minutes: number
}

export function localNow(at: Date, timeZone: string): LocalNow {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00'
  return { day: `${get('year')}-${get('month')}-${get('day')}`, minutes: Number(get('hour')) * 60 + Number(get('minute')) }
}

// ---- Promemoria dovuti ---------------------------------------------------------------

/**
 * Per quanti minuti dopo l'orario un promemoria parte ancora: se il server salta un giro (o è giù),
 * il riepilogo del mattino arriva lo stesso, ma non a sera; un «bevi» vecchio di ore invece non serve.
 */
export const DIGEST_WINDOW = 180
export const WATER_WINDOW = 45

export type Slot = { kind: 'water'; key: string } | { kind: 'tasks'; key: string } | { kind: 'deadlines'; key: string }

/** Promemoria il cui orario è arrivato adesso e che non sono ancora stati inviati (`sent`: chiavi già registrate). */
export function dueSlots(p: NotifyPrefs, now: LocalNow, sent: ReadonlySet<string>): Slot[] {
  const out: Slot[] = []
  const inWindow = (at: number, window: number) => now.minutes >= at && now.minutes < at + window

  if (p.water.on) {
    // L'ultimo orario della serie già arrivato (09:00, 11:00, 13:00…).
    const from = minutesOf(p.water.from)
    const to = minutesOf(p.water.to)
    if (now.minutes >= from) {
      const at = from + Math.floor((Math.min(now.minutes, to) - from) / p.water.everyMinutes) * p.water.everyMinutes
      const key = `water:${now.day}:${hhmm(at)}`
      if (inWindow(at, WATER_WINDOW) && !sent.has(key)) out.push({ kind: 'water', key })
    }
  }
  if (p.tasks.on && inWindow(minutesOf(p.tasks.at), DIGEST_WINDOW)) {
    const key = `tasks:${now.day}`
    if (!sent.has(key)) out.push({ kind: 'tasks', key })
  }
  if (p.deadlines.on && inWindow(minutesOf(p.deadlines.at), DIGEST_WINDOW)) {
    const key = `deadlines:${now.day}`
    if (!sent.has(key)) out.push({ kind: 'deadlines', key })
  }
  return out
}

// ---- Testo delle notifiche --------------------------------------------------------------

/**
 * Cosa fa un pulsante della notifica: un bicchiere d'acqua in più quel giorno, o un task segnato come fatto
 * (`due` è la scadenza, come per il segno di spunta nell'app). Il server la firma prima di inviarla.
 */
export type NotifyAction = { kind: 'water'; day: IsoDay } | { kind: 'done'; id: string; due: IsoDay }

/** Pulsanti al massimo per notifica (Chrome ne mostra due; Safari su iPhone nessuno: lì si tocca la notifica). */
export const MAX_ACTIONS = 2

export interface PushMessage {
  title: string
  body: string
  /** Pagina dell'app da aprire toccando la notifica. */
  url: string
  /** Notifiche con lo stesso tag si sostituiscono invece di accumularsi. */
  tag: string
  /** Pulsanti sotto il testo. */
  actions?: { title: string; act: NotifyAction }[]
}

/** Titolo corto per un pulsante. */
const short = (text: string, max = 26) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text)

/** Elenco breve per il corpo della notifica: i primi elementi e «+N». */
function listOf(items: string[], max = 3): string {
  const shown = items.slice(0, max).join(' · ')
  return items.length > max ? `${shown} (+${items.length - max})` : shown
}

export const WATER_URL = dayLink('food')
export const TASKS_URL = dayLink(OPEN_COMMITMENTS)

export function waterMessage(glasses: number | null, target: number, today: IsoDay): PushMessage | null {
  const n = glasses ?? 0
  if (n >= target) return null
  const left = target - n
  return {
    title: '💧 È ora di bere',
    body: n ? `Finora ${n} ${n === 1 ? 'bicchiere' : 'bicchieri'} su ${target}: ne mancano ${left}.` : `Oggi non hai ancora segnato acqua: l'obiettivo è ${target} bicchieri.`,
    url: WATER_URL,
    tag: 'water',
    actions: [{ title: '💧 Bevuto un bicchiere', act: { kind: 'water', day: today } }],
  }
}

const active = (c: Commitment) => !c.paused

/** Riepilogo del mattino: task di oggi, task in ritardo, eventi in corso oggi. */
export function tasksMessage(commitments: Commitment[], completions: Completion[], today: IsoDay): PushMessage | null {
  type Task = { id: string; title: string; due: IsoDay }
  const todo: Task[] = []
  const late: Task[] = []
  const events: string[] = []
  for (const c of commitments.filter(active)) {
    if (isEvent(c)) {
      if (occurrencesOf(c, completions, today, today, today).some((o) => o.status === 'today')) events.push(c.title)
      continue
    }
    const due = nextDue(c, completions, today)
    if (due === today) todo.push({ id: c.id, title: c.title, due })
    else if (due && due < today) late.push({ id: c.id, title: c.title, due })
  }
  if (!todo.length && !late.length && !events.length) return null

  const head = [
    todo.length ? `${todo.length} task per oggi` : null,
    late.length ? `${late.length} in ritardo` : null,
    events.length ? `${events.length} ${events.length === 1 ? 'evento' : 'eventi'}` : null,
  ].filter(Boolean)
  const lines = [
    todo.length ? listOf(todo.map((t) => t.title)) : null,
    late.length ? `In ritardo: ${listOf(late.map((t) => t.title), 2)}` : null,
    events.length ? `📅 ${listOf(events, 2)}` : null,
  ].filter(Boolean)
  // Un pulsante «fatto» per i primi task: prima quelli di oggi, poi quelli in ritardo.
  const actions = [...todo, ...late].slice(0, MAX_ACTIONS).map((t) => ({ title: `✓ ${short(t.title)}`, act: { kind: 'done' as const, id: t.id, due: t.due } }))
  return { title: `📋 Oggi: ${head.join(', ')}`, body: lines.join('\n'), url: TASKS_URL, tag: 'tasks', ...(actions.length ? { actions } : {}) }
}

export interface GoalDeadline {
  id: string
  title: string
  status: string
  targetOn: IsoDay | null
}
export interface MilestoneDeadline {
  goalId: string
  title: string
  dueOn: IsoDay | null
  done: boolean
}

const whenLabel = (days: number) => (days === 0 ? 'oggi' : days === 1 ? 'domani' : `tra ${days} giorni`)

/** Scadenze in arrivo: impegni nel loro preavviso, obiettivi e tappe ai giorni di anticipo scelti. */
export function deadlinesMessage(
  data: { commitments: Commitment[]; completions: Completion[]; goals: GoalDeadline[]; milestones: MilestoneDeadline[] },
  today: IsoDay,
  daysBefore: number[],
): PushMessage | null {
  const items: { days: number; text: string }[] = []

  for (const c of data.commitments.filter(active)) {
    if (c.remindDays <= 0) continue
    const due = nextDue(c, data.completions, today)
    if (!due || due <= today) continue
    const days = daysBetween(today, due)
    // Il primo giorno del preavviso e il giorno prima: non tutti i giorni.
    if (days <= c.remindDays && (days === c.remindDays || days === 1)) items.push({ days, text: `${c.title} ${whenLabel(days)}` })
  }

  const offsets = new Set(daysBefore)
  const activeGoals = new Map(data.goals.filter((g) => g.status === 'active').map((g) => [g.id, g]))
  for (const g of activeGoals.values()) {
    if (!g.targetOn || g.targetOn < today) continue
    const days = daysBetween(today, g.targetOn)
    if (offsets.has(days)) items.push({ days, text: `🎯 ${g.title}: scade ${whenLabel(days)}` })
  }
  for (const m of data.milestones) {
    if (m.done || !m.dueOn || m.dueOn < today || !activeGoals.has(m.goalId)) continue
    const days = daysBetween(today, m.dueOn)
    if (offsets.has(days)) items.push({ days, text: `🚩 ${m.title} ${whenLabel(days)}` })
  }
  if (!items.length) return null

  items.sort((a, b) => a.days - b.days || a.text.localeCompare(b.text))
  const goalsOnly = items.every((i) => /^[🎯🚩]/u.test(i.text))
  return {
    title: items.length === 1 ? '⏰ Scadenza in arrivo' : `⏰ ${items.length} scadenze in arrivo`,
    body: items.slice(0, 4).map((i) => i.text).join('\n') + (items.length > 4 ? `\n+${items.length - 4} altre` : ''),
    url: goalsOnly ? '/agenda/obiettivi' : '/agenda/lista',
    tag: 'deadlines',
  }
}

/** Primo giorno da cui leggere i completamenti degli impegni per calcolare le scadenze di oggi. */
export const completionsSince = (today: IsoDay) => addDaysTo(today, -800)
