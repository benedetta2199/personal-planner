/**
 * Pagina del giorno dell'agenda: diario (umore, testo, gratitudine, tag) più i parametri dello stato psicofisico
 * — sonno, allenamento, alimentazione, «brain» (lettura, studio, podcast), cura di sé e attività solidali.
 *
 * Una pagina per giorno, identificata dalla data. I campi del benessere sono facoltativi nei dati salvati
 * (le pagine scritte con il vecchio Diario non li hanno): `normalizeEntry` li completa con i valori vuoti.
 */
import { addDaysTo, dayRange, daysBetween, type IsoDay } from '../../../core/utils/dates.js'

export type Mood = 1 | 2 | 3 | 4 | 5
export type Level = 1 | 2 | 3 | 4 | 5

export interface SleepLog {
  /** Punteggio del sonno 0–100 (es. dallo smartwatch o a sensazione). */
  score: number | null
  /** Ora in cui si è andati a dormire la sera prima, «hh:mm». */
  bedtime: string | null
  /** Ora del risveglio, «hh:mm». */
  wake: string | null
}

export type Intensity = 1 | 2 | 3

export interface Workout {
  id: string
  type: string
  minutes: number | null
  intensity: Intensity | null
  notes: string
}

export interface FoodLog {
  /** Bicchieri d'acqua (≈ 250 ml). */
  water: number | null
  /** Segnali rapidi (verdura, frutta, dolci, alcol…), vedi `FOOD_FLAGS`. */
  flags: string[]
  /** Cosa si è mangiato, testo libero. */
  notes: string
}

export interface BrainActivity {
  id: string
  /** Categoria (Lettura, Studio, Podcast o una aggiunta dall'utente). */
  category: string
  /** Libro, materia, podcast… */
  title: string
  minutes: number | null
  notes: string
}

/** Voci di cura di sé fatte nel giorno (Shampoo, Skincare mattina… o aggiunte dall'utente). */
export type CareLog = string[]

export interface SolidarityActivity {
  id: string
  /** Chi o cosa (Nonna, Caritas…). */
  what: string
  minutes: number | null
  notes: string
}

export interface DayEntry {
  date: IsoDay
  mood: Mood | null
  text: string
  /** Tre cose per cui essere grati. */
  gratitude: string[]
  tags: string[]
  sleep: SleepLog
  workouts: Workout[]
  food: FoodLog
  brain: BrainActivity[]
  care: CareLog
  solidarity: SolidarityActivity[]
  /** Peso del giorno in kg (facoltativo, non è una sezione: non conta per «giornata completa»). */
  weight: number | null
  /** Passi del giorno (facoltativo, come il peso: non segna la sezione allenamento). */
  steps: number | null
  updatedAt: string
}

// ---- Cataloghi ----------------------------------------------------------------

export const MOODS: { value: Mood; emoji: string; label: string; color: string }[] = [
  { value: 1, emoji: '😞', label: 'Pessima', color: 'var(--status-critical)' },
  { value: 2, emoji: '😕', label: 'Così così', color: 'var(--series-4)' },
  { value: 3, emoji: '😐', label: 'Normale', color: 'var(--series-6)' },
  { value: 4, emoji: '🙂', label: 'Buona', color: 'var(--series-1)' },
  { value: 5, emoji: '😄', label: 'Ottima', color: 'var(--positive)' },
]

export const FOOD_FLAGS: { id: string; emoji: string; label: string; good: boolean }[] = [
  { id: 'veg', emoji: '🥦', label: 'Verdura', good: true },
  { id: 'fruit', emoji: '🍎', label: 'Frutta', good: true },
  { id: 'protein', emoji: '🍗', label: 'Proteine', good: true },
  { id: 'sweets', emoji: '🍰', label: 'Dolci', good: false },
  { id: 'junk', emoji: '🍟', label: 'Cibo spazzatura', good: false },
  { id: 'alcohol', emoji: '🍷', label: 'Alcol', good: false },
  { id: 'coffee', emoji: '☕', label: 'Caffè in eccesso', good: false },
]

export const INTENSITIES: { value: Intensity; label: string }[] = [
  { value: 1, label: 'Leggero' },
  { value: 2, label: 'Medio' },
  { value: 3, label: 'Intenso' },
]

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
export const careHas = (care: CareLog, item: string) => care.some((c) => same(c, item))

// ---- Categorie ------------------------------------------------------------------

/** Sezioni con categorie personalizzabili (nome + icona), proposte ogni giorno finché non si eliminano. */
export type CategorySection = 'workouts' | 'brain' | 'care' | 'solidarity'
export interface Category {
  name: string
  emoji: string
}
export type CategoryCatalog = Record<CategorySection, Category[]>
export const CATEGORY_SECTIONS: CategorySection[] = ['workouts', 'brain', 'care', 'solidarity']

/** Icona per le categorie senza una scelta (es. ricavate da pagine vecchie). */
export const FALLBACK_EMOJI: Record<CategorySection, string> = { workouts: '🏅', brain: '💡', care: '✨', solidarity: '💛' }

export const defaultCategories = (): CategoryCatalog => ({
  workouts: [
    { name: 'Palestra', emoji: '🏋️' },
    { name: 'Corsa', emoji: '🏃' },
    { name: 'Camminata', emoji: '🚶' },
    { name: 'Yoga', emoji: '🧘' },
    { name: 'Pilates', emoji: '🤸' },
    { name: 'Nuoto', emoji: '🏊' },
    { name: 'Bici', emoji: '🚴' },
    { name: 'Stretching', emoji: '🙆' },
  ],
  brain: [
    { name: 'Lettura', emoji: '📖' },
    { name: 'Studio', emoji: '🎓' },
    { name: 'Podcast', emoji: '🎧' },
  ],
  care: [
    { name: 'Shampoo', emoji: '🚿' },
    { name: 'Skincare mattina', emoji: '🌅' },
    { name: 'Skincare sera', emoji: '🌙' },
  ],
  solidarity: [
    { name: 'Nonna', emoji: '👵' },
    { name: 'Caritas', emoji: '🤝' },
  ],
})

/** Categorie usate in una pagina, per sezione. */
export const categoriesUsed = (e: DayEntry): Record<CategorySection, string[]> => ({
  workouts: e.workouts.map((w) => w.type),
  brain: e.brain.map((b) => b.category),
  care: e.care,
  solidarity: e.solidarity.map((x) => x.what),
})

export const findCategory = (list: Category[], name: string) => list.find((c) => same(c.name, name))

/**
 * Catalogo valido a partire da dati salvati. Senza catalogo (versioni precedenti) si parte dai predefiniti
 * più le categorie già usate nelle pagine, così nulla di quanto inserito sparisce.
 */
export function normalizeCatalog(raw: unknown, entries: DayEntry[]): CategoryCatalog {
  const r = isObj(raw) ? raw : null
  const base = defaultCategories()
  const out = {} as CategoryCatalog
  for (const s of CATEGORY_SECTIONS) {
    const list: Category[] = []
    const add = (name: string, emoji: string) => {
      const n = name.trim().slice(0, 40)
      if (n && !findCategory(list, n)) list.push({ name: n, emoji: emoji.trim() || FALLBACK_EMOJI[s] })
    }
    if (r && Array.isArray(r[s])) {
      for (const c of r[s] as unknown[]) if (isObj(c)) add(str(c.name), str(c.emoji))
    } else {
      for (const c of base[s]) add(c.name, c.emoji)
      for (const e of [...entries].sort((a, b) => b.date.localeCompare(a.date))) for (const n of categoriesUsed(e)[s]) add(n, '')
    }
    out[s] = list
  }
  return out
}

/** Suggerimento per il titolo di un'attività «brain» secondo la categoria. */
const BRAIN_PLACEHOLDERS: Record<string, string> = { lettura: 'Titolo del libro', studio: 'Materia o corso', podcast: 'Podcast o episodio' }
export const brainPlaceholder = (category: string) => BRAIN_PLACEHOLDERS[category.trim().toLowerCase()] ?? 'Titolo o argomento'

/** Preimpostati seguiti dai valori recenti, senza doppioni (maiuscole/minuscole ignorate). */
export function mergeOptions(presets: string[], recent: string[], limit = 12): string[] {
  const seen = new Set<string>()
  return [...presets, ...recent]
    .filter((t) => {
      const k = t.trim().toLowerCase()
      if (!k || seen.has(k)) return false
      seen.add(k)
      return true
    })
    .slice(0, limit)
}

/** Sezioni della pagina, nell'ordine in cui compaiono (usate anche per il riepilogo «compilato»). */
export const SECTIONS = [
  { id: 'sleep', emoji: '😴', label: 'Sonno' },
  { id: 'workouts', emoji: '🏋️', label: 'Allenamento' },
  { id: 'food', emoji: '🥗', label: 'Alimentazione' },
  { id: 'brain', emoji: '🧠', label: 'Brain' },
  { id: 'care', emoji: '🧴', label: 'Cura di sé' },
  { id: 'solidarity', emoji: '🤝', label: 'Solidarietà' },
  { id: 'journal', emoji: '✍️', label: 'Diario' },
] as const
export type SectionId = (typeof SECTIONS)[number]['id']

// ---- Pagine -------------------------------------------------------------------

export const emptySleep = (): SleepLog => ({ score: null, bedtime: null, wake: null })
export const emptyFood = (): FoodLog => ({ water: null, flags: [], notes: '' })
export const emptyCare = (): CareLog => []

export const blankEntry = (date: IsoDay): DayEntry => ({
  date,
  mood: null,
  text: '',
  gratitude: ['', '', ''],
  tags: [],
  sleep: emptySleep(),
  workouts: [],
  food: emptyFood(),
  brain: [],
  care: emptyCare(),
  solidarity: [],
  weight: null,
  steps: null,
  updatedAt: new Date().toISOString(),
})

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown) => (typeof v === 'string' ? v : '')
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const time = (v: unknown) => (typeof v === 'string' && /^\d{2}:\d{2}$/.test(v) ? v : null)
/** Peso plausibile in kg, arrotondato ai centesimi; null altrimenti. */
export function normalizeWeight(v: unknown): number | null {
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : v
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0 || n >= 1000) return null
  return Math.round(n * 100) / 100
}
/** Passi plausibili (intero tra 1 e 199.999, accetta «8.500» e «8 500»); null altrimenti. */
export function normalizeSteps(v: unknown): number | null {
  const n = typeof v === 'string' ? Number(v.replace(/[\s.']/g, '')) : v
  if (typeof n !== 'number' || !Number.isFinite(n)) return null
  const r = Math.round(n)
  return r > 0 && r < 200000 ? r : null
}
/** Passi con il separatore delle migliaia («8.500»). */
export const fmtSteps = (n: number | null) => (n === null ? '—' : String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'))
const arr = (v: unknown) => (Array.isArray(v) ? v.filter(isObj) : [])

/** Prime versioni: categorie «brain» come codici, pasti separati, cura di sé come tre interruttori. */
const OLD_BRAIN: Record<string, string> = { read: 'Lettura', study: 'Studio', podcast: 'Podcast', other: 'Altro' }
const OLD_MEALS: [string, string][] = [['breakfast', 'Colazione'], ['lunch', 'Pranzo'], ['dinner', 'Cena'], ['snacks', 'Spuntini']]
const OLD_CARE: [string, string][] = [['shampoo', 'Shampoo'], ['skincareAm', 'Skincare mattina'], ['skincarePm', 'Skincare sera']]

function foodNotes(f: Record<string, unknown>): string {
  if (typeof f.notes === 'string') return f.notes
  const meals = isObj(f.meals) ? f.meals : {}
  return OLD_MEALS.filter(([k]) => str(meals[k]).trim()).map(([k, label]) => `${label}: ${str(meals[k]).trim()}`).join('\n')
}
function careItems(v: unknown): CareLog {
  if (Array.isArray(v)) return [...new Set(v.map(str).map((s) => s.trim()).filter(Boolean))]
  if (isObj(v)) return OLD_CARE.filter(([k]) => v[k] === true).map(([, label]) => label)
  return []
}

/** Pagina completa a partire da dati salvati (anche del vecchio Diario, senza i campi del benessere). */
export function normalizeEntry(raw: Partial<DayEntry> & { date: IsoDay }): DayEntry {
  const r = raw as Record<string, unknown>
  const s = isObj(r.sleep) ? r.sleep : {}
  const f = isObj(r.food) ? r.food : {}
  const gratitude = Array.isArray(r.gratitude) ? r.gratitude.map(str) : []
  while (gratitude.length < 3) gratitude.push('')
  return {
    date: raw.date,
    mood: (num(r.mood) as Mood | null) ?? null,
    text: str(r.text),
    gratitude,
    tags: Array.isArray(r.tags) ? r.tags.map(str).filter(Boolean) : [],
    sleep: { score: num(s.score), bedtime: time(s.bedtime), wake: time(s.wake) },
    workouts: arr(r.workouts).map((w) => ({ id: str(w.id), type: str(w.type), minutes: num(w.minutes), intensity: num(w.intensity) as Intensity | null, notes: str(w.notes) })),
    food: {
      water: num(f.water),
      flags: Array.isArray(f.flags) ? f.flags.map(str).filter(Boolean) : [],
      notes: foodNotes(f),
    },
    brain: arr(r.brain).map((b) => ({ id: str(b.id), category: str(b.category) || OLD_BRAIN[str(b.kind)] || 'Altro', title: str(b.title), minutes: num(b.minutes), notes: str(b.notes) })),
    care: careItems(r.care),
    solidarity: arr(r.solidarity).map((x) => ({ id: str(x.id), what: str(x.what), minutes: num(x.minutes), notes: str(x.notes) })),
    weight: normalizeWeight(r.weight),
    steps: normalizeSteps(r.steps),
    updatedAt: str(r.updatedAt) || new Date().toISOString(),
  }
}

const hasWorkout = (w: Workout) => !!(w.type.trim() || w.minutes || w.notes.trim())
/** Anche la sola categoria conta («oggi ho letto»): la riga si toglie con il cestino. */
const hasBrain = (b: BrainActivity) => !!(b.category.trim() || b.title.trim() || b.minutes || b.notes.trim())
const hasSolidarity = (x: SolidarityActivity) => !!(x.what.trim() || x.minutes || x.notes.trim())

/** Sezioni con almeno un dato inserito. */
export function filledSections(e: DayEntry): Set<SectionId> {
  const out = new Set<SectionId>()
  if (e.sleep.score !== null || e.sleep.bedtime || e.sleep.wake) out.add('sleep')
  if (e.workouts.some(hasWorkout)) out.add('workouts')
  const f = e.food
  if (f.water || f.flags.length || f.notes.trim()) out.add('food')
  if (e.brain.some(hasBrain)) out.add('brain')
  if (e.care.length) out.add('care')
  if (e.solidarity.some(hasSolidarity)) out.add('solidarity')
  if (e.mood || e.text.trim() || e.gratitude.some((g) => g.trim()) || e.tags.length) out.add('journal')
  return out
}

export const isEmptyEntry = (e: DayEntry) => filledSections(e).size === 0 && e.weight === null && e.steps === null

/** Copia da salvare: senza righe lasciate vuote negli elenchi. */
export function compactEntry(e: DayEntry): DayEntry {
  return JSON.parse(
    JSON.stringify({
      ...e,
      workouts: e.workouts.filter(hasWorkout),
      brain: e.brain.filter(hasBrain),
      solidarity: e.solidarity.filter(hasSolidarity),
    }),
  ) as DayEntry
}

// ---- Sonno --------------------------------------------------------------------

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
export const fmtClock = (min: number) => {
  const m = ((Math.round(min) % 1440) + 1440) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

/** Minuti di sonno tra l'ora della nanna e la sveglia; se la sveglia è «prima» si è passata la mezzanotte. */
export function sleepMinutes(s: Pick<SleepLog, 'bedtime' | 'wake'>): number | null {
  if (!s.bedtime || !s.wake) return null
  let d = toMin(s.wake) - toMin(s.bedtime)
  if (d <= 0) d += 1440
  return d
}

export function fmtDuration(min: number | null): string {
  if (min === null) return '—'
  const h = Math.floor(min / 60)
  const m = Math.round(min % 60)
  return m ? `${h}h ${String(m).padStart(2, '0')}` : `${h}h`
}

/**
 * Ora media «a cavallo della mezzanotte»: 23:30 e 00:30 danno 00:00, non 12:00.
 * Gli orari sono riportati in un intervallo di 24 ore centrato su `pivot` (in minuti) prima della media.
 */
export function averageClock(times: string[], pivot: number): string | null {
  if (!times.length) return null
  const shifted = times.map((t) => {
    let m = toMin(t)
    if (m < pivot - 720) m += 1440
    if (m >= pivot + 720) m -= 1440
    return m
  })
  return fmtClock(shifted.reduce((a, b) => a + b, 0) / shifted.length)
}

export function sleepLabel(score: number | null): string {
  if (score === null) return ''
  if (score >= 85) return 'Ottimo'
  if (score >= 70) return 'Buono'
  if (score >= 50) return 'Discreto'
  return 'Scarso'
}

// ---- Andamento ------------------------------------------------------------------

const avg = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null)
const sum = (v: number[]) => v.reduce((a, b) => a + b, 0)

/** Peso con la virgola e al massimo un decimale («62,4 kg»). */
export const fmtWeight = (kg: number | null, unit = true) => (kg === null ? '—' : `${(Math.round(kg * 10) / 10).toFixed(1).replace('.', ',')}${unit ? ' kg' : ''}`)

export interface PeriodSummary {
  days: number
  /** Giorni con almeno un dato. */
  logged: number
  mood: number | null
  sleepScore: number | null
  sleepMinutes: number | null
  bedtime: string | null
  wake: string | null
  workoutDays: number
  workoutMinutes: number
  workoutsByType: { type: string; count: number; minutes: number }[]
  /** Giorni con l'alimentazione registrata. */
  foodDays: number
  water: number | null
  flagDays: Record<string, number>
  brainDays: number
  brainMinutes: number
  brainByCategory: { category: string; count: number; minutes: number }[]
  brainTitles: { category: string; title: string; minutes: number; days: number }[]
  careDays: number
  careByItem: { item: string; days: number }[]
  solidarityCount: number
  solidarityMinutes: number
  solidarityByWhat: { what: string; count: number; minutes: number }[]
  /** Pesate nel periodo, dalla più vecchia. */
  weights: { date: IsoDay; kg: number }[]
  /** Giorni con i passi segnati, dal più vecchio. */
  steps: { date: IsoDay; steps: number }[]
  /** Media dei passi nei giorni in cui sono segnati. */
  stepsAvg: number | null
}

/** Riepilogo del periodo `from`–`to` (inclusi). */
export function summarize(get: (d: IsoDay) => DayEntry | null, from: IsoDay, to: IsoDay): PeriodSummary {
  const list = dayRange(from, to)
    .map(get)
    .filter((e): e is DayEntry => !!e)
  const sleeps = list.map((e) => e.sleep)
  const workouts = list.flatMap((e) => e.workouts.filter(hasWorkout))
  const brain = list.flatMap((e) => e.brain.filter(hasBrain).map((b) => ({ ...b, date: e.date })))
  const solidarity = list.flatMap((e) => e.solidarity.filter(hasSolidarity))
  const steps = list
    .filter((e) => e.steps !== null)
    .map((e) => ({ date: e.date, steps: e.steps! }))
    .sort((a, b) => a.date.localeCompare(b.date))

  const byType = new Map<string, { type: string; count: number; minutes: number }>()
  for (const w of workouts) {
    const k = w.type.trim() || 'Allenamento'
    const x = byType.get(k.toLowerCase()) ?? { type: k, count: 0, minutes: 0 }
    x.count++
    x.minutes += w.minutes ?? 0
    byType.set(k.toLowerCase(), x)
  }
  const titles = new Map<string, { category: string; title: string; minutes: number; days: Set<IsoDay> }>()
  const byCategory = new Map<string, { category: string; count: number; minutes: number }>()
  for (const b of brain) {
    const cat = b.category.trim() || 'Altro'
    const c = byCategory.get(cat.toLowerCase()) ?? { category: cat, count: 0, minutes: 0 }
    c.count++
    c.minutes += b.minutes ?? 0
    byCategory.set(cat.toLowerCase(), c)
    const t = b.title.trim()
    if (!t) continue
    const key = `${cat.toLowerCase()}|${t.toLowerCase()}`
    const x = titles.get(key) ?? { category: cat, title: t, minutes: 0, days: new Set<IsoDay>() }
    x.minutes += b.minutes ?? 0
    x.days.add(b.date)
    titles.set(key, x)
  }
  const byItem = new Map<string, { item: string; days: number }>()
  for (const e of list) {
    for (const item of e.care) {
      const x = byItem.get(item.toLowerCase()) ?? { item, days: 0 }
      x.days++
      byItem.set(item.toLowerCase(), x)
    }
  }
  const byWhat = new Map<string, { what: string; count: number; minutes: number }>()
  for (const s of solidarity) {
    const k = s.what.trim() || 'Altro'
    const x = byWhat.get(k.toLowerCase()) ?? { what: k, count: 0, minutes: 0 }
    x.count++
    x.minutes += s.minutes ?? 0
    byWhat.set(k.toLowerCase(), x)
  }
  const flagDays: Record<string, number> = {}
  for (const e of list) for (const f of e.food.flags) flagDays[f] = (flagDays[f] ?? 0) + 1

  return {
    days: daysBetween(from, to) + 1,
    logged: list.filter((e) => !isEmptyEntry(e)).length,
    mood: avg(list.map((e) => e.mood).filter((m): m is Mood => !!m)),
    sleepScore: avg(sleeps.map((s) => s.score).filter((s): s is number => s !== null)),
    sleepMinutes: avg(sleeps.map(sleepMinutes).filter((m): m is number => m !== null)),
    bedtime: averageClock(sleeps.map((s) => s.bedtime).filter((t): t is string => !!t), 0),
    wake: averageClock(sleeps.map((s) => s.wake).filter((t): t is string => !!t), 7 * 60),
    workoutDays: list.filter((e) => e.workouts.some(hasWorkout)).length,
    workoutMinutes: sum(workouts.map((w) => w.minutes ?? 0)),
    workoutsByType: [...byType.values()].sort((a, b) => b.count - a.count || b.minutes - a.minutes),
    foodDays: list.filter((e) => filledSections(e).has('food')).length,
    water: avg(list.map((e) => e.food.water).filter((w): w is number => w !== null && w > 0)),
    flagDays,
    brainDays: list.filter((e) => e.brain.some(hasBrain)).length,
    brainMinutes: sum(brain.map((b) => b.minutes ?? 0)),
    brainByCategory: [...byCategory.values()].sort((a, b) => b.minutes - a.minutes || b.count - a.count),
    brainTitles: [...titles.values()].map((t) => ({ category: t.category, title: t.title, minutes: t.minutes, days: t.days.size })).sort((a, b) => b.days - a.days || b.minutes - a.minutes),
    careDays: list.filter((e) => e.care.length).length,
    careByItem: [...byItem.values()].sort((a, b) => b.days - a.days),
    solidarityCount: solidarity.length,
    solidarityMinutes: sum(solidarity.map((s) => s.minutes ?? 0)),
    solidarityByWhat: [...byWhat.values()].sort((a, b) => b.count - a.count),
    weights: list
      .filter((e) => e.weight !== null)
      .map((e) => ({ date: e.date, kg: e.weight! }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    steps,
    stepsAvg: avg(steps.map((x) => x.steps)),
  }
}

/** Giorni trascorsi dall'ultima pagina (fino a `today` incluso) che soddisfa `test`; null se mai negli ultimi `max` giorni. */
export function daysSinceLast(get: (d: IsoDay) => DayEntry | null, test: (e: DayEntry) => boolean, today: IsoDay, max = 365): number | null {
  for (let i = 0; i <= max; i++) {
    const e = get(addDaysTo(today, -i))
    if (e && test(e)) return i
  }
  return null
}

/** Valori recenti (più usati per primi) per i suggerimenti dei campi di testo. */
export function recentValues(entries: DayEntry[], pick: (e: DayEntry) => string[], limit = 12): string[] {
  const count = new Map<string, { v: string; n: number; last: IsoDay }>()
  for (const e of entries) {
    for (const raw of pick(e)) {
      const v = raw.trim()
      if (!v) continue
      const x = count.get(v.toLowerCase()) ?? { v, n: 0, last: e.date }
      x.n++
      // Si propone la grafia usata più di recente.
      if (e.date > x.last) {
        x.last = e.date
        x.v = v
      }
      count.set(v.toLowerCase(), x)
    }
  }
  return [...count.values()].sort((a, b) => b.last.localeCompare(a.last) || b.n - a.n).slice(0, limit).map((x) => x.v)
}
