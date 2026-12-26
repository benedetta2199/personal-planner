/** Giornata (diario e benessere) ↔ tabella `day_entries`; categorie e preferiti della gratitudine in `user_settings`. */
import type { Rows, SyncedModuleDef } from '@/core/db/tableSync'
import { legacyCopy } from '@/core/db/legacyCopy'
import { hhmm, int, isObj, str } from '@/core/db/rowHelpers'
import type { IsoDay } from '@/core/utils/dates'
import { CATEGORY_SECTIONS, defaultCategories, findCategory, isEmptyEntry, normalizeCatalog, normalizeEntry, normalizeSteps, normalizeWeight, type CategoryCatalog, type DayEntry } from '../domain/daylog'

export interface DayData {
  version: 1
  entries: Record<IsoDay, DayEntry>
  /** Categorie (nome + icona) di allenamento, brain, cura di sé e solidarietà. */
  categories: CategoryCatalog
  /** Motivi di gratitudine preferiti (la stellina nel diario), mostrati nel riepilogo del benessere. */
  gratitudeFavorites: string[]
}

const CATEGORIES_KEY = 'journal.categories'
/** I preferiti della gratitudine stanno nella stessa riga delle categorie, sotto questa chiave. */
const FAVORITES_FIELD = 'gratitudeFavorites'

/** Elenco di preferiti valido: testi non vuoti, senza doppioni (maiuscole/minuscole ignorate). */
export function normalizeFavorites(raw: unknown): string[] {
  const out: string[] = []
  if (!Array.isArray(raw)) return out
  for (const v of raw) {
    const t = str(v).trim().slice(0, 200)
    if (t && !out.some((x) => x.toLowerCase() === t.toLowerCase())) out.push(t)
  }
  return out
}
const savedFavorites = (raw: unknown) => normalizeFavorites(isObj(raw) ? raw[FAVORITES_FIELD] : null)

export const emptyDays = (): DayData => ({ version: 1, entries: {}, categories: defaultCategories(), gratitudeFavorites: [] })

/** Pagine complete (anche quelle del vecchio Diario, senza i campi del benessere) e catalogo delle categorie. */
export function normalizeDayData(raw: { entries?: unknown; categories?: unknown; gratitudeFavorites?: unknown }): DayData {
  const entries: Record<IsoDay, DayEntry> = {}
  if (raw.entries && typeof raw.entries === 'object') {
    for (const [date, e] of Object.entries(raw.entries as Record<string, unknown>)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(date) && e && typeof e === 'object') entries[date] = normalizeEntry({ ...(e as object), date })
    }
  }
  return { version: 1, entries, categories: normalizeCatalog(raw.categories, Object.values(entries)), gratitudeFavorites: normalizeFavorites(raw.gratitudeFavorites) }
}

const normalizeDays = (raw: unknown): DayData | null => (isObj(raw) && isObj(raw.entries) ? normalizeDayData(raw) : null)

/** Righe da salvare: una per giorno con almeno un dato, più il catalogo delle categorie. */
export function daysToRows(s: DayData): Rows {
  return {
    day_entries: Object.values(s.entries)
      .filter((e) => !isEmptyEntry(e))
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((e) => ({
        day: e.date,
        mood: int(e.mood, 1, 5),
        body: e.text,
        gratitude: e.gratitude,
        tags: e.tags,
        sleep_score: int(e.sleep.score, 0, 100),
        sleep_bedtime: e.sleep.bedtime || null,
        sleep_wake: e.sleep.wake || null,
        water_glasses: int(e.food.water, 0, 1000),
        food_flags: e.food.flags,
        food_notes: e.food.notes,
        care: e.care,
        workouts: e.workouts,
        brain: e.brain,
        solidarity: e.solidarity,
        weight_kg: normalizeWeight(e.weight),
        steps: normalizeSteps(e.steps),
      })),
    user_settings: [{ key: CATEGORIES_KEY, value: { ...s.categories, [FAVORITES_FIELD]: s.gratitudeFavorites } }],
  }
}

export function daysFromRows(rows: Rows): DayData {
  const entries: Record<IsoDay, DayEntry> = {}
  for (const r of rows.day_entries ?? []) {
    const date = str(r.day)
    entries[date] = normalizeEntry({
      date,
      mood: r.mood,
      text: r.body,
      gratitude: r.gratitude,
      tags: r.tags,
      sleep: { score: r.sleep_score, bedtime: hhmm(r.sleep_bedtime), wake: hhmm(r.sleep_wake) },
      workouts: r.workouts,
      food: { water: r.water_glasses, flags: r.food_flags, notes: r.food_notes },
      brain: r.brain,
      care: r.care,
      solidarity: r.solidarity,
      weight: r.weight_kg,
      steps: r.steps,
      updatedAt: r.updated_at,
    } as unknown as Partial<DayEntry> & { date: IsoDay })
  }
  const saved = (rows.user_settings ?? []).find((r) => r.key === CATEGORIES_KEY)?.value
  return { version: 1, entries, categories: normalizeCatalog(saved, Object.values(entries)), gratitudeFavorites: savedFavorites(saved) }
}

/**
 * Aggiunge le pagine che mancano (o più recenti, a parità di giorno), le categorie e i preferiti nuovi,
 * senza togliere niente.
 */
export function mergeDays(base: DayData, extra: DayData): DayData {
  const entries = { ...base.entries }
  for (const [date, e] of Object.entries(extra.entries)) {
    const have = entries[date]
    if (!have || (e.updatedAt && have.updatedAt && e.updatedAt > have.updatedAt)) entries[date] = e
  }
  const categories = {} as CategoryCatalog
  for (const s of CATEGORY_SECTIONS) {
    const list = [...base.categories[s]]
    for (const c of extra.categories[s]) if (!findCategory(list, c.name)) list.push(c)
    categories[s] = list
  }
  return { version: 1, entries, categories, gratitudeFavorites: normalizeFavorites([...(base.gratitudeFavorites ?? []), ...(extra.gratitudeFavorites ?? [])]) }
}

export const daySync: SyncedModuleDef<DayData> = {
  id: 'journal',
  tables: [
    { name: 'day_entries', key: ['day'], conflict: 'user_id,day' },
    { name: 'user_settings', key: ['key'], conflict: 'user_id,key', filter: { key: CATEGORIES_KEY } },
  ],
  empty: emptyDays,
  toRows: daysToRows,
  fromRows: daysFromRows,
  normalize: normalizeDays,
  merge: mergeDays,
  legacy: legacyCopy('gp.journal.v1', 'journal', normalizeDays),
}
