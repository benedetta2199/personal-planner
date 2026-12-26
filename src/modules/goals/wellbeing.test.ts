import { describe, expect, it } from 'vitest'
import { addDaysTo, dayRange, type IsoDay } from '../../core/utils/dates.js'
import { blankEntry, type DayEntry } from '../agenda/domain/daylog.js'
import { normalizeRule, ruleTitle, type AutoRule } from './autoRules'
import type { Goal } from './domain'
import { applyReview } from './suggest'
import { evaluateHabit, suggestHabits, type HabitRule } from './wellbeing'

// 21 dicembre 2026 è un lunedì; oggi è mercoledì 23.
const TODAY = '2026-12-23'
const day = (date: IsoDay, patch: Partial<DayEntry> = {}, water: number | null = null): DayEntry => ({ ...blankEntry(date), ...patch, food: { ...blankEntry(date).food, water } })
const store = (entries: DayEntry[]) => {
  const map = new Map(entries.map((e) => [e.date, e]))
  return (d: IsoDay) => map.get(d) ?? null
}
const water = (min: number, amount: number): HabitRule => ({ kind: 'habit', metric: 'water', min, amount })
const goal = (id: string, auto: AutoRule, createdAt = '2026-11-01T10:00:00Z'): Goal => ({ id, title: id, area: 'salute', milestones: [], manualProgress: 0, status: 'active', auto, createdAt })
/** Settimana dal lunedì `monday`: i primi `good` giorni con `hi` bicchieri, gli altri con `lo`. */
const week = (monday: IsoDay, good: number, hi = 8, lo = 5, patch: (i: number) => Partial<DayEntry> = () => ({})) =>
  dayRange(monday, addDaysTo(monday, 6)).map((d, i) => day(d, patch(i), i < good ? hi : lo))

describe('regole di benessere', () => {
  it('normalizzazione e titoli', () => {
    expect(normalizeRule({ kind: 'habit', metric: 'steps', min: 8000, amount: 5 })).toEqual({ kind: 'habit', metric: 'steps', min: 8000, amount: 5 })
    expect(normalizeRule({ kind: 'habit', metric: 'steps', min: 8000, amount: 8 })).toBeNull()
    expect(normalizeRule({ kind: 'habit', metric: 'boh', min: 1, amount: 3 })).toBeNull()
    expect(normalizeRule({ kind: 'habit', metric: 'water', amount: 3 })).toBeNull()
    const money = (c: number) => `${c} c`
    expect(ruleTitle({ kind: 'habit', metric: 'water', min: 8, amount: 5 }, money)).toBe("Almeno 8 bicchieri d'acqua in 5 giorni su 7")
    expect(ruleTitle({ kind: 'habit', metric: 'steps', min: 8000, amount: 4 }, money)).toBe('Almeno 8.000 passi in 4 giorni su 7')
    expect(ruleTitle({ kind: 'habit', metric: 'sleep', min: 450, amount: 5 }, money)).toBe('Dormire almeno 7h 30 in 5 notti su 7')
    expect(ruleTitle({ kind: 'habit', metric: 'workout', min: 1, amount: 3 }, money)).toBe('Allenarsi 3 volte a settimana')
  })
})

describe('verifica settimanale', () => {
  it('settimane chiuse: rispettate, mancate o senza dati; solo da quando esiste l\'obiettivo', () => {
    const get = store([...week('2026-12-14', 5), ...week('2026-12-07', 3)])
    const e = evaluateHabit(water(8, 5), get, TODAY, '2026-11-20')
    const byWeek = Object.fromEntries(e.history.map((h) => [h.month, h]))
    expect(byWeek['2026-12-14']).toMatchObject({ status: 'met', value: 5, target: 5 })
    expect(byWeek['2026-12-07']).toMatchObject({ status: 'missed', value: 3 })
    expect(byWeek['2026-11-30'].status).toBe('no-data')
    expect(e.history[0].month).toBe('2026-11-16') // settimana di creazione
    expect(e.progress).toBe(0.5)
    expect(evaluateHabit(water(8, 5), get, TODAY, '2026-12-15').history.map((h) => h.month)).toEqual(['2026-12-14'])
  })

  it('settimana in corso: giorni che restano e obiettivo fuori portata', () => {
    const get = store([day('2026-12-21', {}, 8), day('2026-12-22', {}, 9)])
    // Lun e mar fatti; restano mer (oggi) → dom: 5 giorni utili.
    expect(evaluateHabit(water(8, 5), get, TODAY).current).toMatchObject({ status: 'on-track', value: 2, remaining: 5 })
    // 7 su 7 con lunedì saltato: non si arriva più.
    const miss = store([day('2026-12-22', {}, 8)])
    expect(evaluateHabit(water(8, 7), miss, TODAY).current).toMatchObject({ status: 'missed', value: 1 })
  })

  it('sonno dagli orari, allenamento anche senza minuti', () => {
    const get = store([
      day('2026-12-14', { sleep: { score: null, bedtime: '23:00', wake: '07:00' }, workouts: [{ id: 'w', type: 'Corsa', minutes: null, intensity: null, notes: '' }] }),
      day('2026-12-15', { sleep: { score: null, bedtime: '01:00', wake: '07:00' } }),
    ])
    const sleep = evaluateHabit({ kind: 'habit', metric: 'sleep', min: 420, amount: 1 }, get, TODAY)
    expect(sleep.history.at(-1)).toMatchObject({ status: 'met', value: 1 })
    const workout = evaluateHabit({ kind: 'habit', metric: 'workout', min: 1, amount: 2 }, get, TODAY)
    expect(workout.history.at(-1)).toMatchObject({ status: 'missed', value: 1 })
  })
})

describe('proposte di benessere', () => {
  // Quattro settimane chiuse (23 nov → 20 dic): 3 giorni su 7 con 8 bicchieri, gli altri con 5;
  // 3 giorni a settimana con 5.000 passi; corsa il lunedì e il giovedì.
  const mondays = ['2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14']
  const patch = (i: number): Partial<DayEntry> => ({
    steps: i < 3 ? 5000 : null,
    workouts: i === 0 || i === 3 ? [{ id: `w${i}`, type: 'Corsa', minutes: 30, intensity: 2, notes: '' }] : [],
  })
  const get = store(mondays.flatMap((m) => week(m, 3, 8, 5, patch)))
  const run = (goals: Goal[] = [], dismissed: Record<string, string> = {}, g = get) => suggestHabits({ get: g, today: TODAY, goals, dismissed })

  it('un giorno in più rispetto all\'abitudine, con il riferimento quando è già alla portata', () => {
    const { suggestions } = run()
    expect(suggestions.map((s) => s.id)).toEqual(['habit:water', 'habit:workout', 'habit:steps'])
    expect(suggestions[0].rule).toEqual({ kind: 'habit', metric: 'water', min: 8, amount: 4, origin: 'suggested', baseline: 3 })
    expect(suggestions[0].reasons.join(' ')).toMatch(/riferimento consigliato/)
    // Passi: 8.000 mai raggiunti → soglia dai propri giorni (5.000), un passo verso il riferimento.
    expect(suggestions[2].rule).toMatchObject({ metric: 'steps', min: 5000, amount: 4 })
    expect(suggestions[2].reasons.join(' ')).toMatch(/passo verso 8\.000 passi/)
    expect(suggestions[1].rule).toMatchObject({ metric: 'workout', min: 1, amount: 3 })
  })

  it('niente proposte senza dati, su sezioni mai usate, già coperte o messe in pausa', () => {
    const ids = (r: ReturnType<typeof run>) => r.suggestions.map((s) => s.id)
    // Sonno mai segnato, lettura mai fatta.
    expect(ids(run())).not.toContain('habit:sleep')
    expect(ids(run())).not.toContain('habit:brain')
    expect(ids(run([goal('a', water(8, 4))]))).not.toContain('habit:water')
    expect(ids(run([], { 'habit:water': '2027-01' }))).not.toContain('habit:water')
    expect(run([], {}, store([day('2026-12-14', {}, 8)])).suggestions).toEqual([])
    // Al massimo 3 obiettivi di benessere attivi.
    const full = [goal('a', { kind: 'habit', metric: 'sleep', min: 420, amount: 5 }), goal('b', { kind: 'habit', metric: 'brain', min: 1, amount: 3 }), goal('c', { kind: 'habit', metric: 'workout', min: 1, amount: 2 })]
    expect(run(full).suggestions).toEqual([])
  })

  it('revisione a settimana chiusa: un giorno in più, uno in meno o consolidato', () => {
    const tight = run([goal('t', water(8, 2))]).reviews[0]
    expect(tight).toMatchObject({ id: 't:2026-12-14', action: 'tighten', from: 2, to: 3, until: '2026-12-21' })
    const next = applyReview(water(8, 2), tight, '2026-12-21', '2026-10-26')
    expect(next).toMatchObject({ amount: 3, revisions: [{ from: '2026-10-26', amount: 2 }, { from: '2026-12-21', amount: 3 }] })
    expect(run([goal('l', water(8, 6))]).reviews[0]).toMatchObject({ action: 'loosen', from: 6, to: 5 })
    const all = store(mondays.flatMap((m) => week(m, 7)))
    expect(run([goal('g', water(8, 7))], {}, all).reviews[0]).toMatchObject({ action: 'graduate' })
    // «Mantieni» vale per la settimana in corso.
    expect(run([goal('t', water(8, 2))], { 't:2026-12-14': '2026-12-21' }).reviews).toEqual([])
  })
})
