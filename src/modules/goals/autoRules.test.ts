import { describe, expect, it } from 'vitest'
import type { FinanceDataset, Operation } from '../finance/domain/types.js'
import { evaluateRule, monthStats, monthsNeeded, normalizeRule, type AutoRule } from './autoRules'

let n = 0
const base = { account: 'Conto', subcategory: '', description: '', currency: 'EUR', extra: {}, source: { sheet: 'Manuale' as const, row: 1 } }
const spend = (date: string, category: string, amount: number): Operation => ({ ...base, id: `e${n++}`, date, category, amount, kind: 'expense', expenseType: 'additional' })
const earn = (date: string, amount: number): Operation => ({ ...base, id: `i${n++}`, date, category: 'Stipendio', amount, kind: 'income' })
const ds = (operations: Operation[]): FinanceDataset => ({ baseCurrency: 'EUR', rates: {}, accounts: [{ name: 'Conto', type: 'liquidity', currency: 'EUR', openingBalance: 0, declared: true }], operations })

const TODAY = '2026-12-13'
const run = (rule: AutoRule, ops: Operation[], today = TODAY) => evaluateRule(rule, monthStats(ds(ops), monthsNeeded(today)), today)

describe('normalizeRule', () => {
  it('scarta regole incomplete', () => {
    expect(normalizeRule({ kind: 'category-cap', category: 'Ristoranti' })).toBeNull()
    expect(normalizeRule({ kind: 'save-min', amount: -5 })).toBeNull()
    expect(normalizeRule({ kind: 'boh' })).toBeNull()
    expect(normalizeRule({ kind: 'category-cap', category: ' Ristoranti ', amount: 20000.4 })).toEqual({ kind: 'category-cap', category: 'Ristoranti', amount: 20000 })
    expect(normalizeRule({ kind: 'save-more' })).toEqual({ kind: 'save-more' })
  })
})

describe('evaluateRule', () => {
  it('tetto su una categoria: mesi chiusi rispettati o no, maiuscole ignorate', () => {
    const e = run({ kind: 'category-cap', category: 'ristoranti', amount: 20000 }, [
      spend('2026-10-05', 'Ristoranti', 15000),
      spend('2026-11-05', 'Ristoranti', 25000),
      spend('2026-11-06', 'Spesa', 90000),
    ])
    const byMonth = Object.fromEntries(e.history.map((h) => [h.month, h.status]))
    expect(byMonth['2026-10']).toBe('met')
    expect(byMonth['2026-11']).toBe('missed')
    expect(byMonth['2026-09']).toBe('no-data')
    expect(e.met).toBe(1)
    expect(e.evaluated).toBe(2)
    expect(e.progress).toBe(0.5)
    expect(e.streak).toBe(0)
  })

  it('mese in corso: superato, a rischio dalla proiezione o in linea', () => {
    const rule: AutoRule = { kind: 'spending-cap', amount: 100000 }
    expect(run(rule, [spend('2026-12-02', 'Spesa', 120000)]).current.status).toBe('missed')
    // 60.000 in 13 giorni → ≈ 143.000 a fine mese.
    const risk = run(rule, [spend('2026-12-02', 'Spesa', 60000)])
    expect(risk.current.status).toBe('at-risk')
    expect(risk.current.projected).toBe(Math.round((60000 / 13) * 31))
    expect(run(rule, [spend('2026-12-02', 'Spesa', 20000)]).current.status).toBe('on-track')
    // Nella prima settimana nessuna proiezione.
    expect(run(rule, [spend('2026-12-02', 'Spesa', 60000)], '2026-12-03').current).toMatchObject({ status: 'on-track', projected: null })
  })

  it('risparmiare più del mese precedente, con la serie di mesi consecutivi', () => {
    const e = run({ kind: 'save-more' }, [
      earn('2026-08-01', 100000),
      earn('2026-09-01', 100000), spend('2026-09-10', 'Spesa', 50000), // 50.000 < 100.000 → no
      earn('2026-10-01', 100000), spend('2026-10-10', 'Spesa', 40000), // 60.000 > 50.000 → sì
      earn('2026-11-01', 100000), spend('2026-11-10', 'Spesa', 30000), // 70.000 > 60.000 → sì
    ])
    const byMonth = Object.fromEntries(e.history.map((h) => [h.month, h]))
    expect(byMonth['2026-08'].status).toBe('no-data') // manca luglio per il confronto
    expect(byMonth['2026-09'].status).toBe('missed')
    expect(byMonth['2026-11']).toMatchObject({ status: 'met', value: 70000, target: 60000 })
    expect(e.streak).toBe(2)
  })

  it('spendere in una categoria meno del mese prima', () => {
    const e = run({ kind: 'category-less', category: 'Svago' }, [spend('2026-10-03', 'Svago', 8000), spend('2026-11-03', 'Svago', 5000), spend('2026-12-03', 'Svago', 6000)])
    expect(e.history.at(-1)).toMatchObject({ month: '2026-11', status: 'met' })
    expect(e.current).toMatchObject({ status: 'missed', value: 6000, target: 5000 })
  })

  it('senza mesi chiusi l\'avanzamento segue il mese in corso', () => {
    const e = run({ kind: 'save-min', amount: 50000 }, [earn('2026-12-01', 200000)])
    expect(e.evaluated).toBe(0)
    expect(e.current.status).toBe('on-track')
    expect(e.progress).toBe(1)
  })
})
