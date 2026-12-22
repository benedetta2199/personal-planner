import { describe, expect, it } from 'vitest'
import type { FinanceDataset, Operation } from '../finance/domain/types.js'
import { importFinanceSheets } from '../finance/domain'
import { buildDemoSheets } from '../finance/data/demo'
import type { AutoRule } from './autoRules'
import type { Goal } from './domain'
import { applyReview, suggestGoals, type SuggestInput } from './suggest'

let n = 0
const base = { account: 'Conto', subcategory: '', currency: 'EUR', extra: {}, source: { sheet: 'Manuale' as const, row: 1 } }
const spend = (date: string, category: string, description: string, amount: number, expenseType: 'necessary' | 'additional'): Operation => ({ ...base, id: `e${n++}`, date, category, description, amount, kind: 'expense', expenseType })
const earn = (date: string, amount: number): Operation => ({ ...base, id: `i${n++}`, date, category: 'Lavoro', description: 'Stipendio', amount, kind: 'income' })

const TODAY = '2026-12-13'
const MONTHS = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']
const RIST = [30000, 42000, 24000, 45000, 36000, 27000]
const BAR = [14, 18, 10, 16, 12, 15] // acquisti da 15 €
const FOOD = [40000, 44000, 38000, 46000, 42000, 39000]

/**
 * Sei mesi tipici: stipendio 2.000 €, affitto 800 € (fisso), farmacia 50 € (protetta),
 * ristoranti ≈ 330 € in 3 uscite, bar ≈ 14 caffè da 15 €, spesa ≈ 410 € in 4 uscite.
 */
function dataset(opening = 0): FinanceDataset {
  const ops: Operation[] = []
  MONTHS.forEach((m, i) => {
    ops.push(earn(`${m}-27`, 200000))
    ops.push(spend(`${m}-03`, 'Casa', 'Affitto', 80000, 'necessary'))
    ops.push(spend(`${m}-19`, 'Salute', 'Farmacia', 5000, 'necessary'))
    ;[0.5, 0.3, 0.2].forEach((f, j) => ops.push(spend(`${m}-${String(6 + 7 * j).padStart(2, '0')}`, 'Ristoranti', 'Pizzeria', RIST[i] * f, 'additional')))
    for (let d = 1; d <= BAR[i]; d++) ops.push(spend(`${m}-${String(d).padStart(2, '0')}`, 'Bar', 'Caffè', 1500, 'additional'))
    ;[2, 9, 16, 23].forEach((d) => ops.push(spend(`${m}-${String(d).padStart(2, '0')}`, 'Alimentari', 'Supermercato', FOOD[i] / 4, 'necessary')))
  })
  ops.push(spend('2026-12-03', 'Casa', 'Affitto', 80000, 'necessary'), spend('2026-12-05', 'Bar', 'Caffè', 1500, 'additional'))
  return {
    baseCurrency: 'EUR',
    rates: {},
    accounts: [{ name: 'Conto', type: 'liquidity', currency: 'EUR', openingBalance: opening, declared: true }],
    operations: ops.sort((a, b) => a.date.localeCompare(b.date)),
  }
}

const money = (c: number) => `${(c / 100).toFixed(0)} €`
const goal = (id: string, auto: AutoRule, createdAt = '2026-06-01T10:00:00Z', title = id): Goal => ({ id, title, area: 'finanze', milestones: [], manualProgress: 0, status: 'active', auto, createdAt })
const run = (over: Partial<SuggestInput> = {}) => suggestGoals({ ds: dataset(), today: TODAY, goals: [], dismissed: {}, money, ...over })

describe('suggerimenti', () => {
  it('servono almeno 3 mesi completi', () => {
    const ds = dataset()
    ds.operations = ds.operations.filter((o) => o.date >= '2026-10-01')
    const r = suggestGoals({ ds, today: TODAY, goals: [], dismissed: {}, money })
    expect(r.ready).toBe(false)
    expect(r.reason).toMatch(/3 mesi/)
  })

  it('un obiettivo di risparmio coerente + due di categoria, mai su spese fisse o protette', () => {
    const r = run()
    expect(r.ready).toBe(true)
    const rules = r.suggestions.map((s) => s.rule)
    expect(rules[0]).toMatchObject({ kind: 'save-rate', origin: 'suggested', baseline: 11 })
    // Ristoranti: mediana 330 €, 40° percentile 300 € → limite 300 €.
    expect(rules).toContainEqual({ kind: 'category-cap', category: 'Ristoranti', amount: 30000, origin: 'suggested', baseline: 33000 })
    // Bar: 14,5 caffè al mese → al massimo 13.
    expect(rules).toContainEqual({ kind: 'category-count', category: 'Bar', amount: 13, origin: 'suggested', baseline: 15 })
    // Risparmio: mediana 10,75% + (30 € + 22,50 €) / 2.000 € = 13,4%, ma il tetto è il 75° percentile dei mesi (12,9%) → 12%.
    expect(rules[0].kind === 'save-rate' && rules[0].amount).toBe(12)
    const cats = rules.map((x) => ('category' in x ? x.category : null))
    expect(cats).not.toContain('Casa')
    expect(cats).not.toContain('Salute')
    expect(r.suggestions.filter((s) => s.rule.kind !== 'liquidity-target')).toHaveLength(3)
    for (const s of r.suggestions) if (s.rule.kind !== 'liquidity-target') expect(s.feasibility).toBeGreaterThanOrEqual(0.25)
    expect(r.suggestions[1].reasons.join(' ')).toMatch(/mediana/)
  })

  it('fondo di emergenza quando la liquidità copre meno di 3 mesi di spese necessarie', () => {
    const fund = run().suggestions.find((s) => s.rule.kind === 'liquidity-target')
    // Spese necessarie: 800 + 50 + 410 = 1.260 € al mese → 3.780 € → 3.800 €.
    expect(fund?.rule).toMatchObject({ kind: 'liquidity-target', amount: 380000 })
    expect(run({ ds: dataset(1_000_000) }).suggestions.some((s) => s.rule.kind === 'liquidity-target')).toBe(false)
  })

  it('un suggerimento scartato resta in pausa e lascia il posto al successivo', () => {
    const r = run({ dismissed: { 'category-cap:ristoranti': '2027-02' } })
    const cats = r.suggestions.map((s) => ('category' in s.rule ? s.rule.category : null))
    expect(cats).not.toContain('Ristoranti')
    expect(cats).toContain('Alimentari')
    // Pausa finita: torna.
    expect(run({ dismissed: { 'category-cap:ristoranti': '2026-11' } }).suggestions.some((s) => s.id === 'category-cap:ristoranti')).toBe(true)
  })

  it('con 3 obiettivi attivi propone solo una sostituzione nettamente migliore', () => {
    const goals = [
      goal('risparmio', { kind: 'save-rate', amount: 12 }),
      goal('bar', { kind: 'category-count', category: 'Bar', amount: 13, origin: 'suggested' }),
      goal('spesa', { kind: 'category-cap', category: 'Alimentari', amount: 38000, origin: 'suggested', baseline: 41000 }, '2026-12-01T10:00:00Z', 'Spesa'),
    ]
    const r = run({ goals })
    const swaps = r.suggestions.filter((s) => s.rule.kind !== 'liquidity-target')
    expect(swaps).toHaveLength(1)
    expect(swaps[0]).toMatchObject({ id: 'category-cap:ristoranti', replaces: 'spesa' })
  })

  it('i piani di accumulo oltre il risparmio tipico generano un avviso', () => {
    expect(run({ plansMonthly: 50000 }).notes.join(' ')).toMatch(/piani di accumulo/)
    expect(run({ plansMonthly: 10000 }).notes).toEqual([])
  })

  it('funziona sui dati dimostrativi', () => {
    const ds = importFinanceSheets(buildDemoSheets(new Date(2026, 11, 13)), { baseCurrency: 'EUR' }).dataset
    const r = suggestGoals({ ds, today: TODAY, goals: [], dismissed: {}, money })
    expect(r.ready).toBe(true)
    const counted = r.suggestions.filter((s) => s.rule.kind !== 'liquidity-target')
    expect(counted.length).toBeGreaterThan(0)
    expect(counted.length).toBeLessThanOrEqual(3)
    const cats = counted.map((s) => ('category' in s.rule ? s.rule.category.toLowerCase() : s.rule.kind))
    expect(new Set(cats).size).toBe(cats.length)
    expect(cats).not.toContain('casa')
  })
})

describe('revisione a fine mese', () => {
  it('stringe dopo due mesi rispettati con margine', () => {
    const g = goal('r', { kind: 'category-cap', category: 'Ristoranti', amount: 50000, origin: 'suggested', baseline: 33000 })
    const [rev] = run({ goals: [g] }).reviews
    // Ottobre 360 € e novembre 270 € ≤ 450 €: −5% → 475 € → 470 €.
    expect(rev).toMatchObject({ id: 'r:2026-11', goalId: 'r', action: 'tighten', from: 50000, to: 47000 })
    const next = applyReview(g.auto!, rev, '2026-12', '2026-06')
    expect(next).toMatchObject({ amount: 47000, origin: 'suggested', baseline: 33000, revisions: [{ from: '2026-06', amount: 50000 }, { from: '2026-12', amount: 47000 }] })
    // «Mantieni»: non si ripropone questo mese.
    expect(run({ goals: [g], dismissed: { 'r:2026-11': '2026-12' } }).reviews).toEqual([])
  })

  it('allenta dopo due mesi mancati, a metà strada dall\'abitudine', () => {
    const g = goal('r', { kind: 'category-cap', category: 'Ristoranti', amount: 20000 })
    expect(run({ goals: [g] }).reviews[0]).toMatchObject({ action: 'loosen', from: 20000, to: 27000 })
  })

  it('un\'abitudine consolidata diventa un budget silenzioso', () => {
    const g = goal('b', { kind: 'category-count', category: 'Bar', amount: 20, baseline: 30 })
    const [rev] = run({ goals: [g] }).reviews
    expect(rev).toMatchObject({ action: 'graduate' })
    expect(applyReview(g.auto!, rev, '2026-12', '2026-06')).toMatchObject({ graduated: true, amount: 20 })
  })

  it('niente revisioni senza due mesi chiusi dalla creazione', () => {
    const g = goal('r', { kind: 'category-cap', category: 'Ristoranti', amount: 50000 }, '2026-11-20T10:00:00Z')
    expect(run({ goals: [g] }).reviews).toEqual([])
  })
})
