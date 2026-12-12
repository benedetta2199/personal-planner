import { describe, expect, it } from 'vitest'
import {
  applyLedger,
  archivableYears,
  computeAccountBalances,
  computeNetWorth,
  defaultLedger,
  groupInvestmentOps,
  planClose,
  planReopen,
  type LedgerState,
  type Operation,
} from '..'

let n = 0
function op(date: string, o: Partial<Operation> & { kind: Operation['kind'] }): Operation {
  return { id: `m-${++n}`, date, account: 'Conto', category: '', subcategory: '', description: '', amount: 1000, currency: 'EUR', extra: {}, source: { sheet: 'Manuale', row: 0 }, ...o } as Operation
}

/** Tre anni di movimenti: spese, entrate, trasferimenti e un piano d'investimento con una vendita. */
function ledger(): LedgerState {
  const l = defaultLedger()
  l.config.accounts.find((a) => a.name === 'Conto')!.openingBalance = 100_000
  l.entries = [
    op('2024-01-10', { kind: 'income', category: 'Stipendio', amount: 200_000 }),
    op('2024-02-01', { kind: 'expense', expenseType: 'necessary', category: 'Cibo', amount: 30_000 } as Partial<Operation> & { kind: 'expense' }),
    op('2024-03-01', { kind: 'transfer', toAccount: 'Revolut', toCurrency: 'EUR', toAmount: 50_000, amount: 50_000 } as Partial<Operation> & { kind: 'transfer' }),
    op('2024-04-01', { kind: 'expense', expenseType: 'investment', category: 'Investimenti', subcategory: 'MSCI World', account: 'Trade Republic', amount: 40_000 } as Partial<Operation> & { kind: 'expense' }),
    op('2024-12-31', { kind: 'expense', expenseType: 'additional', category: 'Regali', account: 'Revolut', amount: 5_000 } as Partial<Operation> & { kind: 'expense' }),
    op('2025-01-01', { kind: 'expense', expenseType: 'necessary', category: 'Cibo', amount: 12_000 } as Partial<Operation> & { kind: 'expense' }),
    op('2025-06-01', { kind: 'income', category: 'Investimenti', subcategory: 'MSCI World', account: 'Trade Republic', amount: 10_000 }),
    op('2026-02-01', { kind: 'income', category: 'Stipendio', amount: 210_000 }),
  ]
  return l
}

const TODAY = '2026-12-12'
const balancesAt = (s: LedgerState, asOf?: string) => Object.fromEntries(computeAccountBalances(applyLedger(null, s), { asOf, useMarketValue: false }).map((b) => [b.account.name, b.balance]))

describe('chiusura di un anno', () => {
  it('si chiudono solo gli anni passati, dal più vecchio', () => {
    const s = ledger()
    expect(archivableYears(s, TODAY)).toEqual([2024, 2025])
    expect(() => planClose(s, 2025, TODAY)).toThrow(/prima il 2024/)
    expect(() => planClose(s, 2026, TODAY)).toThrow(/non è ancora finito/)
  })

  it('archivia i movimenti dell\'anno ma non quelli degli investimenti', () => {
    const { archive, next } = planClose(ledger(), 2024, TODAY)
    expect(archive.operations.map((o) => o.date)).toEqual(['2024-01-10', '2024-02-01', '2024-03-01', '2024-12-31'])
    expect(next.entries.map((o) => o.date)).toEqual(['2024-04-01', '2025-01-01', '2025-06-01', '2026-02-01'])
    expect(archive.summary).toMatchObject({ count: 4, income: 200_000, expenses: 35_000 })
  })

  it('saldi e patrimonio identici da gennaio dell\'anno dopo in poi', () => {
    const s = ledger()
    const { next } = planClose(s, 2024, TODAY)
    for (const asOf of ['2025-01-01', '2025-06-30', '2026-12-31', undefined]) expect(balancesAt(next, asOf)).toEqual(balancesAt(s, asOf))
    const worth = (x: LedgerState) => computeNetWorth(applyLedger(null, x), computeAccountBalances(applyLedger(null, x), { useMarketValue: false })).netWorth
    expect(worth(next)).toBe(worth(s))
  })

  it('il portafoglio non cambia (acquisti e vendite restano)', () => {
    const s = ledger()
    const { next } = planClose(s, 2024, TODAY)
    const positions = (x: LedgerState) => groupInvestmentOps(applyLedger(null, x)).map((g) => [g.key, g.events.map((e) => [e.date, e.kind, e.amount])])
    expect(positions(next)).toEqual(positions(s))
  })

  it('mostrando l\'archivio, i saldi tornano esatti anche negli anni chiusi', () => {
    const s = ledger()
    const { archive, next } = planClose(s, 2024, TODAY)
    const withArchive = applyLedger({ baseCurrency: 'EUR', rates: {}, accounts: [], operations: archive.operations }, next)
    const at = (asOf: string) => Object.fromEntries(computeAccountBalances(withArchive, { asOf, useMarketValue: false }).map((b) => [b.account.name, b.balance]))
    for (const asOf of ['2024-02-15', '2024-12-31', '2025-06-30']) expect(at(asOf)).toEqual(balancesAt(s, asOf))
  })

  it('riaprire riporta il registro com\'era', () => {
    const s = ledger()
    const { archive, next } = planClose(s, 2024, TODAY)
    const reopened = planReopen(next, archive)
    expect(reopened.entries.map((e) => e.id).sort()).toEqual(s.entries.map((e) => e.id).sort())
    expect(reopened.config.accounts).toEqual(s.config.accounts.map((a) => ({ ...a, openingDate: a.openingDate ?? null })))
    for (const asOf of ['2024-02-15', '2025-06-30', undefined]) expect(balancesAt(reopened, asOf)).toEqual(balancesAt(s, asOf))
  })

  it('due anni chiusi in fila e riaperti al contrario', () => {
    const s = ledger()
    const first = planClose(s, 2024, TODAY)
    const second = planClose(first.next, 2025, TODAY)
    expect(second.next.entries.map((o) => o.date)).toEqual(['2024-04-01', '2025-06-01', '2026-02-01'])
    expect(balancesAt(second.next, '2026-12-31')).toEqual(balancesAt(s, '2026-12-31'))
    const back = planReopen(planReopen(second.next, second.archive), first.archive)
    expect(balancesAt(back, '2024-02-15')).toEqual(balancesAt(s, '2024-02-15'))
    expect(back.entries).toHaveLength(s.entries.length)
  })
})
