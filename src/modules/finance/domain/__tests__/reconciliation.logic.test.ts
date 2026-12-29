/**
 * Test della logica di confronto: abbinamento globale, gruppi, importi diversi, periodi coperti,
 * identità delle righe, descrizioni simili, proposte e invarianti (con casi casuali riproducibili).
 */
import { describe, expect, it } from 'vitest'
import {
  NEAR_DAYS,
  accountCoverage,
  daysBetween,
  descriptionsMatch,
  itemKey,
  mergeInterestRows,
  parseStatementRows,
  reconcileStatements,
  statementKey,
  suggestEntry,
  type ReconciliationItem,
  type StatementRow,
} from '../reconciliation.js'
import type { Operation } from '../types.js'

let n = 0
type OpInput = Partial<Operation> & Pick<Operation, 'kind' | 'date' | 'amount'> & { toAccount?: string; expenseType?: string }
function op(partial: OpInput): Operation {
  n++
  const base = { id: `L-${n}`, account: 'Revolut', category: 'Cibo', subcategory: '', description: '', currency: 'EUR', extra: {}, source: { sheet: 'Uscite' as const, row: n + 1 } }
  if (partial.kind === 'transfer') return { ...base, toAccount: 'Conto', toCurrency: 'EUR', toAmount: partial.amount, ...partial } as Operation
  if (partial.kind === 'expense') return { ...base, expenseType: 'necessary', ...partial } as Operation
  return { ...base, ...partial } as Operation
}
function row(partial: Partial<StatementRow> & Pick<StatementRow, 'date' | 'amount'>): StatementRow {
  n++
  return { id: `S-${n}`, row: n, provider: 'revolut', kind: 'expense', direction: 'out', account: 'Revolut', currency: 'EUR', description: '', status: 'COMPLETATO', ...partial }
}
const statuses = (items: ReconciliationItem[]) => items.map((i) => i.status)
const d = (day: number, month = 3) => `2026-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`

const REVOLUT_HEADER = ['Tipo', 'Prodotto', 'Data di inizio', 'Data di completamento', 'Descrizione', 'Importo', 'Costo', 'Valuta', 'State', 'Saldo']
const TR_HEADER = ['datetime', 'date', 'account_type', 'category', 'type', 'name', 'amount', 'fee', 'tax', 'currency', 'description', 'transaction_id']
const SAVINGS_HEADER = ['Data', 'Descrizione', 'Entrate', 'Uscite', 'Saldo']
const coffee = ['Pagamento con carta', 'Attuale', '2026-03-10', '2026-03-10', 'Bar', '-1.20', '0', 'EUR', 'COMPLETATO', '1']

// ---------------------------------------------------------------------------
describe('abbinamento uno a uno (stesso importo)', () => {
  it('con più righe che movimenti abbina le date più vicine', () => {
    const ops = [op({ kind: 'expense', date: d(11), amount: 150 }), op({ kind: 'expense', date: d(12), amount: 150 })]
    const rows = [row({ date: d(10), amount: 150 }), row({ date: d(11), amount: 150 }), row({ date: d(12), amount: 150 })]
    const result = reconcileStatements(ops, rows)
    expect(statuses(result)).toEqual(['missing_in_general', 'matched', 'matched'])
    expect(result[0].statements[0].date).toBe(d(10))
  })

  it('con più movimenti che righe sceglie quello della stessa data', () => {
    const ops = [op({ kind: 'expense', date: d(8), amount: 150 }), op({ kind: 'expense', date: d(10), amount: 150 }), op({ kind: 'expense', date: d(13), amount: 150 })]
    const result = reconcileStatements(ops, [row({ date: d(10), amount: 150 })])
    // Gli altri due cadono nei giorni di margine, fuori dal periodo coperto: non vengono segnalati.
    expect(result.map((i) => [i.status, i.sides[0].op.date])).toEqual([['matched', d(10)]])
  })

  it('a parità di scarto di date sceglie la descrizione simile', () => {
    const ops = [op({ kind: 'expense', date: d(9), amount: 999, description: 'Spotify' }), op({ kind: 'expense', date: d(11), amount: 999, description: 'Netflix' })]
    const [item] = reconcileStatements(ops, [row({ date: d(10), amount: 999, description: 'NETFLIX.COM' })])
    expect(item).toMatchObject({ status: 'date_mismatch', dateDifference: -1 })
    expect(item.sides[0].op.description).toBe('Netflix')
  })

  it('ignora le voci di un saveback (assenti dagli estratti)', () => {
    const ops = [
      op({ kind: 'expense', date: d(10), amount: 150 }),
      op({ kind: 'income', id: 'Entrate:m-sb-abc-in', date: d(10), amount: 500, category: 'Saveback' }),
      op({ kind: 'expense', id: 'Uscite:m-sb-abc', date: d(10), amount: 500, expenseType: 'investment' }),
    ]
    expect(statuses(reconcileStatements(ops, [row({ date: d(9), amount: 80 }), row({ date: d(10), amount: 150 }), row({ date: d(11), amount: 90 })])))
      .toEqual(['missing_in_general', 'missing_in_general', 'matched'])
  })

  it('non abbina versi o valute diversi', () => {
    const ops = [op({ kind: 'income', date: d(10), amount: 150 }), op({ kind: 'expense', date: d(10), amount: 150, currency: 'USD' })]
    expect(statuses(reconcileStatements(ops, [row({ date: d(10), amount: 150 })]))).toEqual(['missing_in_general', 'missing_in_statement', 'missing_in_statement'])
  })

  it('risolve separatamente gruppi di importi diversi', () => {
    const ops = [op({ kind: 'expense', date: d(10), amount: 100 }), op({ kind: 'expense', date: d(12), amount: 200 })]
    const rows = [row({ date: d(11), amount: 200 }), row({ date: d(10), amount: 100 })]
    expect(reconcileStatements(ops, rows).map((i) => [i.status, i.statements[0].amount, i.dateDifference])).toEqual([
      ['date_mismatch', 200, -1],
      ['matched', 100, undefined],
    ])
  })

  it(`accetta uno scarto di ${NEAR_DAYS} giorni, non di più`, () => {
    const at = (days: number) => reconcileStatements([op({ kind: 'expense', date: d(10 - days), amount: 150 })], [row({ date: d(10), amount: 150 })])
    expect(at(NEAR_DAYS)[0]).toMatchObject({ status: 'date_mismatch', dateDifference: NEAR_DAYS })
    expect(statuses(at(NEAR_DAYS + 1))).toEqual(['missing_in_general'])
  })
})

// ---------------------------------------------------------------------------
describe('gruppi (una voce = somma di più voci)', () => {
  it('accetta movimenti della stessa controparte in giorni diversi e riporta lo scarto maggiore', () => {
    const ops = [op({ kind: 'expense', date: d(9), amount: 600, description: 'Esselunga' }), op({ kind: 'expense', date: d(11), amount: 400, description: 'Esselunga' })]
    const [item] = reconcileStatements(ops, [row({ date: d(10), amount: 1000, description: 'Esselunga' })])
    expect(item).toMatchObject({ status: 'matched_group', dateDifference: 1 })
    expect(item.sides).toHaveLength(2)
  })

  it('rifiuta movimenti incoerenti (giorni e controparti diversi)', () => {
    const ops = [op({ kind: 'expense', date: d(9), amount: 600, description: 'Bar' }), op({ kind: 'expense', date: d(11), amount: 400, description: 'Cinema' })]
    const result = reconcileStatements(ops, [row({ date: d(10), amount: 1000, description: 'Amazon' })])
    expect(statuses(result)).not.toContain('matched_group')
    expect(result.find((i) => i.statements.length)?.status).toBe('missing_in_general')
  })

  it('scomposizioni equivalenti (stessi importi e date) non sono ambigue', () => {
    const ops = [500, 500, 500].map((amount) => op({ kind: 'expense', date: d(10), amount }))
    expect(statuses(reconcileStatements(ops, [row({ date: d(10), amount: 1000 })]))).toEqual(['missing_in_statement', 'matched_group'])
  })

  it('al massimo 5 elementi per gruppo', () => {
    const five = [1, 2, 3, 4, 5].map(() => op({ kind: 'expense', date: d(10), amount: 200 }))
    expect(reconcileStatements(five, [row({ date: d(10), amount: 1000 })])[0]).toMatchObject({ status: 'matched_group' })
    const six = [1, 2, 3, 4, 5, 6].map(() => op({ kind: 'expense', date: d(10), amount: 200 }))
    expect(statuses(reconcileStatements(six, [row({ date: d(10), amount: 1200 })]))).not.toContain('matched_group')
  })

  it('più righe dell’estratto: rifiuta una scomposizione ambigua', () => {
    const rows = [300, 700, 400, 600].map((amount) => row({ date: d(10), amount }))
    const result = reconcileStatements([op({ kind: 'expense', date: d(10), amount: 1000 })], rows)
    expect(statuses(result)).not.toContain('matched_group')
    expect(statuses(result).filter((s) => s === 'missing_in_general')).toHaveLength(4)
  })

  it('più righe dell’estratto della stessa controparte in giorni diversi', () => {
    const rows = [row({ date: d(8), amount: 150, description: 'Bar Roma' }), row({ date: d(11), amount: 300, description: 'Bar Roma' })]
    const [item] = reconcileStatements([op({ kind: 'expense', date: d(10), amount: 450, description: 'Caffè settimana' })], rows)
    expect(item).toMatchObject({ status: 'matched_group', dateDifference: -2 })
    expect(item.statements).toHaveLength(2)
  })

  it('non raggruppa movimenti oltre la finestra delle date', () => {
    const ops = [op({ kind: 'expense', date: d(5), amount: 600 }), op({ kind: 'expense', date: d(5), amount: 400 })]
    expect(statuses(reconcileStatements(ops, [row({ date: d(10), amount: 1000 })]))).toEqual(['missing_in_general'])
  })
})

// ---------------------------------------------------------------------------
describe('importo diverso', () => {
  it('solo entro un giorno', () => {
    const near = reconcileStatements([op({ kind: 'expense', date: d(10), amount: 587 })], [row({ date: d(11), amount: 597 })])
    expect(near[0]).toMatchObject({ status: 'amount_mismatch', amountDifference: 10, dateDifference: 1 })
    const far = reconcileStatements([op({ kind: 'expense', date: d(10), amount: 587 })], [row({ date: d(12), amount: 597 })])
    expect(statuses(far)).not.toContain('amount_mismatch')
  })

  it('stessa controparte: fino a metà dell’importo maggiore', () => {
    const at = (amount: number) => reconcileStatements([op({ kind: 'expense', date: d(10), amount, description: 'Esselunga' })], [row({ date: d(10), amount: 1000, description: 'Esselunga' })])
    expect(at(1500)[0]).toMatchObject({ status: 'amount_mismatch', amountDifference: -500 })
    expect(statuses(at(2100))).toEqual(['missing_in_general', 'missing_in_statement'])
  })

  it('controparti diverse: al più 50 centesimi anche sugli importi grandi', () => {
    const at = (amount: number) => reconcileStatements([op({ kind: 'expense', date: d(10), amount: 10000, description: 'Fornitore A' })], [row({ date: d(10), amount, description: 'Negozio B' })])
    expect(at(10040)[0]).toMatchObject({ status: 'amount_mismatch', amountDifference: 40 })
    expect(statuses(at(10060))).toEqual(['missing_in_general', 'missing_in_statement'])
  })
})

// ---------------------------------------------------------------------------
describe('periodi coperti dagli estratti', () => {
  const gapCase = (secondFrom: number) => {
    const rows = [
      row({ date: d(1, 1), amount: 100, file: 'a.csv' }),
      row({ date: d(10, 1), amount: 100, file: 'a.csv' }),
      row({ date: d(secondFrom, 1), amount: 100, file: 'b.csv' }),
      row({ date: d(31, 1), amount: 100, file: 'b.csv' }),
    ]
    return statuses(reconcileStatements([op({ kind: 'expense', date: d(14, 1), amount: 777 })], rows))
  }

  it('file separati da al più 7 giorni coprono un periodo continuo', () => {
    expect(gapCase(17)).toContain('missing_in_statement')
    expect(gapCase(18)).not.toContain('missing_in_statement')
  })

  it('le righe prima di «since» non si confrontano e non estendono il periodo', () => {
    const result = reconcileStatements([op({ kind: 'expense', date: d(10, 2), amount: 999 })], [row({ date: d(1, 2), amount: 100 }), row({ date: d(1, 3), amount: 200 })], { since: d(15, 2) })
    expect(result.map((i) => [i.status, i.statements[0]?.date])).toEqual([['missing_in_general', d(1, 3)]])
  })

  it('anche le righe duplicate estendono il periodo del loro file', () => {
    const rows = [row({ id: 'x', date: d(1, 1), amount: 100, file: 'a.csv' }), row({ id: 'x', date: d(1, 1), amount: 100, file: 'b.csv' }), row({ date: d(20, 2), amount: 200, file: 'b.csv' })]
    const result = statuses(reconcileStatements([op({ kind: 'expense', date: d(20, 1), amount: 777 })], rows))
    expect(result).toContain('duplicate')
    expect(result).toContain('missing_in_statement')
  })

  it('i movimenti fuori dai periodi coperti risultano «non verificati», mai ignorati in silenzio', () => {
    const rows = [row({ date: d(5), amount: 100, file: 'a.csv' }), row({ date: d(20), amount: 200, file: 'a.csv' })]
    const ops = [
      op({ kind: 'income', date: d(1), amount: 250000, description: 'Stipendio' }), // prima del periodo
      op({ kind: 'income', date: d(3), amount: 250000, description: 'Stipendio' }), // nei giorni di margine
      op({ kind: 'expense', date: d(5), amount: 100 }), // corrisponde
      op({ kind: 'expense', date: d(12), amount: 777 }), // nel periodo: manca nell'estratto
      op({ kind: 'expense', date: d(25), amount: 50 }), // dopo il periodo
      op({ kind: 'expense', date: d(1), amount: 999, account: 'Conto' }), // altro conto, non caricato
    ]
    const items = reconcileStatements(ops, rows)
    expect(statuses(items).sort()).toEqual(['matched', 'missing_in_general', 'missing_in_statement'])
    const [coverage] = accountCoverage(ops, rows, items)
    expect(coverage.periods).toEqual([{ from: d(5), to: d(20) }])
    expect(coverage.unverified.map((l) => [l.op.date, l.amount])).toEqual([[d(1), 250000], [d(3), 250000], [d(25), 50]])
    expect(accountCoverage(ops, rows, items)).toHaveLength(1)
  })

  it('senza file, le righe dello stesso provider formano un solo periodo', () => {
    const rows = [row({ date: d(1, 1), amount: 100 }), row({ date: d(1, 3), amount: 100 })]
    expect(statuses(reconcileStatements([op({ kind: 'expense', date: d(1, 2), amount: 777 })], rows))).toContain('missing_in_statement')
  })

  it('i giorni di margine servono per abbinare, non per segnalare', () => {
    const matched = reconcileStatements([op({ kind: 'expense', date: d(7), amount: 150 })], [row({ date: d(10), amount: 150 })])
    expect(matched[0]).toMatchObject({ status: 'date_mismatch', dateDifference: 3 })
    const unmatched = reconcileStatements([op({ kind: 'expense', date: d(8), amount: 999 })], [row({ date: d(10), amount: 150 })])
    expect(statuses(unmatched)).toEqual(['missing_in_general'])
  })
})

// ---------------------------------------------------------------------------
describe('identità delle righe e duplicati', () => {
  it('Trade Republic: lo stesso ID in due file è un duplicato; nello stesso file è scartato con un avviso', () => {
    const buy = ['', '2026-05-02', 'DEFAULT', 'TRADING', 'BUY', 'MSCI World', '-100', '', '', 'EUR', 'Buy', 't1']
    const a = parseStatementRows([TR_HEADER, buy], 'trade-republic', 'a.csv').records
    const b = parseStatementRows([TR_HEADER, buy], 'trade-republic', 'b.csv').records
    const ops = [op({ kind: 'expense', date: '2026-05-02', amount: 10000, account: 'Trade Republic' })]
    expect(statuses(reconcileStatements(ops, [...a, ...b])).sort()).toEqual(['duplicate', 'matched'])
    const same = parseStatementRows([TR_HEADER, buy, buy], 'trade-republic', 'a.csv')
    expect(same.records).toHaveLength(1)
    expect(same.issues.map((i) => i.code)).toEqual(['duplicate_statement_row'])
  })

  it('senza ID nativo l’identità non dipende dalla posizione nel file', () => {
    const other = ['Pagamento con carta', 'Attuale', '2026-03-09', '2026-03-09', 'Conad', '-5', '0', 'EUR', 'COMPLETATO', '1']
    const idOf = (rows: unknown[][]) => parseStatementRows(rows, 'revolut', 'x.csv').records.find((r) => r.description === 'Bar')!.id
    expect(idOf([REVOLUT_HEADER, other, other, coffee])).toBe(idOf([REVOLUT_HEADER, coffee]))
  })

  it('duplicati tra file contati per occorrenza: 2 caffè in un file e 1 nell’altro', () => {
    const a = parseStatementRows([REVOLUT_HEADER, coffee, coffee], 'revolut', 'a.csv').records
    const b = parseStatementRows([REVOLUT_HEADER, coffee], 'revolut', 'b.csv').records
    const ops = [op({ kind: 'expense', date: d(10), amount: 120 }), op({ kind: 'expense', date: d(10), amount: 120 })]
    expect(statuses(reconcileStatements(ops, [...a, ...b])).sort()).toEqual(['duplicate', 'matched', 'matched'])
  })

  it('chiave degli interessi: conto, valuta, verso, mese e importo, non il provider', () => {
    const interest = (p: Partial<StatementRow>) => row({ date: d(31, 1), amount: 5, kind: 'income', direction: 'in', account: 'Revolut Deposito', interest: true, ...p })
    expect(statementKey(interest({ provider: 'revolut' }))).toBe(statementKey(interest({ provider: 'revolut-savings', date: d(20, 1) })))
    expect(statementKey(interest({}))).not.toBe(statementKey(interest({ amount: 6 })))
    expect(statementKey(interest({}))).not.toBe(statementKey(interest({ direction: 'out' })))
    expect(statementKey(interest({}))).not.toBe(statementKey(interest({ date: d(1, 2) })))
    expect(statementKey(row({ id: 'abc', date: d(1), amount: 5 }))).toBe('revolut|abc')
  })

  it('chiavi dei duplicati e delle voci solo del foglio', () => {
    const s = row({ id: 'k', date: d(1), amount: 5 })
    expect(reconcileStatements([], [s, s, s]).map((i) => i.key)).toEqual(['revolut|k', 'revolut|k|duplicate', 'revolut|k|duplicate|2'])
    const side = { op: op({ kind: 'expense', date: d(1), amount: 5 }), account: 'Revolut', direction: 'out' as const, amount: 5, currency: 'EUR' }
    expect(itemKey({ statements: [], sides: [side] })).toBe(`ledger|${side.op.id}|out`)
  })
})

// ---------------------------------------------------------------------------
describe('descrizioni simili', () => {
  const pairs: [string, string, boolean][] = [
    ['Caffè Roma', 'CAFFE ROMA', true],
    ['Netflix', 'PAYPAL *NETFLIX.COM', true],
    ['Coop', 'Coop Lombardia', true],
    ['Amazon', 'Amazon Prime', true],
    ['Esselunga', 'ESSELUNGA SPA', true],
    ['Netflix 2026', 'Bonifico 2026', false],
    ['Pagamento carta Esselunga', 'Pagamento carta Amazon', false],
    ['A EUR Conto vacanze', 'Da EUR Conto deposito', false],
    ['', 'Netflix', false],
    ['Bar', 'Cinema', false],
  ]
  it.each(pairs)('«%s» e «%s» → %s (in entrambi i versi)', (a, b, expected) => {
    expect(descriptionsMatch(a, b)).toBe(expected)
    expect(descriptionsMatch(b, a)).toBe(expected)
  })
})

// ---------------------------------------------------------------------------
describe('proposte per le voci mancanti', () => {
  const pocket = (account = 'Revolut', toAccount = 'Vacanze', description = 'A EUR Conto vacanze') =>
    op({ kind: 'transfer', date: '2026-01-02', amount: 100, description, account, toAccount })

  it('trasferimento in uscita: verso l’altro lato, con la valuta della riga', () => {
    const s = row({ date: d(1, 2), amount: 200, kind: 'transfer', description: 'A EUR Conto vacanze' })
    expect(suggestEntry(s, [pocket()])).toMatchObject({ kind: 'transfer', account: 'Revolut', toAccount: 'Vacanze', currency: 'EUR' })
  })

  it('trasferimento in entrata: nessuna valuta (l’importo è quello accreditato)', () => {
    const s = row({ date: d(1, 2), amount: 200, kind: 'transfer', direction: 'in', description: 'Da EUR Conto vacanze' })
    const suggestion = suggestEntry(s, [pocket()])
    expect(suggestion).toMatchObject({ account: 'Vacanze', toAccount: 'Revolut' })
    expect(suggestion.currency).toBeUndefined()
  })

  it('trasferimento simile tra altri conti: si usa il lato secondo il verso', () => {
    const history = [pocket('Conto', 'Vacanze', 'Vacanze')]
    expect(suggestEntry(row({ date: d(1, 2), amount: 200, kind: 'transfer', description: 'Vacanze' }), history)).toMatchObject({ account: 'Revolut', toAccount: 'Vacanze' })
    expect(suggestEntry(row({ date: d(1, 2), amount: 200, kind: 'transfer', direction: 'in', description: 'Vacanze' }), history)).toMatchObject({ account: 'Conto', toAccount: 'Revolut' })
  })

  it('mai un trasferimento da un conto a se stesso', () => {
    const history = [pocket('Revolut', 'Revolut', 'Cambio valuta USD')]
    expect(suggestEntry(row({ date: d(1, 2), amount: 200, kind: 'transfer', description: 'Cambio valuta USD' }), history)).toMatchObject({ account: 'Revolut', toAccount: '' })
  })

  it('entrata: categoria dal movimento simile, nessuna tipologia', () => {
    const history = [op({ kind: 'income', date: '2026-01-27', amount: 200000, description: 'Stipendio ACME', category: 'Lavoro' })]
    const suggestion = suggestEntry(row({ date: d(27, 2), amount: 210000, kind: 'income', direction: 'in', description: 'STIPENDIO ACME SRL' }), history)
    expect(suggestion).toMatchObject({ kind: 'income', category: 'Lavoro', currency: 'EUR' })
    expect(suggestion.expenseType).toBeUndefined()
  })

  it('un trasferimento in uscita può diventare un’uscita se così era registrato in passato', () => {
    const history = [op({ kind: 'expense', date: '2026-01-05', amount: 2000, description: 'Ricarica Satispay', category: 'Altro' })]
    expect(suggestEntry(row({ date: d(5, 2), amount: 2000, kind: 'transfer', description: 'Ricarica Satispay' }), history)).toMatchObject({ kind: 'expense', category: 'Altro' })
  })

  it('ricarica Satispay: dal conto bancario, senza valuta', () => {
    const s = row({ provider: 'satispay', account: 'Satispay', date: d(2), amount: 1370, kind: 'transfer', direction: 'in', description: 'Ricarica Satispay · (IT*****70)' })
    const suggestion = suggestEntry(s, [], { bankAccount: 'Conto corrente' })
    expect(suggestion).toMatchObject({ kind: 'transfer', account: 'Conto corrente', toAccount: 'Satispay', description: '' })
    expect(suggestion.currency).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------
describe('tipo diverso (trasferimento registrato come entrata/uscita)', () => {
  it('non si segnala il caso inverso (l’estratto non riconosce i conti propri)', () => {
    const [item] = reconcileStatements([op({ kind: 'transfer', date: d(1), amount: 5000 })], [row({ date: d(1), amount: 5000 })])
    expect(item.status).toBe('matched')
    expect(item.kindMismatch).toBeUndefined()
  })

  it('si segnala anche con data o importo diversi', () => {
    const date = reconcileStatements([op({ kind: 'income', date: d(1), amount: 20000 })], [row({ date: d(2), amount: 20000, kind: 'transfer', direction: 'in' })])
    expect(date[0]).toMatchObject({ status: 'date_mismatch', kindMismatch: true })
    const amount = reconcileStatements([op({ kind: 'expense', date: d(1), amount: 1000 })], [row({ date: d(1), amount: 1020, kind: 'transfer' })])
    expect(amount[0]).toMatchObject({ status: 'amount_mismatch', kindMismatch: true })
  })

  it('non si segnala sui gruppi', () => {
    const ops = [op({ kind: 'expense', date: d(1), amount: 600 }), op({ kind: 'expense', date: d(1), amount: 400 })]
    const [item] = reconcileStatements(ops, [row({ date: d(1), amount: 1000, kind: 'transfer' })])
    expect(item.status).toBe('matched_group')
    expect(item.kindMismatch).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------
describe('lettura: interessi, file di origine, valute e tasse', () => {
  it('interessi aggregati: numero di accrediti e file di origine', () => {
    const interest = (date: string, amount: string) => ['Interessi', 'Deposito', date, date, 'Interessi netti', amount, '0', 'EUR', 'COMPLETATO', '1']
    const { records } = parseStatementRows([REVOLUT_HEADER, interest('2026-04-01', '0.01'), interest('2026-04-02', '0.01'), interest('2026-04-03', '0.01'), coffee], 'revolut', 'r.csv')
    expect(records.find((r) => r.interest)).toMatchObject({ amount: 3, accruals: 3, file: 'r.csv', date: '2026-04-03' })
    expect(records.every((r) => r.file === 'r.csv')).toBe(true)
  })

  it('unione interessi: versi diversi restano separati, una riga sola resta com’è', () => {
    const rows = [
      row({ date: d(5, 4), amount: 5, kind: 'income', direction: 'in', description: 'Interessi' }),
      row({ date: d(6, 4), amount: 2, kind: 'expense', direction: 'out', description: 'Interessi passivi' }),
    ]
    const merged = mergeInterestRows(rows)
    expect(merged).toHaveLength(2)
    expect(merged).toContain(rows[0])
    expect(merged).toContain(rows[1])
  })

  it('estratto depositi: valuta dal simbolo (anche corrotto), EUR in mancanza', () => {
    const currency = (amount: string) => parseStatementRows([SAVINGS_HEADER, ['30 Apr 2026', 'Deposito', amount, '', '']], 'revolut-savings', 'Revolut_dep.csv').records[0]?.currency
    expect(currency('£50.00')).toBe('GBP')
    expect(currency('50,00Â£')).toBe('GBP')
    expect(currency('50,00â‚¬')).toBe('EUR')
    expect(currency('50,00')).toBe('EUR')
  })

  it('Trade Republic: una tassa positiva (rimborso) mantiene il segno', () => {
    const { records } = parseStatementRows([TR_HEADER, ['', '2026-05-31', 'DEFAULT', 'CASH', 'INTEREST_PAYMENT', '', '1.00', '', '0.10', 'EUR', 'Interessi', 't9']], 'trade-republic', 'tr.csv')
    expect(records[0].amount).toBe(110)
  })
})

// ---------------------------------------------------------------------------
describe('proprietà su casi casuali (seme fisso)', () => {
  /** Generatore pseudo-casuale riproducibile (mulberry32). */
  function random(seed: number) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }
  const pick = <T,>(rnd: () => number, list: T[]) => list[Math.floor(rnd() * list.length)]

  /** Massimo numero di coppie uno a uno (forza bruta). */
  function maxPairs(rows: StatementRow[], ops: Operation[]): number {
    const used = new Set<number>()
    const search = (i: number): number => {
      if (i === rows.length) return 0
      let best = search(i + 1)
      ops.forEach((o, j) => {
        if (used.has(j) || o.amount !== rows[i].amount || Math.abs(daysBetween(rows[i].date, o.date)) > NEAR_DAYS) return
        used.add(j)
        best = Math.max(best, 1 + search(i + 1))
        used.delete(j)
      })
      return best
    }
    return search(0)
  }

  function instance(rnd: () => number) {
    const amounts = [100, 200, 300]
    const rows = Array.from({ length: 1 + Math.floor(rnd() * 6) }, () => row({ date: d(1 + Math.floor(rnd() * 12)), amount: pick(rnd, amounts) }))
    const ops = Array.from({ length: Math.floor(rnd() * 7) }, () => op({ kind: 'expense', date: d(1 + Math.floor(rnd() * 12)), amount: pick(rnd, amounts) }))
    return { rows, ops }
  }

  it('l’abbinamento a importo uguale ha sempre il massimo numero di coppie', () => {
    const rnd = random(20261129)
    for (let k = 0; k < 300; k++) {
      const { rows, ops } = instance(rnd)
      const result = reconcileStatements(ops, rows)
      const pairs = result.filter((i) => i.status === 'matched' || i.status === 'date_mismatch').length
      expect(pairs, `caso ${k}`).toBe(maxPairs(rows, ops))
    }
  })

  it('ogni riga compare una volta; ogni movimento al più una volta, e una volta se nel periodo', () => {
    const rnd = random(42)
    for (let k = 0; k < 300; k++) {
      const { rows, ops } = instance(rnd)
      const result = reconcileStatements(ops, rows)
      const rowCount = new Map<StatementRow, number>()
      const opCount = new Map<string, number>()
      for (const item of result) {
        item.statements.forEach((s) => rowCount.set(s, (rowCount.get(s) ?? 0) + 1))
        item.sides.forEach((l) => opCount.set(l.op.id, (opCount.get(l.op.id) ?? 0) + 1))
      }
      for (const r of rows) expect(rowCount.get(r), `caso ${k}`).toBe(1)
      const from = rows.reduce((m, r) => (r.date < m ? r.date : m), rows[0].date)
      const to = rows.reduce((m, r) => (r.date > m ? r.date : m), rows[0].date)
      for (const o of ops) {
        const count = opCount.get(o.id) ?? 0
        expect(count, `caso ${k}`).toBeLessThanOrEqual(1)
        if (o.date >= from && o.date <= to) expect(count, `caso ${k}`).toBe(1)
      }
    }
  })

  it('differenze riportate coerenti con le voci abbinate', () => {
    const rnd = random(7)
    for (let k = 0; k < 300; k++) {
      const { rows, ops } = instance(rnd)
      for (const item of reconcileStatements(ops, rows)) {
        const [s] = item.statements
        const [l] = item.sides
        if (item.status === 'matched') expect(s.date).toBe(l.op.date)
        if (item.status === 'date_mismatch') expect(item.dateDifference).toBe(daysBetween(s.date, l.op.date))
        if (item.status === 'amount_mismatch') expect(item.amountDifference).toBe(s.amount - l.amount)
        if (item.status === 'matched_group') {
          const total = (xs: { amount: number }[]) => xs.reduce((sum, x) => sum + x.amount, 0)
          expect(total(item.statements)).toBe(total(item.sides))
        }
      }
    }
  })
})
