/**
 * Gamification dell'agenda: punti esperienza (XP), livelli, serie di giornate attive, missioni del giorno e medaglie.
 *
 * Tutto è calcolato dai dati già inseriti (pagine del giorno, task completati, abitudini, obiettivi):
 * nessun punteggio salvato a parte, quindi niente da sincronizzare e togliendo una spunta si tolgono anche i punti.
 */
import { addDaysTo, type IsoDay } from '../../../core/utils/dates.js'
import { blankEntry, careHas, filledSections, SECTIONS, sleepMinutes, type DayEntry } from './daylog.js'

// ---- Regole --------------------------------------------------------------------

export const XP = {
  /** Ogni sezione della pagina del giorno compilata. */
  section: 10,
  /** Tutte le sezioni compilate. */
  fullDay: 30,
  task: 10,
  habit: 5,
  quest: 20,
  milestone: 25,
  goal: 100,
} as const

/** Una giornata è «attiva» (e allunga la serie) da questi XP in su. */
export const ACTIVE_DAY_XP = 30
export const QUESTS_PER_DAY = 3

export interface GameInput {
  entries: Record<IsoDay, DayEntry>
  /** Giorno di ogni task completato (uno per completamento). */
  taskDays: IsoDay[]
  /** Giorno di ogni abitudine spuntata (uno per spunta). */
  habitDays: IsoDay[]
  goalsReached: number
  milestonesDone: number
}

/** Attività dell'agenda in un giorno, oltre alla pagina. */
export interface DayActivity {
  tasks: number
  habits: number
}

// ---- Missioni ------------------------------------------------------------------

export interface Quest {
  id: string
  emoji: string
  /** Nome breve, sul fronte della carta. */
  title: string
  /** L'obiettivo da raggiungere, sul retro della carta. */
  label: string
  /** Missioni dello stesso gruppo non escono lo stesso giorno. */
  group: string
  test: (e: DayEntry, a: DayActivity) => boolean
}

const minutes = (list: { minutes: number | null }[]) => list.reduce((s, x) => s + (x.minutes ?? 0), 0)
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))

export const QUESTS: Quest[] = [
  { id: 'sleep7', emoji: '😴', title: 'Sonno pieno', label: 'Dormi almeno 7 ore', group: 'sleep', test: (e) => (sleepMinutes(e.sleep) ?? 0) >= 420 },
  { id: 'bed', emoji: '🌙', title: 'Nanna presto', label: 'A nanna entro mezzanotte', group: 'sleep', test: (e) => !!e.sleep.bedtime && (toMin(e.sleep.bedtime) >= 18 * 60 || e.sleep.bedtime === '00:00') },
  { id: 'water8', emoji: '💧', title: 'Idratazione', label: "Bevi 8 bicchieri d'acqua", group: 'food', test: (e) => (e.food.water ?? 0) >= 8 },
  { id: 'veg', emoji: '🥦', title: 'Verde nel piatto', label: 'Mangia verdura o frutta', group: 'food', test: (e) => e.food.flags.includes('veg') || e.food.flags.includes('fruit') },
  { id: 'clean', emoji: '🥗', title: 'Pasti puliti', label: 'Niente dolci né cibo spazzatura (registra cosa mangi)', group: 'food', test: (e) => filledSections(e).has('food') && !e.food.flags.includes('sweets') && !e.food.flags.includes('junk') },
  { id: 'move20', emoji: '🏋️', title: 'Allenamento', label: 'Allenati almeno 20 minuti', group: 'workouts', test: (e) => minutes(e.workouts) >= 20 },
  { id: 'move', emoji: '🚶', title: 'In movimento', label: 'Muoviti: registra un allenamento', group: 'workouts', test: (e) => e.workouts.length > 0 },
  { id: 'brain20', emoji: '🧠', title: 'Mente attiva', label: '20 minuti di brain', group: 'brain', test: (e) => minutes(e.brain) >= 20 },
  { id: 'read', emoji: '📖', title: 'Lettura', label: 'Leggi qualche pagina', group: 'brain', test: (e) => e.brain.some((b) => b.category.trim().toLowerCase() === 'lettura') },
  { id: 'care', emoji: '🧴', title: 'Cura di te', label: 'Dedica un momento alla cura di te', group: 'care', test: (e) => e.care.length > 0 },
  { id: 'skincare', emoji: '🌙', title: 'Skincare', label: 'Skincare della sera', group: 'care', test: (e) => careHas(e.care, 'Skincare sera') },
  { id: 'kind', emoji: '🤝', title: 'Gesto gentile', label: 'Fai un gesto solidale', group: 'solidarity', test: (e) => e.solidarity.length > 0 },
  { id: 'journal', emoji: '✍️', title: 'Diario', label: 'Scrivi almeno qualche riga di diario', group: 'journal', test: (e) => e.text.trim().length >= 100 },
  { id: 'grat', emoji: '🙏', title: 'Gratitudine', label: 'Tre cose per cui essere grato/a', group: 'journal', test: (e) => e.gratitude.filter((g) => g.trim()).length >= 3 },
  { id: 'mood', emoji: '🙂', title: 'Umore', label: 'Registra il tuo umore', group: 'journal', test: (e) => e.mood !== null },
  { id: 'task', emoji: '✅', title: 'Primo task', label: 'Completa almeno un task', group: 'plan', test: (_e, a) => a.tasks >= 1 },
  { id: 'task3', emoji: '🚀', title: 'Tris di task', label: 'Completa 3 task', group: 'plan', test: (_e, a) => a.tasks >= 3 },
  { id: 'habit', emoji: '🔁', title: 'Abitudine', label: "Spunta un'abitudine", group: 'plan', test: (_e, a) => a.habits >= 1 },
  { id: 'full', emoji: '🌟', title: 'Giornata piena', label: 'Compila tutte le sezioni della giornata', group: 'full', test: (e) => filledSections(e).size === SECTIONS.length },
]

/** Generatore pseudo-casuale con seme: le stesse missioni per lo stesso giorno, su ogni dispositivo. */
function seeded(seed: string) {
  let h = 2166136261
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507)
    h = Math.imul(h ^ (h >>> 13), 3266489909)
    return ((h ^= h >>> 16) >>> 0) / 4294967296
  }
}

export function questsOf(date: IsoDay): Quest[] {
  const rnd = seeded(date)
  const pool = [...QUESTS]
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  const out: Quest[] = []
  for (const q of pool) {
    if (out.length === QUESTS_PER_DAY) break
    if (!out.some((x) => x.group === q.group)) out.push(q)
  }
  return out
}

// ---- Punti del giorno ----------------------------------------------------------

export interface DayScore {
  date: IsoDay
  sections: number
  fullDay: boolean
  tasks: number
  habits: number
  quests: { quest: Quest; done: boolean }[]
  xp: { sections: number; fullDay: number; tasks: number; habits: number; quests: number; total: number }
  active: boolean
}

export function scoreDay(date: IsoDay, entry: DayEntry | null, activity: DayActivity): DayScore {
  const e = entry ?? blankEntry(date)
  const sections = filledSections(e).size
  const fullDay = sections === SECTIONS.length
  const quests = questsOf(date).map((quest) => ({ quest, done: quest.test(e, activity) }))
  const xp = {
    sections: sections * XP.section,
    fullDay: fullDay ? XP.fullDay : 0,
    tasks: activity.tasks * XP.task,
    habits: activity.habits * XP.habit,
    quests: quests.filter((q) => q.done).length * XP.quest,
    total: 0,
  }
  xp.total = xp.sections + xp.fullDay + xp.tasks + xp.habits + xp.quests
  return { date, sections, fullDay, tasks: activity.tasks, habits: activity.habits, quests, xp, active: xp.total >= ACTIVE_DAY_XP }
}

const countByDay = (days: IsoDay[]) => {
  const m = new Map<IsoDay, number>()
  for (const d of days) m.set(d, (m.get(d) ?? 0) + 1)
  return m
}

export interface GameState {
  /** Punteggio di ogni giorno con qualche attività. */
  days: Map<IsoDay, DayScore>
  totalXp: number
  stats: GameStats
}

export interface GameStats {
  activeDays: number
  bestStreak: number
  fullDays: number
  goodNights: number
  workouts: number
  brainMinutes: number
  solidarity: number
  waterDays: number
  careDays: number
  journalDays: number
  tasks: number
  habits: number
  quests: number
  goals: number
  milestones: number
}

export function computeGame(input: GameInput): GameState {
  const tasks = countByDay(input.taskDays)
  const habits = countByDay(input.habitDays)
  const dates = new Set<IsoDay>([...Object.keys(input.entries), ...tasks.keys(), ...habits.keys()])
  const days = new Map<IsoDay, DayScore>()
  let totalXp = input.goalsReached * XP.goal + input.milestonesDone * XP.milestone
  const stats: GameStats = {
    activeDays: 0, bestStreak: 0, fullDays: 0, goodNights: 0, workouts: 0, brainMinutes: 0, solidarity: 0, waterDays: 0,
    careDays: 0, journalDays: 0, tasks: input.taskDays.length, habits: input.habitDays.length, quests: 0,
    goals: input.goalsReached, milestones: input.milestonesDone,
  }
  for (const d of [...dates].sort()) {
    const e = input.entries[d] ?? null
    const s = scoreDay(d, e, { tasks: tasks.get(d) ?? 0, habits: habits.get(d) ?? 0 })
    days.set(d, s)
    totalXp += s.xp.total
    if (s.active) stats.activeDays++
    if (s.fullDay) stats.fullDays++
    stats.quests += s.quests.filter((q) => q.done).length
    if (!e) continue
    if ((sleepMinutes(e.sleep) ?? 0) >= 420) stats.goodNights++
    stats.workouts += e.workouts.length
    stats.brainMinutes += minutes(e.brain)
    stats.solidarity += e.solidarity.length
    if ((e.food.water ?? 0) >= 8) stats.waterDays++
    if (e.care.length) stats.careDays++
    if (filledSections(e).has('journal')) stats.journalDays++
  }
  stats.bestStreak = bestStreak(days)
  return { days, totalXp, stats }
}

// ---- Serie -----------------------------------------------------------------------

const isActive = (days: Map<IsoDay, DayScore>, d: IsoDay) => !!days.get(d)?.active

/** Giornate attive consecutive fino a oggi; se oggi non è ancora attiva la serie resta aperta da ieri. */
export function currentStreak(days: Map<IsoDay, DayScore>, today: IsoDay): { days: number; todayDone: boolean } {
  const todayDone = isActive(days, today)
  let d = todayDone ? today : addDaysTo(today, -1)
  let n = 0
  while (isActive(days, d)) {
    n++
    d = addDaysTo(d, -1)
  }
  return { days: n, todayDone }
}

export function bestStreak(days: Map<IsoDay, DayScore>): number {
  let best = 0
  let run = 0
  let prev: IsoDay | null = null
  for (const d of [...days.keys()].sort()) {
    if (!isActive(days, d)) {
      run = 0
      prev = d
      continue
    }
    run = prev && addDaysTo(prev, 1) === d && isActive(days, prev) ? run + 1 : 1
    best = Math.max(best, run)
    prev = d
  }
  return best
}

// ---- Livelli ---------------------------------------------------------------------

const LEVELS = [
  { title: 'Germoglio', emoji: '🌱' },
  { title: 'Scintilla', emoji: '✨' },
  { title: 'Bussola', emoji: '🧭' },
  { title: 'Slancio', emoji: '🚀' },
  { title: 'Equilibrio', emoji: '⚖️' },
  { title: 'Costanza', emoji: '🔥' },
  { title: 'Energia', emoji: '⚡' },
  { title: 'Saggezza', emoji: '🦉' },
  { title: 'Maestria', emoji: '🏅' },
  { title: 'Leggenda', emoji: '👑' },
]

/** XP totali per raggiungere il livello `level` (1 → 0, 2 → 100, 3 → 300, 4 → 600…). */
export const xpForLevel = (level: number) => 50 * (level - 1) * level

export interface LevelInfo {
  level: number
  title: string
  emoji: string
  /** XP di inizio del livello e del successivo. */
  from: number
  to: number
  /** 0–1 verso il livello successivo. */
  progress: number
}

export function levelOf(xp: number): LevelInfo {
  let level = 1
  while (xpForLevel(level + 1) <= xp) level++
  const meta = LEVELS[Math.min(level, LEVELS.length) - 1]
  const from = xpForLevel(level)
  const to = xpForLevel(level + 1)
  return { level, title: level > LEVELS.length ? `${meta.title} ${level - LEVELS.length + 1}` : meta.title, emoji: meta.emoji, from, to, progress: (xp - from) / (to - from) }
}

// ---- Medaglie --------------------------------------------------------------------

export const TIERS = [
  { name: 'Bronzo', emoji: '🥉' },
  { name: 'Argento', emoji: '🥈' },
  { name: 'Oro', emoji: '🥇' },
]

export interface BadgeFamily {
  id: string
  emoji: string
  label: string
  /** Cosa si conta, con il segnaposto {n} per la soglia. */
  goal: string
  tiers: [number, number, number]
  value: (s: GameStats) => number
}

export const BADGES: BadgeFamily[] = [
  { id: 'streak', emoji: '🔥', label: 'Costanza', goal: '{n} giornate attive di fila', tiers: [3, 7, 30], value: (s) => s.bestStreak },
  { id: 'full', emoji: '🌟', label: 'Giornata perfetta', goal: '{n} giornate con tutte le sezioni compilate', tiers: [1, 7, 30], value: (s) => s.fullDays },
  { id: 'sleep', emoji: '😴', label: 'Sonno da campioni', goal: '{n} notti da almeno 7 ore', tiers: [7, 30, 100], value: (s) => s.goodNights },
  { id: 'workout', emoji: '🏋️', label: 'Atleta', goal: '{n} allenamenti', tiers: [5, 25, 100], value: (s) => s.workouts },
  { id: 'brain', emoji: '📚', label: 'Mente curiosa', goal: '{n} ore di brain', tiers: [5, 25, 100], value: (s) => Math.floor(s.brainMinutes / 60) },
  { id: 'kind', emoji: '🤝', label: "Cuore d'oro", goal: '{n} gesti solidali', tiers: [3, 15, 50], value: (s) => s.solidarity },
  { id: 'water', emoji: '💧', label: 'Idratazione', goal: "{n} giorni con almeno 8 bicchieri d'acqua", tiers: [7, 30, 100], value: (s) => s.waterDays },
  { id: 'care', emoji: '🧴', label: 'Cura di sé', goal: '{n} giorni con un momento per te', tiers: [7, 30, 100], value: (s) => s.careDays },
  { id: 'journal', emoji: '✍️', label: 'Penna felice', goal: '{n} pagine di diario', tiers: [7, 30, 100], value: (s) => s.journalDays },
  { id: 'tasks', emoji: '✅', label: 'Produttività', goal: '{n} task completati', tiers: [10, 50, 250], value: (s) => s.tasks },
  { id: 'habits', emoji: '🔁', label: 'Abitudini di ferro', goal: '{n} abitudini spuntate', tiers: [20, 100, 500], value: (s) => s.habits },
  { id: 'quests', emoji: '🎯', label: 'Cacciatore di missioni', goal: '{n} missioni completate', tiers: [10, 50, 200], value: (s) => s.quests },
  { id: 'goals', emoji: '🏁', label: 'Traguardi', goal: '{n} obiettivi raggiunti', tiers: [1, 3, 10], value: (s) => s.goals },
]

export interface BadgeProgress {
  family: BadgeFamily
  value: number
  /** Medaglie ottenute: 0 (nessuna) … 3 (oro). */
  tier: number
  /** Prossima soglia (null se oro). */
  next: number | null
  progress: number
}

export function badgeProgress(stats: GameStats): BadgeProgress[] {
  return BADGES.map((family) => {
    const value = family.value(stats)
    const tier = family.tiers.filter((t) => value >= t).length
    const next = tier < 3 ? family.tiers[tier] : null
    const prevT = tier ? family.tiers[tier - 1] : 0
    return { family, value, tier, next, progress: next === null ? 1 : Math.min(1, (value - prevT) / (next - prevT)) }
  })
}

/** Identificativi delle medaglie ottenute («streak:1», «streak:2»…). */
export const unlockedIds = (list: BadgeProgress[]) => list.flatMap((b) => Array.from({ length: b.tier }, (_, i) => `${b.family.id}:${i + 1}`))
export const goalText = (f: BadgeFamily, n: number) => f.goal.replace('{n}', String(n))
