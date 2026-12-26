/**
 * Obiettivi automatici sul benessere, verificati sulle pagine del giorno dell'Agenda:
 * «almeno X (acqua, passi, sonno, allenamento, lettura/studio) in N giorni su 7».
 *
 * Unità di tempo: la settimana (da lunedì a domenica). Per le abitudini quotidiane il mese è troppo lento:
 * il riscontro settimanale aiuta a ripartire subito, e «N giorni su 7» tollera le giornate storte.
 *
 * Proposte dallo storico delle ultime 4 settimane: soglia giornaliera dal livello di riferimento
 * (se già raggiunto in almeno un giorno su quattro) o dai propri giorni migliori, e un giorno in più
 * rispetto alla frequenza abituale. Revisione a settimana chiusa: un giorno in più dopo 2 settimane
 * rispettate con margine, uno in meno dopo 2 mancate, consolidato quando arriva al massimo.
 */
import { addDaysTo, dayRange, startOfWeek, type IsoDay } from '../../core/utils/dates.js'
import { fmtDuration, fmtSteps, sleepMinutes, type DayEntry } from '../agenda/domain/daylog.js'
import { amountIn, type AutoRule, type MonthCheck, type RuleEvaluation } from './autoRules.js'
import type { Goal } from './domain.js'
import { median, percentile } from './insights.js'
import type { Review, Suggestion } from './suggest.js'

export type WellMetric = 'water' | 'steps' | 'sleep' | 'workout' | 'brain'
export type HabitRule = Extract<AutoRule, { kind: 'habit' }>

export interface MetricInfo {
  label: string
  emoji: string
  /** Area dell'obiettivo (vedi GOAL_AREAS). */
  area: string
  /** Livello di riferimento (raccomandazioni comuni); null se non c'è. */
  reference: number | null
  referenceNote?: string
  /** Massimo di giorni a settimana da proporre (il riposo conta). */
  maxDays: number
  /** Etichetta del campo soglia nel modulo. */
  inputLabel: string
  /** Valore del giorno; null se non segnato. */
  daily: (e: DayEntry) => number | null
  /** Soglia leggibile («8 bicchieri», «7h 30»). */
  fmt: (n: number) => string
  title: (min: number, days: number) => string
  /** Arrotonda una soglia proposta a un valore facile da ricordare. */
  nice: (n: number) => number
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
/** Minuti di attività del giorno: un'attività senza minuti segnati conta come «fatta» (1 minuto). */
const activityMinutes = <T extends { minutes: number | null }>(list: T[], filled: (x: T) => boolean) => {
  const done = list.filter(filled)
  return done.length ? Math.max(1, done.reduce((n, x) => n + (x.minutes ?? 0), 0)) : 0
}

export const METRICS: Record<WellMetric, MetricInfo> = {
  water: {
    label: 'Acqua',
    emoji: '💧',
    area: 'salute',
    reference: 8,
    referenceNote: 'circa 2 litri, lo stesso livello delle missioni e dei promemoria',
    maxDays: 7,
    inputLabel: 'Bicchieri al giorno (almeno)',
    daily: (e) => e.food.water,
    fmt: (n) => plural(n, 'bicchiere', 'bicchieri'),
    title: (min, d) => `Almeno ${plural(min, 'bicchiere', 'bicchieri')} d'acqua in ${d} giorni su 7`,
    nice: (n) => Math.max(1, Math.round(n)),
  },
  steps: {
    label: 'Passi',
    emoji: '👟',
    area: 'salute',
    reference: 8000,
    referenceNote: 'oltre i 7–8.000 passi al giorno i benefici crescono sempre meno',
    maxDays: 7,
    inputLabel: 'Passi al giorno (almeno)',
    daily: (e) => e.steps,
    fmt: (n) => `${fmtSteps(n)} passi`,
    title: (min, d) => `Almeno ${fmtSteps(min)} passi in ${d} giorni su 7`,
    nice: (n) => Math.max(1000, Math.round(n / 500) * 500),
  },
  sleep: {
    label: 'Sonno',
    emoji: '😴',
    area: 'salute',
    reference: 420,
    referenceNote: 'almeno 7 ore a notte per un adulto',
    maxDays: 7,
    inputLabel: 'Ore di sonno (almeno, es. 7,5)',
    daily: (e) => sleepMinutes(e.sleep),
    fmt: (n) => fmtDuration(n),
    title: (min, d) => `Dormire almeno ${fmtDuration(min)} in ${d} notti su 7`,
    nice: (n) => Math.max(240, Math.round(n / 15) * 15),
  },
  workout: {
    label: 'Allenamento',
    emoji: '🏃',
    area: 'salute',
    reference: null,
    maxDays: 6,
    inputLabel: 'Minuti di allenamento (almeno; 1 = qualsiasi)',
    daily: (e) => activityMinutes(e.workouts, (w) => !!(w.type.trim() || w.minutes || w.notes.trim())),
    fmt: (n) => (n <= 1 ? 'un allenamento' : `${n} min di allenamento`),
    title: (min, d) => (min <= 1 ? `Allenarsi ${plural(d, 'volta', 'volte')} a settimana` : `Allenarsi almeno ${min} min ${plural(d, 'volta', 'volte')} a settimana`),
    nice: (n) => (n <= 1 ? 1 : Math.max(5, Math.round(n / 5) * 5)),
  },
  brain: {
    label: 'Lettura e studio',
    emoji: '📚',
    area: 'crescita',
    reference: null,
    maxDays: 7,
    inputLabel: 'Minuti al giorno (almeno; 1 = qualsiasi)',
    daily: (e) => activityMinutes(e.brain, (b) => !!(b.category.trim() || b.title.trim() || b.minutes || b.notes.trim())),
    fmt: (n) => (n <= 1 ? 'lettura, studio o podcast' : `${n} min di lettura, studio o podcast`),
    title: (min, d) => (min <= 1 ? `Lettura, studio o podcast in ${d} giorni su 7` : `Almeno ${min} min di lettura, studio o podcast in ${d} giorni su 7`),
    nice: (n) => (n <= 1 ? 1 : Math.max(5, Math.round(n / 5) * 5)),
  },
}
export const WELL_METRICS = Object.keys(METRICS) as WellMetric[]
export const isWellMetric = (m: unknown): m is WellMetric => typeof m === 'string' && m in METRICS

/**
 * Valore del giorno per la metrica. Per allenamento e lettura una pagina senza attività vale 0;
 * per acqua, passi e sonno un dato non segnato resta null (non si sa).
 */
export function dailyValue(metric: WellMetric, e: DayEntry | null): number | null {
  if (!e) return null
  return METRICS[metric].daily(e)
}

// ---- Verifica settimanale -------------------------------------------------------------

/** Settimane chiuse da mostrare. */
export const HABIT_WEEKS = 6

function weekCheck(rule: HabitRule, week: IsoDay, get: (d: IsoDay) => DayEntry | null, today: IsoDay): MonthCheck {
  const days = dayRange(week, addDaysTo(week, 6))
  const target = amountIn(rule, week) ?? rule.amount
  const values = days.map((d) => (d <= today ? dailyValue(rule.metric, get(d)) : null))
  const met = values.filter((v) => v !== null && v >= rule.min).length
  const base = { month: week, value: met, target, projected: null, weekly: null }
  const current = days.includes(today)
  if (!current) {
    if (values.every((v) => v === null)) return { ...base, status: 'no-data' }
    return { ...base, status: met >= target ? 'met' : 'missed' }
  }
  if (met >= target) return { ...base, status: 'on-track', remaining: 0 }
  const todayMet = (() => {
    const v = dailyValue(rule.metric, get(today))
    return v !== null && v >= rule.min
  })()
  const after = days.filter((d) => d > today).length
  const possible = after + (todayMet ? 0 : 1)
  if (met + possible < target) return { ...base, status: 'missed', remaining: possible }
  // Ritmo sui giorni già conclusi (oggi è ancora aperto).
  const doneDays = days.filter((d) => d < today).length + (todayMet ? 1 : 0)
  const projected = doneDays ? Math.round(met + (met / doneDays) * possible) : null
  return { ...base, projected, remaining: possible, status: projected !== null && doneDays >= 3 && projected < target ? 'at-risk' : 'on-track' }
}

export function evaluateHabit(rule: HabitRule, get: (d: IsoDay) => DayEntry | null, today: IsoDay, since?: IsoDay): RuleEvaluation {
  const cur = startOfWeek(today)
  const first = since ? startOfWeek(since) : null
  const current = weekCheck(rule, cur, get, today)
  const history = Array.from({ length: HABIT_WEEKS }, (_, i) => addDaysTo(cur, -7 * (HABIT_WEEKS - i)))
    .filter((w) => !first || w >= first)
    .map((w) => weekCheck(rule, w, get, today))
  const evaluated = history.filter((h) => h.status !== 'no-data')
  const met = evaluated.filter((h) => h.status === 'met').length
  let streak = 0
  for (let i = history.length - 1; i >= 0 && history[i].status === 'met'; i--) streak++
  const progress = evaluated.length ? met / evaluated.length : current.status === 'on-track' ? Math.min(1, current.value / Math.max(1, current.target ?? 1)) : current.status === 'at-risk' ? 0.5 : 0
  return { current, history, met, evaluated: evaluated.length, streak, progress }
}

// ---- Proposte ---------------------------------------------------------------------------

/** Settimane chiuse su cui si calcolano le abitudini. */
export const HABIT_WINDOW = 4
/** Giorni segnati minimi (su 28) per proporre un obiettivo. */
export const HABIT_MIN_LOGGED = 10
/** Obiettivi di benessere automatici attivi al massimo (separati da quelli sulle finanze). */
export const HABIT_MAX_ACTIVE = 3

export interface HabitInput {
  get: (d: IsoDay) => DayEntry | null
  today: IsoDay
  goals: Goal[]
  /** Chiave → ultimo periodo di pausa (mese «AAAA-MM» o settimana «AAAA-MM-GG»). */
  dismissed: Record<string, string>
}

const smoothed = (k: number, n: number) => (k + 1) / (n + 2)

interface MetricHistory {
  /** Valori giornalieri delle ultime 4 settimane chiuse, per settimana. */
  weeks: (number | null)[][]
  logged: number[]
}

function history(metric: WellMetric, get: HabitInput['get'], today: IsoDay): MetricHistory {
  const cur = startOfWeek(today)
  const weeks = Array.from({ length: HABIT_WINDOW }, (_, i) => dayRange(addDaysTo(cur, -7 * (HABIT_WINDOW - i)), addDaysTo(cur, -7 * (HABIT_WINDOW - i) + 6)).map((d) => dailyValue(metric, get(d))))
  return { weeks, logged: weeks.flat().filter((v): v is number => v !== null) }
}
const daysMeeting = (week: (number | null)[], min: number) => week.filter((v) => v !== null && v >= min).length

export function suggestHabits(input: HabitInput): { suggestions: Suggestion[]; reviews: Review[] } {
  const { get, today, goals, dismissed } = input
  const week = startOfWeek(today)
  const isDismissed = (id: string) => (dismissed[id] ?? '') >= week
  const active = goals.filter((g): g is Goal & { auto: HabitRule } => g.status === 'active' && g.auto?.kind === 'habit')
  const covered = new Set(active.map((g) => g.auto.metric))
  const slots = HABIT_MAX_ACTIVE - active.filter((g) => !g.auto.graduated).length

  const candidates: Suggestion[] = []
  for (const metric of WELL_METRICS) {
    if (covered.has(metric) || isDismissed(`habit:${metric}`)) continue
    const info = METRICS[metric]
    const h = history(metric, get, today)
    if (h.logged.length < HABIT_MIN_LOGGED) continue
    const positive = h.logged.filter((v) => v > 0)
    // Allenamento e lettura: si propone solo se la sezione è già in uso (almeno 2 volte in 4 settimane).
    if ((metric === 'workout' || metric === 'brain') && positive.length < 2) continue
    const typical = median(positive.length ? positive : h.logged)
    // Soglia: il riferimento se già raggiunto almeno un giorno su quattro, altrimenti i propri giorni migliori.
    let min: number
    if (metric === 'workout') min = 1
    else if (metric === 'brain') min = typical >= 10 ? info.nice(typical) : 1
    else if (info.reference !== null && percentile(h.logged, 0.75) >= info.reference) min = info.reference
    else min = info.nice(percentile(h.logged, 0.6))
    if (min <= 0) continue
    const counts = h.weeks.map((w) => daysMeeting(w, min))
    const usual = median(counts)
    const days = Math.min(info.maxDays, Math.floor(usual) + 1)
    if (days <= usual) continue // già al massimo: niente da proporre
    const k = counts.filter((c) => c >= days).length
    const F = smoothed(k, HABIT_WINDOW)
    const gap = info.reference !== null ? Math.max(0, 1 - typical / info.reference) : 0
    const score = (0.3 + gap) * F * Math.min(1, h.logged.length / (HABIT_WINDOW * 7))
    const reasons = [
      metric === 'workout' || metric === 'brain'
        ? `Ultime 4 settimane: ${h.logged.length} pagine del giorno compilate su 28.`
        : `Ultime 4 settimane: «${info.label}» segnato in ${h.logged.length} giorni su 28, in mediana ${info.fmt(Math.round(typical))}.`,
      `Giorni con ${metric === 'workout' || metric === 'brain' ? '' : 'almeno '}${info.fmt(min)}: in mediana ${usual} a settimana. L'obiettivo ne chiede uno in più.`,
    ]
    if (info.reference !== null && min === info.reference && info.referenceNote) reasons.push(`${info.fmt(info.reference)} è il riferimento consigliato (${info.referenceNote}).`)
    else if (info.reference !== null && min < info.reference) reasons.push(`È un passo verso ${info.fmt(info.reference)}: ci si arriva dopo aver consolidato questo livello.`)
    candidates.push({
      id: `habit:${metric}`,
      rule: { kind: 'habit', metric, min, amount: days, origin: 'suggested', baseline: Math.round(usual) },
      reasons,
      saving: 0,
      feasibility: F,
      score,
    })
  }
  candidates.sort((a, b) => b.score - a.score)
  return { suggestions: candidates.slice(0, Math.max(0, slots)), reviews: reviewHabits(active, get, today, isDismissed) }
}

function reviewHabits(active: (Goal & { auto: HabitRule })[], get: HabitInput['get'], today: IsoDay, isDismissed: (id: string) => boolean): Review[] {
  const week = startOfWeek(today)
  const last = addDaysTo(week, -7)
  const out: Review[] = []
  for (const g of active) {
    const r = g.auto
    if (r.graduated) continue
    const id = `${g.id}:${last}`
    if (isDismissed(id)) continue
    const since = g.createdAt ? g.createdAt.slice(0, 10) : undefined
    const revFrom = r.revisions?.at(-1)?.from ?? (since ? startOfWeek(since) : '0000-00-00')
    const e = evaluateHabit(r, get, today, since)
    const recent = e.history.filter((h) => h.month >= revFrom && h.status !== 'no-data').slice(-2)
    if (recent.length < 2 || recent[1].month !== last) continue
    const D = amountIn(r, week) ?? r.amount
    const max = METRICS[r.metric].maxDays
    if (recent.every((h) => h.status === 'met' && (h.value > D || D >= max))) {
      out.push(D >= max
        ? { id, goalId: g.id, action: 'graduate', from: D, to: D, until: week, reason: 'Rispettato per 2 settimane al massimo dei giorni: è un\'abitudine. Diventa silenzioso e libera un posto per un nuovo obiettivo.' }
        : { id, goalId: g.id, action: 'tighten', from: D, to: D + 1, until: week, reason: 'Rispettato con margine nelle ultime 2 settimane: un giorno in più.' })
    } else if (recent.every((h) => h.status === 'missed') && D > 1) {
      out.push({ id, goalId: g.id, action: 'loosen', from: D, to: D - 1, until: week, reason: 'Non rispettato nelle ultime 2 settimane: un giorno in meno, per ripartire da un livello che si riesce a tenere.' })
    }
  }
  return out
}
