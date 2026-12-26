import { describe, expect, it } from 'vitest'
import type { Row, Rows, SyncedModuleDef } from '@/core/db/tableSync'
import { habitsSync } from '@/modules/habits/sync'
import { goalsSync } from '@/modules/goals/sync'
import { agendaSync } from '@/modules/agenda/store/agendaSync'
import { daySync } from '@/modules/agenda/store/daySync'
import { blankEntry, defaultCategories } from '@/modules/agenda/domain/daylog'

/** Come tornano le righe dal database: con utente, data di modifica e ore in formato «hh:mm:ss». */
function asFromDb(rows: Rows): Rows {
  const out: Rows = {}
  for (const [t, list] of Object.entries(rows)) {
    out[t] = list.map((r): Row => {
      const x: Row = { ...r, user_id: 'u1', updated_at: '2026-12-12T08:00:00+00:00' }
      for (const k of ['sleep_bedtime', 'sleep_wake']) if (typeof x[k] === 'string') x[k] = `${x[k]}:00`
      return x
    })
  }
  return out
}

/** Salvare e rileggere non deve produrre differenze: altrimenti si reinvierebbe tutto a ogni giro. */
function expectStable<S>(def: SyncedModuleDef<S>, state: S) {
  const rows = def.toRows(state)
  const back = def.fromRows(asFromDb(rows))
  expect(def.toRows(back)).toEqual(rows)
  return back
}

describe('Abitudini', () => {
  const s = {
    version: 1 as const,
    habits: [
      { id: 'h1', name: 'Acqua', emoji: '💧', color: '--series-1', weekdays: [5, 1, 3, 3], frequency: 'week' as const, createdAt: '2026-01-01' },
      { id: 'h2', name: 'Palestra', emoji: '💪', color: '--series-2', weekdays: [], frequency: 'month' as const, target: 8, createdAt: '2026-02-01', archived: true },
    ],
    log: { h1: ['2026-03-02', '2026-03-01', '2026-03-01'], fantasma: ['2026-03-01'] },
  }
  it('salva e rilegge senza differenze', () => {
    const back = expectStable(habitsSync, s)
    expect(back.habits[0].weekdays).toEqual([1, 3, 5])
    expect(back.habits[1]).toMatchObject({ target: 8, archived: true })
    expect(back.log).toEqual({ h1: ['2026-03-01', '2026-03-02'] })
  })
  it('non salva il registro di abitudini eliminate', () => {
    expect(habitsSync.toRows(s).habit_log.map((r) => r.habit_id)).toEqual(['h1', 'h1'])
  })
  it('unione: aggiunge abitudini e giorni mancanti, non toglie niente', () => {
    const merged = habitsSync.merge(s, { version: 1, habits: [{ ...s.habits[0], name: 'Altro nome' }, { ...s.habits[0], id: 'h3', name: 'Nuova' }], log: { h1: ['2026-03-05'] } })
    expect(merged.habits.map((h) => h.name)).toEqual(['Acqua', 'Palestra', 'Nuova'])
    expect(merged.log.h1).toEqual(['2026-03-01', '2026-03-02', '2026-03-05'])
  })
})

describe('Obiettivi', () => {
  const s = {
    version: 1 as const,
    goals: [
      {
        id: 'g1', title: 'Correre 10 km', area: 'salute', why: 'Stare bene', description: '', link: 'https://example.com', targetDate: '2027-06-01',
        milestones: [{ id: 'm1', title: '5 km', due: '2027-01-01', done: true }, { id: 'm2', title: '8 km', due: null, done: false }],
        manualProgress: 33.6, status: 'active' as const, createdAt: '2026-11-01T10:00:00.000Z', completedAt: null,
      },
    ],
  }
  it('salva e rilegge senza differenze, tappe in ordine', () => {
    const back = expectStable(goalsSync, s)
    expect(back.goals[0].milestones.map((m) => m.title)).toEqual(['5 km', '8 km'])
    expect(back.goals[0].manualProgress).toBe(34)
    expect(back.goals[0].description).toBeUndefined()
  })
})

describe('Agenda', () => {
  const s = {
    version: 1 as const,
    commitments: [
      { id: 'c1', title: 'Bollo auto', category: 'auto', start: '2026-12-31', repeat: { unit: 'year' as const, every: 1 }, mode: 'fixed' as const, remindDays: 15, createdAt: '2026-10-01T09:00:00.000Z' },
      { id: 'c2', kind: 'event' as const, title: 'Vacanza', category: 'svago', start: '2027-08-01', end: '2027-08-15', repeat: { unit: 'none' as const, every: 1 }, mode: 'fixed' as const, remindDays: 0, createdAt: '2026-10-02T09:00:00.000Z', paused: true },
      { id: 'c3', title: 'Palestra', category: 'salute', start: '2026-12-01', repeat: { unit: 'week' as const, every: 1, weekdays: [1, 4] }, mode: 'fixed' as const, remindDays: 0, notes: 'Portare l\'acqua', createdAt: '2026-10-03T09:00:00.000Z' },
    ],
    completions: [
      { commitmentId: 'c1', due: '2025-12-31', doneOn: '2025-12-20' },
      { commitmentId: 'c1', due: '2025-12-31', doneOn: '2025-12-21' },
      { commitmentId: 'cancellato', due: '2025-01-01', doneOn: '2025-01-01' },
    ],
  }
  it('salva e rilegge senza differenze', () => {
    const back = expectStable(agendaSync, s)
    expect(back.commitments.find((c) => c.id === 'c2')).toMatchObject({ kind: 'event', end: '2027-08-15', paused: true })
    expect(back.commitments.find((c) => c.id === 'c3')).toMatchObject({ notes: 'Portare l\'acqua', repeat: { unit: 'week', every: 1, weekdays: [1, 4] } })
  })
  it('un completamento per scadenza e solo di impegni esistenti', () => {
    expect(agendaSync.toRows(s).commitment_completions).toEqual([{ commitment_id: 'c1', due_on: '2025-12-31', done_on: '2025-12-20' }])
  })
})

describe('Giornata', () => {
  const entry = {
    ...blankEntry('2026-12-10'),
    mood: 4 as const,
    text: 'Bella giornata',
    tags: ['lavoro'],
    sleep: { score: 82, bedtime: '23:30', wake: '07:10' },
    workouts: [{ id: 'w1', type: 'Corsa', minutes: 30, intensity: 2 as const, notes: '' }],
    food: { water: 6, flags: ['veg'], notes: 'Pasta' },
    care: ['Skincare sera'],
    updatedAt: '2026-12-10T21:00:00.000Z',
  }
  const s = { version: 1 as const, entries: { '2026-12-10': entry, '2026-12-11': blankEntry('2026-12-11') }, categories: defaultCategories(), gratitudeFavorites: ['La mia famiglia'] }

  it('salva e rilegge senza differenze; le pagine vuote non si salvano', () => {
    const rows = daySync.toRows(s)
    expect(rows.day_entries.map((r) => r.day)).toEqual(['2026-12-10'])
    const back = expectStable(daySync, s)
    expect(back.gratitudeFavorites).toEqual(['La mia famiglia'])
    expect(back.entries['2026-12-10']).toMatchObject({ mood: 4, text: 'Bella giornata', sleep: { score: 82, bedtime: '23:30', wake: '07:10' }, food: { water: 6, flags: ['veg'], notes: 'Pasta' } })
  })
  it('unione: pagine mancanti o più recenti, categorie nuove', () => {
    const newer = { ...entry, text: 'Versione più recente', updatedAt: '2026-12-11T08:00:00.000Z' }
    const older = { ...blankEntry('2026-12-10'), text: 'Vecchia', updatedAt: '2026-12-01T08:00:00.000Z' }
    const extraCats = { ...defaultCategories(), brain: [...defaultCategories().brain, { name: 'Scacchi', emoji: '♟️' }] }
    const merged = daySync.merge(s, { version: 1, entries: { '2026-12-10': newer, '2026-12-09': older }, categories: extraCats, gratitudeFavorites: ['la mia famiglia', 'Il sole'] })
    expect(merged.entries['2026-12-10'].text).toBe('Versione più recente')
    expect(merged.entries['2026-12-09'].text).toBe('Vecchia')
    expect(merged.categories.brain.some((c) => c.name === 'Scacchi')).toBe(true)
    expect(merged.gratitudeFavorites).toEqual(['La mia famiglia', 'Il sole'])
    expect(daySync.merge(merged, { ...s, entries: { '2026-12-10': older } }).entries['2026-12-10'].text).toBe('Versione più recente')
  })
})
