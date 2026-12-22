import { describe, expect, it } from 'vitest'
import type { FinanceDataset, Operation } from '../finance/domain/types.js'
import { amountIn, evaluateRule, formatRuleValue, monthStats, monthsNeeded, normalizeRule, reviseRule, type AutoRule } from './autoRules'

let n = 0
const base = { account: 'Conto', subcategory: '', description: '', currency: 'EUR', extra: {}, source: { sheet: 'Manuale' as const, row: 1 } }
const spend = (date: string, category: string, amount: number, description = '', expenseType: 'necessary' | 'additional' = 'additional'): Operation => ({ ...base, id: `e${n++}`, date, category, description, amount, kind: 'expense', expenseType })
const earn = (date: string, amount: number): Operation => ({ ...base, id: `i${n++}`, date, category: 'Stipendio', amount, kind: 'income' })
const ds = (operations: Operation[]): FinanceDataset => ({
  baseCurrency: 'EUR',
  rates: {},
  accounts: [{ name: 'Conto', type: 'liquidity', currency: 'EUR', openingBalance: 0, declared: true }],
  operations: [...operations].sort((a, b) => a.date.localeCompare(b.date)),
})

const TODAY = '2026-12-13'
/** Un movimento recente: i mesi chiusi risultano registrati fino in fondo. */
const fresh = spend('2026-12-01', 'Varie', 1)
const run = (rule: AutoRule, ops: Operation[], today = TODAY, since?: string) => evaluateRule(rule, monthStats(ds(ops), monthsNeeded(today), today), today, { since })
const money = (c: number) => `${c / 100} €`

describe('normalizeRule', () => {
  it('scarta regole incomplete', () => {
    expect(normalizeRule({ kind: 'category-cap', category: 'Ristoranti' })).toBeNull()
    expect(normalizeRule({ kind: 'save-min', amount: -5 })).toBeNull()
    expect(normalizeRule({ kind: 'boh' })).toBeNull()
    expect(normalizeRule({ kind: 'category-cap', category: ' Ristoranti ', amount: 20000.4 })).toEqual({ kind: 'category-cap', category: 'Ristoranti', amount: 20000 })
    expect(normalizeRule({ kind: 'save-more' })).toEqual({ kind: 'save-more' })
  })

  it('nuove regole e metadati conservati', () => {
    expect(normalizeRule({ kind: 'save-rate', amount: 0 })).toEqual({ kind: 'save-rate', amount: 0 })
    expect(normalizeRule({ kind: 'save-rate', amount: 120 })).toBeNull()
    expect(normalizeRule({ kind: 'category-count', category: 'Bar', amount: 6 })).toEqual({ kind: 'category-count', category: 'Bar', amount: 6 })
    expect(normalizeRule({ kind: 'liquidity-target', amount: 600000, origin: 'suggested', baseline: 200000 })).toEqual({ kind: 'liquidity-target', amount: 600000, origin: 'suggested', baseline: 200000 })
    expect(normalizeRule({ kind: 'spending-cap', amount: 100, graduated: true, revisions: [{ from: '2026-11', amount: 100 }, { from: 'x', amount: 5 }, { from: '2026-09', amount: 120 }] })).toEqual({
      kind: 'spending-cap', amount: 100, graduated: true, revisions: [{ from: '2026-09', amount: 120 }, { from: '2026-11', amount: 100 }],
    })
  })
})

describe('soglie nel tempo', () => {
  it('cambiare l\'importo non riscrive i mesi passati', () => {
    const old: AutoRule = { kind: 'category-cap', category: 'Svago', amount: 20000, origin: 'suggested', baseline: 25000 }
    const next = reviseRule(old, { kind: 'category-cap', category: 'Svago', amount: 15000 }, '2026-12', '2026-09')
    expect(next).toMatchObject({ amount: 15000, origin: 'suggested', baseline: 25000, revisions: [{ from: '2026-09', amount: 20000 }, { from: '2026-12', amount: 15000 }] })
    expect(amountIn(next, '2026-10')).toBe(20000)
    expect(amountIn(next, '2026-12')).toBe(15000)
    // Stesso mese di creazione: nessuno storico da conservare.
    expect(reviseRule(old, { ...old, amount: 15000 }, '2026-12', '2026-12').revisions).toBeUndefined()
    // Altra categoria: obiettivo nuovo.
    expect(reviseRule(old, { kind: 'category-cap', category: 'Bar', amount: 15000 }, '2026-12', '2026-09')).toEqual({ kind: 'category-cap', category: 'Bar', amount: 15000 })
  })

  it('lo storico usa la soglia di ciascun mese', () => {
    const rule: AutoRule = { kind: 'category-cap', category: 'Svago', amount: 10000, revisions: [{ from: '2026-10', amount: 20000 }, { from: '2026-11', amount: 10000 }] }
    const e = run(rule, [spend('2026-10-05', 'Svago', 15000), spend('2026-11-05', 'Svago', 15000), fresh], TODAY, '2026-10')
    expect(e.history.map((h) => [h.month, h.status, h.target])).toEqual([['2026-10', 'met', 20000], ['2026-11', 'missed', 10000]])
  })
})

describe('evaluateRule', () => {
  it('tetto su una categoria: mesi chiusi rispettati o no, maiuscole ignorate', () => {
    const e = run({ kind: 'category-cap', category: 'ristoranti', amount: 20000 }, [
      spend('2026-10-05', 'Ristoranti', 15000),
      spend('2026-11-05', 'Ristoranti', 25000),
      spend('2026-11-06', 'Spesa', 90000),
      fresh,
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

  it('valuta solo da quando esiste l\'obiettivo', () => {
    const e = run({ kind: 'category-cap', category: 'Svago', amount: 20000 }, [spend('2026-10-05', 'Svago', 50000), spend('2026-11-05', 'Svago', 5000), fresh], TODAY, '2026-11')
    expect(e.history.map((h) => h.month)).toEqual(['2026-11'])
    expect(e.progress).toBe(1)
  })

  it('un mese non registrato fino in fondo non si valuta', () => {
    // Ultimo movimento il 5 novembre: novembre sembra virtuoso solo perché mancano i dati.
    const e = run({ kind: 'category-cap', category: 'Svago', amount: 20000 }, [spend('2026-10-28', 'Svago', 5000), spend('2026-11-05', 'Svago', 5000)])
    expect(e.history.at(-1)).toMatchObject({ month: '2026-11', status: 'no-data' })
    expect(e.history.at(-2)).toMatchObject({ month: '2026-10', status: 'met' })
  })

  it('mese in corso: superato, a rischio dalla proiezione o in linea', () => {
    const rule: AutoRule = { kind: 'spending-cap', amount: 100000 }
    expect(run(rule, [spend('2026-12-02', 'Spesa', 120000)]).current.status).toBe('missed')
    // 60.000 in 13 giorni → ≈ 143.000 a fine mese.
    const risk = run(rule, [spend('2026-12-02', 'Spesa', 60000)])
    expect(risk.current.status).toBe('at-risk')
    expect(risk.current.projected).toBe(Math.round((60000 / 13) * 31))
    const ok = run(rule, [spend('2026-12-02', 'Spesa', 20000)])
    expect(ok.current.status).toBe('on-track')
    // Margine settimanale: 80.000 su 19 giorni rimasti (incluso oggi) ≈ 2,7 settimane.
    expect(ok.current.weekly).toBe(Math.round(80000 / (19 / 7)))
    // Nella prima settimana nessuna proiezione.
    expect(run(rule, [spend('2026-12-02', 'Spesa', 60000)], '2026-12-03').current).toMatchObject({ status: 'on-track', projected: null })
  })

  it('le spese ricorrenti non gonfiano la proiezione e quelle attese contano', () => {
    const rent = (m: string) => spend(`${m}-03`, 'Casa', 75000, 'Affitto', 'necessary')
    const bills = (m: string) => spend(`${m}-20`, 'Casa', 10000, 'Luce e gas', 'necessary')
    // La spesa al supermercato cambia ogni mese: non è ricorrente.
    const groceries = [30000, 15000, 42000, 22000, 35000, 18000]
    const history = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'].flatMap((m, i) => [rent(m), bills(m), spend(`${m}-15`, 'Spesa', groceries[i])])
    const rule: AutoRule = { kind: 'spending-cap', amount: 130000 }
    // 10 dicembre: affitto uscito, 10.000 di spesa variabile; bollette ancora da pagare.
    const e = run(rule, [...history, rent('2026-12'), spend('2026-12-08', 'Spesa', 10000)], '2026-12-10')
    // Lineare sarebbe (85.000 / 10) × 31 ≈ 263.500; qui: 85.000 + 10.000 attese + 10.000/10 × 21.
    expect(e.current.projected).toBe(85000 + 10000 + 21000)
    expect(e.current.status).toBe('on-track')
  })

  it('risparmio nel mese in corso: conta lo stipendio atteso anche se non è ancora arrivato', () => {
    const months = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']
    const groceries = [100000, 50000, 130000, 70000, 120000, 60000]
    const history = months.flatMap((m, i) => [earn(`${m}-27`, 200000), spend(`${m}-10`, 'Spesa', groceries[i])])
    const rule: AutoRule = { kind: 'save-min', amount: 50000 }
    const e = run(rule, [...history, spend('2026-12-05', 'Spesa', 40000)], '2026-12-10')
    // Prima risultava «a rischio» fino al 27: risparmio ancora negativo.
    expect(e.current.value).toBe(-40000)
    expect(e.current.status).toBe('on-track')
    expect(e.current.projected).toBe(200000 - Math.round(40000 + (40000 / 10) * 21))
  })

  it('tasso di risparmio, numero di acquisti e fondo di emergenza', () => {
    const ops = [earn('2026-11-01', 200000), spend('2026-11-10', 'Bar', 2000), spend('2026-11-11', 'Bar', 2000), spend('2026-11-12', 'Bar', 2000), spend('2026-11-28', 'Spesa', 44000), fresh]
    const rate = run({ kind: 'save-rate', amount: 70 }, ops)
    expect(rate.history.at(-1)).toMatchObject({ month: '2026-11', status: 'met', value: 7500, target: 7000 })
    expect(formatRuleValue({ kind: 'save-rate', amount: 70 }, 7500, money)).toBe('75%')
    const count = run({ kind: 'category-count', category: 'bar', amount: 2 }, ops)
    expect(count.history.at(-1)).toMatchObject({ status: 'missed', value: 3 })
    const fund = run({ kind: 'liquidity-target', amount: 300000 }, ops)
    expect(fund.history.at(-1)).toMatchObject({ status: 'met', value: 150000 }) // liquidità cresciuta
    expect(fund.progress).toBeCloseTo(149999 / 300000)
  })

  it('risparmiare più del mese precedente, con la serie di mesi consecutivi', () => {
    const e = run({ kind: 'save-more' }, [
      earn('2026-08-01', 100000),
      earn('2026-09-01', 100000), spend('2026-09-10', 'Spesa', 50000), // 50.000 < 100.000 → no
      earn('2026-10-01', 100000), spend('2026-10-10', 'Spesa', 40000), // 60.000 > 50.000 → sì
      earn('2026-11-01', 100000), spend('2026-11-10', 'Spesa', 30000), // 70.000 > 60.000 → sì
      fresh,
    ])
    const byMonth = Object.fromEntries(e.history.map((h) => [h.month, h]))
    expect(byMonth['2026-08'].status).toBe('no-data') // manca luglio per il confronto
    expect(byMonth['2026-09'].status).toBe('missed')
    expect(byMonth['2026-11']).toMatchObject({ status: 'met', value: 70000, target: 60000 })
    expect(e.streak).toBe(2)
  })

  it('spendere in una categoria meno del mese prima', () => {
    const e = run({ kind: 'category-less', category: 'Svago' }, [spend('2026-10-03', 'Svago', 8000), spend('2026-11-03', 'Svago', 5000), spend('2026-11-29', 'Varie', 1), spend('2026-12-03', 'Svago', 6000)])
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
