import { describe, expect, it } from 'vitest'
import { applyLedger, buildMigratedLedger, dedupeConfig, defaultLedger, mergeLedgers, type FinanceDataset, type LedgerState, type Operation } from '..'

const base = { subcategory: '', description: '', currency: 'EUR', extra: {}, amount: 1000 }
function expense(id: string, date: string, account: string, category: string, extra: Partial<Operation> = {}): Operation {
  return { ...base, id, date, account, category, kind: 'expense', expenseType: 'necessary', source: { sheet: 'Uscite', row: 2 }, ...extra } as Operation
}

const sheet: FinanceDataset = {
  baseCurrency: 'EUR',
  rates: { USD: 0.92 },
  accounts: [{ name: 'Conti', type: 'liquidity', currency: 'EUR', openingBalance: 100_000, declared: true, label: 'Banca' }],
  operations: [
    expense('U-a1', '2026-01-05', 'Conti', 'Divertimento', { subcategory: 'Cibo', amount: 1200 }),
    expense('Uscite:m-abc', '2026-01-06', 'Conti', 'Cibo', { amount: 500 }),
    { ...base, id: 'E-b2', date: '2026-01-07', account: 'Banca Nuova', category: 'Consulenze', kind: 'income', source: { sheet: 'Entrate', row: 2 } },
    { ...base, id: 'T-c3', date: '2026-01-08', account: 'Conti', category: '', kind: 'transfer', toAccount: 'Revolut', toCurrency: 'EUR', toAmount: 1000, source: { sheet: 'Transazioni', row: 2 } },
    expense('Uscite:m-gone', '2026-01-09', 'Conti', 'Cibo'),
  ],
}

function localLedger(): LedgerState {
  const l = defaultLedger()
  l.entries = [
    { ...expense('m-abc', '2026-01-06', 'Conto', 'Cibo', { amount: 999 }), source: { sheet: 'Manuale', row: 1 } },
    { ...expense('m-new', '2026-01-10', 'Conto', 'Cibo', { amount: 300 }), source: { sheet: 'Manuale', row: 2 } },
  ]
  l.outbox = { 'm-abc': 'upsert', 'm-new': 'upsert', 'm-gone': 'delete' }
  return l
}

describe('importazione delle finanze dalle versioni precedenti', () => {
  const remoteConfig = defaultLedger()
  const migrated = buildMigratedLedger({
    sheet,
    remote: { config: { config: remoteConfig.config, investments: {}, plans: [], seeded: true, preset: 1 }, updatedAt: '2026-12-01T10:00:00.000Z' },
    local: localLedger(),
    instruments: [{ category: 'Investimenti', subcategory: 'MSCI World', instrument: { ticker: 'SWDA.MI', units: 10 } }],
  })

  it('tutti i movimenti del foglio più le voci locali: la copia locale prevale, le eliminate restano fuori', () => {
    expect(migrated.entries.map((e) => e.id)).toEqual(['U-a1', 'm-abc', 'E-b2', 'T-c3', 'm-new'])
    expect(migrated.entries.find((e) => e.id === 'm-abc')?.amount).toBe(999)
  })
  it('nomi già canonici: alias di conti e categorie risolti', () => {
    const a1 = migrated.entries.find((e) => e.id === 'U-a1')!
    expect(a1.account).toBe('Conto')
    expect(a1.category).toBe('Divertimenti')
  })
  it('conti: dati del foglio Conti sul conto configurato, conti nuovi aggiunti', () => {
    const conto = migrated.config.accounts.find((a) => a.name === 'Conto')!
    expect(conto).toMatchObject({ label: 'Banca', openingBalance: 100_000 })
    expect(migrated.config.accounts.some((a) => a.name === 'Banca Nuova')).toBe(true)
  })
  it('categorie usate dai movimenti aggiunte; valute, strumenti e niente più coda del foglio', () => {
    expect(migrated.config.categories.some((c) => c.kind === 'income' && c.name === 'Consulenze')).toBe(true)
    expect(migrated.rates).toEqual({ USD: 0.92 })
    expect(migrated.investments?.['Investimenti␟MSCI World']).toMatchObject({ ticker: 'SWDA.MI', units: 10 })
    expect(migrated.outbox).toBeUndefined()
    expect(migrated.updatedAt).toBeUndefined()
  })
  it('stesso risultato dei calcoli di prima (foglio + registro locale)', () => {
    const before = applyLedger(sheet, { ...localLedger(), config: remoteConfig.config })
    const after = applyLedger(null, migrated)
    const total = (ds: FinanceDataset) => ds.operations.reduce((n, o) => n + o.amount, 0)
    expect(total(after)).toBe(total(before))
    expect(after.operations).toHaveLength(before.operations.length)
  })
})

describe('configurazione senza doppioni', () => {
  it('unisce conti e categorie con lo stesso nome e rende unici gli ID', () => {
    const cfg = defaultLedger().config
    cfg.accounts.push({ ...cfg.accounts[0], id: cfg.accounts[0].id, name: 'conto', aliases: ['CC'] })
    cfg.categories.push({ ...cfg.categories[0], id: 'altro-id', name: cfg.categories[0].name.toUpperCase(), aliases: ['Svago'], subcategories: [{ id: 'nuova', name: 'Concerti', aliases: [] }] })
    const out = dedupeConfig(cfg)
    expect(out.accounts.filter((a) => a.name.toLowerCase() === 'conto')).toHaveLength(1)
    expect(out.accounts[0].aliases).toContain('CC')
    const first = out.categories.find((c) => c.id === cfg.categories[0].id)!
    expect(out.categories.filter((c) => c.kind === first.kind && c.name.toLowerCase() === first.name.toLowerCase())).toHaveLength(1)
    expect(first.aliases).toContain('Svago')
    expect(first.subcategories.some((s) => s.name === 'Concerti')).toBe(true)
  })
})

describe('unione con un registro locale mai inviato', () => {
  it('aggiunge voci, conti e categorie mancanti senza toccare quelli presenti', () => {
    const db = defaultLedger()
    db.entries = [expense('m-1', '2026-02-01', 'Conto', 'Cibo')]
    const local = defaultLedger()
    local.config.accounts.push({ ...local.config.accounts[0], id: 'x', name: 'Conto Deposito' })
    local.entries = [expense('m-1', '2026-02-01', 'Conto', 'Cibo', { amount: 5 }), expense('m-2', '2026-02-02', 'Conto Deposito', 'Cibo')]
    const merged = mergeLedgers(db, local)
    expect(merged.entries.map((e) => [e.id, e.amount])).toEqual([['m-1', 1000], ['m-2', 1000]])
    expect(merged.config.accounts.some((a) => a.name === 'Conto Deposito')).toBe(true)
  })
})
