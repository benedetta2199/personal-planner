/** Abitudini ↔ tabelle `habits` e `habit_log` del database. */
import type { Rows, SyncedModuleDef } from '@/core/db/tableSync'
import { legacyCopy } from '@/core/db/legacyCopy'
import { day, int, isObj, str, text, weekdays } from '@/core/db/rowHelpers'
import type { IsoDay } from '@/core/utils/dates'
import type { Habit, HabitFrequency } from './domain'

export interface HabitsData {
  version: 1
  habits: Habit[]
  /** Giorni in cui ogni abitudine è stata rispettata. */
  log: Record<string, IsoDay[]>
}

export const emptyHabits = (): HabitsData => ({ version: 1, habits: [], log: {} })

export function normalizeHabits(raw: unknown): HabitsData | null {
  if (!isObj(raw) || !Array.isArray(raw.habits) || !isObj(raw.log)) return null
  return { version: 1, habits: raw.habits as Habit[], log: raw.log as Record<string, IsoDay[]> }
}

/**
 * Righe da salvare. Ogni riga ha sempre tutte le colonne (gli invii a gruppi lo richiedono) e i valori
 * di riserva sono fissi, così lo stesso stato produce sempre le stesse righe.
 */
export function habitsToRows(s: HabitsData): Rows {
  const ids = new Set(s.habits.map((h) => h.id))
  const firstDay = (id: string) => [...(s.log[id] ?? [])].filter((d) => day(d)).sort()[0] ?? '2000-01-01'
  return {
    habits: s.habits.map((h, i) => ({
      id: h.id,
      position: i,
      name: text(h.name, 200, 'Abitudine'),
      emoji: str(h.emoji),
      color: h.color || '--series-1',
      frequency: h.frequency ?? 'week',
      weekdays: weekdays(h.weekdays),
      target: int(h.target, 1, 1000),
      created_on: day(h.createdAt) ?? firstDay(h.id),
      archived: !!h.archived,
    })),
    habit_log: Object.entries(s.log)
      .filter(([id]) => ids.has(id))
      .flatMap(([id, days]) => [...new Set(days.filter((d) => day(d)))].sort().map((d) => ({ habit_id: id, day: d }))),
  }
}

export function habitsFromRows(rows: Rows): HabitsData {
  const habits: Habit[] = [...(rows.habits ?? [])]
    .sort((a, b) => Number(a.position ?? 0) - Number(b.position ?? 0))
    .map((r) => ({
      id: str(r.id),
      name: str(r.name),
      emoji: str(r.emoji),
      color: str(r.color) || '--series-1',
      weekdays: weekdays(r.weekdays),
      frequency: (r.frequency as HabitFrequency) ?? 'week',
      ...(typeof r.target === 'number' ? { target: r.target } : {}),
      createdAt: str(r.created_on),
      ...(r.archived ? { archived: true } : {}),
    }))
  const log: Record<string, IsoDay[]> = {}
  for (const r of rows.habit_log ?? []) (log[str(r.habit_id)] ??= []).push(str(r.day))
  for (const days of Object.values(log)) days.sort()
  return { version: 1, habits, log }
}

/** Aggiunge abitudini e giorni segnati che mancano, senza toccare quelli già presenti. */
export function mergeHabits(base: HabitsData, extra: HabitsData): HabitsData {
  const known = new Set(base.habits.map((h) => h.id))
  const log: Record<string, IsoDay[]> = { ...base.log }
  for (const [id, days] of Object.entries(extra.log)) log[id] = [...new Set([...(log[id] ?? []), ...days])].sort()
  return { version: 1, habits: [...base.habits, ...extra.habits.filter((h) => !known.has(h.id))], log }
}

export const habitsSync: SyncedModuleDef<HabitsData> = {
  id: 'habits',
  tables: [
    { name: 'habits', key: ['id'] },
    { name: 'habit_log', key: ['habit_id', 'day'] },
  ],
  empty: emptyHabits,
  toRows: habitsToRows,
  fromRows: habitsFromRows,
  normalize: normalizeHabits,
  merge: mergeHabits,
  legacy: legacyCopy('gp.habits.v1', 'habits', normalizeHabits),
}
