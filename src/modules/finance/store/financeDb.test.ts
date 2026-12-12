import { describe, expect, it } from 'vitest'
import type { Row, Rows } from '@/core/db/tableSync'
import { applyLedger, defaultLedger, type LedgerState, type Operation } from '../domain'
import { ledgerFromRows, ledgerToRows } from './financeDb'

/** Come tornano le righe dal database: utente, data di modifica, chiavi dei campi JSON in altro ordine. */
function asFromDb(rows: Rows): Rows {
  const reorder = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v as object).reverse()) : v)
  return Object.fromEntries(
    Object.entries(rows).map(([t, list]) => [t, list.map((r): Row => ({ ...r, extra: reorder(r.extra), value: reorder(r.value), user_id: 'u1', updated_at: '2026-12-12T08:00:00+00:00' }))]),
  )
}

function sample(): LedgerState {
  const l = defaultLedger()
  const conto = l.config.accounts[0]
  l.config.defaultAccountId = conto.id
  conto.label = 'Banca'
  conto.openingBalance = 50_000
  conto.openingDate = '2026-01-01'
  const op = (o: Partial<Operation> & { id: string; kind: Operation['kind'] }): Operation =>
    ({ date: '2026-03-01', account: 'Conto', category: '', subcategory: '', description: '', amount: 1000, currency: 'EUR', extra: {}, source: { sheet: 'Manuale', row: 0 }, ...o }) as Operation
  l.entries = [
    op({ id: 'm-1', kind: 'expense', expenseType: 'necessary', category: 'Cibo', subcategory: 'Spesa', description: 'Supermercato', extra: { zeta: '1', alfa: '2' } } as Partial<Operation> & { id: string; kind: 'expense' }),
    op({ id: 'U-2', kind: 'expense', expenseType: 'additional', account: 'Conti', category: 'Divertimento', source: { sheet: 'Uscite', row: 7 } } as Partial<Operation> & { id: string; kind: 'expense' }),
    op({ id: 'm-3', kind: 'income', category: 'Stipendio', subcategory: 'Saltuario', incomeSource: 'Lavoro' } as Partial<Operation> & { id: string; kind: 'income' }),
    op({ id: 'm-4', kind: 'transfer', toAccount: 'Revolut', toCurrency: 'EUR', toAmount: 1000 } as Partial<Operation> & { id: string; kind: 'transfer' }),
    op({ id: 'm-5', kind: 'expense', expenseType: 'additional', category: 'Categoria mai configurata', subcategory: 'Boh' } as Partial<Operation> & { id: string; kind: 'expense' }),
  ]
  l.investments = { 'Investimenti␟MSCI World': { type: 'etf', ticker: 'SWDA.MI', units: 12.5, isin: 'IE00B4L5Y983' } }
  l.plans = [{ id: 'p1', key: 'Investimenti␟MSCI World', amount: 10_000, frequency: 'monthly', account: 'Conto', startDate: '2026-01-01', generatedUntil: '2026-02-28', active: true }]
  l.rates = { USD: 0.92 }
  l.baseCurrency = 'EUR'
  return l
}

describe('registro ↔ tabelle', () => {
  it('salvare e rileggere non produce differenze (anche con le chiavi JSON riordinate)', () => {
    // Il motore confronta le righe per chiave: conta il contenuto di ogni riga, non l'ordine degli elenchi.
    const byKey = (rows: Rows) => Object.fromEntries(Object.entries(rows).map(([t, list]) => [t, Object.fromEntries(list.map((r) => [String(r.id ?? r.currency ?? r.key), r]))]))
    const rows = ledgerToRows(sample())
    expect(byKey(ledgerToRows(ledgerFromRows(asFromDb(rows))))).toEqual(byKey(rows))
  })

  it('i movimenti citano conti e categorie per ID, anche quando usano un alias', () => {
    const s = sample()
    const rows = ledgerToRows(s)
    const ids = new Set(rows.accounts.map((r) => r.id))
    for (const op of rows.operations) expect(ids.has(op.account_id as string)).toBe(true)
    const u2 = rows.operations.find((r) => r.id === 'U-2')!
    expect(u2.account_id).toBe(s.config.accounts[0].id)
    expect(u2.category_id).toBe(s.config.categories.find((c) => c.name === 'Divertimenti')!.id)
    expect(u2.origin).toBe('sheet')
  })

  it('una categoria sconosciuta non si perde: resta nel campo extra e torna com\'era', () => {
    const rows = ledgerToRows(sample())
    const m5 = rows.operations.find((r) => r.id === 'm-5')!
    expect(m5.category_id).toBeNull()
    expect(m5.extra).toMatchObject({ _categoria: 'Categoria mai configurata', _sottocategoria: 'Boh' })
    const back = ledgerFromRows(asFromDb(rows)).entries.find((e) => e.id === 'm-5')!
    expect(back).toMatchObject({ category: 'Categoria mai configurata', subcategory: 'Boh', extra: {} })
  })

  it('stessi calcoli prima e dopo il database', () => {
    const s = sample()
    const back = ledgerFromRows(asFromDb(ledgerToRows(s)))
    const a = applyLedger(null, s)
    const b = applyLedger(null, back)
    const view = (ds: typeof a) => ds.operations.map((o) => [o.id, o.account, o.category, o.subcategory, o.amount]).sort()
    expect(view(b)).toEqual(view(a))
    expect(b.accounts.find((x) => x.name === 'Conto')).toMatchObject({ label: 'Banca' })
    expect(back.config.defaultAccountId).toBe(s.config.defaultAccountId)
    expect(back.investments?.['Investimenti␟MSCI World']).toMatchObject({ ticker: 'SWDA.MI', units: 12.5, isin: 'IE00B4L5Y983' })
    expect(back.plans?.[0]).toMatchObject({ id: 'p1', key: 'Investimenti␟MSCI World', account: 'Conto' })
    expect(back.rates).toEqual({ USD: 0.92 })
  })

  it('un solo conto predefinito e le impostazioni in user_settings', () => {
    const rows = ledgerToRows(sample())
    expect(rows.accounts.filter((r) => r.is_default)).toHaveLength(1)
    expect(rows.user_settings).toEqual([{ key: 'finance.settings', value: { baseCurrency: 'EUR', preset: 1, seeded: true } }])
  })
})
