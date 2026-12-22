import { describe, expect, it } from 'vitest'
import type { FinanceDataset, Operation } from '../finance/domain/types.js'
import { detectRecurring, mad, median, niceFloor, niceRound, percentile, robustCv } from './insights'

let n = 0
const base = { account: 'Conto', subcategory: '', currency: 'EUR', extra: {}, source: { sheet: 'Manuale' as const, row: 1 } }
const spend = (date: string, category: string, description: string, amount: number): Operation => ({ ...base, id: `e${n++}`, date, category, description, amount, kind: 'expense', expenseType: 'necessary' })
const ds = (operations: Operation[]): FinanceDataset => ({ baseCurrency: 'EUR', rates: {}, accounts: [], operations })
const MONTHS = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']

describe('statistiche robuste', () => {
  it('mediana, percentili e MAD non si fanno trascinare da un valore anomalo', () => {
    const xs = [100, 110, 90, 105, 95, 1000]
    expect(median(xs)).toBe(102.5)
    expect(percentile([10, 20, 30, 40, 50], 0.4)).toBe(26)
    expect(percentile([], 0.5)).toBe(0)
    expect(mad(xs)).toBe(7.5)
    expect(robustCv([100, 100, 100])).toBe(0)
    expect(robustCv(xs)).toBeLessThan(0.15)
  })

  it('importi tondi', () => {
    expect(niceRound(1234)).toBe(1200) // 12,34 € → passo 1 €
    expect(niceRound(14250)).toBe(14000) // 142,50 € → passo 10 €
    expect(niceRound(8740)).toBe(8500) // 87,40 € → passo 5 €
    expect(niceFloor(9990)).toBe(9500)
    expect(niceRound(123456)).toBe(125000) // passo 50 €
  })
})

describe('spese ricorrenti', () => {
  it('riconosce affitto, bollette e abbonamenti; non la spesa frequente né quella annuale', () => {
    const ops = MONTHS.flatMap((m, i) => [
      spend(`${m}-03`, 'Casa', 'Affitto', 75000),
      spend(`${m}-10`, 'Casa', `Luce e gas ${i}/2026`, [9000, 11000, 10000, 9500, 10500, 12000][i]),
      spend(`${m}-12`, 'Svago', 'Netflix', 1299),
      spend(`${m}-05`, 'Alimentari', 'Supermercato', 6000),
      spend(`${m}-19`, 'Alimentari', 'Supermercato', 7000),
    ])
    ops.push(spend('2026-08-14', 'Trasporti', 'RC auto', 42000))
    const items = detectRecurring(ds(ops), MONTHS)
    expect(items.map((r) => [r.category, r.amount, r.day])).toEqual([
      ['casa', 75000, 3],
      ['casa', 10250, 10],
      ['svago', 1299, 12],
    ])
  })

  it('una voce interrotta da mesi non è più ricorrente', () => {
    const ops = MONTHS.slice(0, 4).map((m) => spend(`${m}-12`, 'Svago', 'Palestra', 4000))
    expect(detectRecurring(ds(ops), MONTHS)).toEqual([])
  })
})
