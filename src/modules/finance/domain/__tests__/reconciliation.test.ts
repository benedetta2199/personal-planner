import { describe, expect, it } from 'vitest'
import { descriptionsMatch, mergeableInterestRows, mergeInterestRows, parseStatementRows, reconcileStatements, suggestAccount, suggestEntry, type StatementRow } from '../reconciliation.js'
import type { Operation } from '../types.js'

const REVOLUT_HEADER = ['Tipo', 'Prodotto', 'Data di inizio', 'Data di completamento', 'Descrizione', 'Importo', 'Costo', 'Valuta', 'State', 'Saldo']

let n = 0
function op(partial: Partial<Operation> & Pick<Operation, 'kind' | 'date' | 'amount'>): Operation {
  n++
  const base = { id: `U-${n}`, account: 'Revolut', category: 'Cibo', subcategory: '', description: '', currency: 'EUR', extra: {}, source: { sheet: 'Uscite' as const, row: n + 1 } }
  if (partial.kind === 'transfer') return { ...base, toAccount: 'Conto', toCurrency: 'EUR', toAmount: partial.amount, ...partial } as Operation
  if (partial.kind === 'expense') return { ...base, expenseType: 'necessary', ...partial } as Operation
  return { ...base, ...partial } as Operation
}

function row(partial: Partial<StatementRow> & Pick<StatementRow, 'date' | 'amount'>): StatementRow {
  n++
  return { id: `s${n}`, row: n, provider: 'revolut', kind: 'expense', direction: 'out', account: 'Revolut', currency: 'EUR', description: '', status: 'COMPLETATO', ...partial }
}

describe('lettura degli estratti', () => {
  it('Revolut: data di inizio, solo completate, commissioni incluse, righe a zero ignorate', () => {
    const { records, issues } = parseStatementRows(
      [
        REVOLUT_HEADER,
        ['Pagamento con carta', 'Attuale', '2026-01-03 17:22:14', '2026-01-04 9:07:08', 'Conad', '-5.87', '0.10', 'EUR', 'COMPLETATO', '7'],
        ['Pagamento con carta', 'Attuale', '2026-01-05 10:00', '2026-01-05 10:00', 'Annullato', '-9', '0', 'EUR', 'REVERTED', '7'],
        ['Pagamento', 'Deposito', '2026-01-06', '2026-01-06', 'Closing transaction', '0', '0', 'EUR', 'COMPLETATO', '0'],
        ['Pagamento', 'Attuale', '2026-01-07', '2026-01-07', 'A EUR Conto vacanze', '-52.10', '0', 'EUR', 'COMPLETATO', '0'],
        ['Ricarica', 'Attuale', '2026-01-09', '2026-01-09', 'Ricarica di *0034', '200', '0', 'EUR', 'COMPLETATO', '200'],
      ],
      'revolut',
      'Revolut_spese_2026.csv',
    )
    expect(issues).toEqual([])
    expect(records.map((r) => [r.date, r.kind, r.direction, r.amount])).toEqual([
      ['2026-01-03', 'expense', 'out', 597],
      ['2026-01-07', 'transfer', 'out', 5210],
      ['2026-01-09', 'transfer', 'in', 20000],
    ])
  })

  it('Revolut: «Ricarica» nella descrizione è un trasferimento', () => {
    const { records } = parseStatementRows(
      [REVOLUT_HEADER, ['Pagamento', 'Attuale', '2026-01-09', '2026-01-09', 'Ricarica Satispay', '-20', '0', 'EUR', 'COMPLETATO', '0']],
      'revolut',
      'r.csv',
    )
    expect(records.map((r) => [r.kind, r.direction, r.amount])).toEqual([['transfer', 'out', 2000]])
  })

  it('unisci interessi: righe con «Interessi» sommate per mese', () => {
    const rows = [
      row({ date: '2026-04-02', amount: 10, kind: 'income', direction: 'in', description: 'Interessi giornalieri' }),
      row({ date: '2026-04-20', amount: 5, kind: 'income', direction: 'in', description: 'interessi' }),
      row({ date: '2026-05-01', amount: 7, kind: 'income', direction: 'in', description: 'Interessi giornalieri' }),
      row({ date: '2026-04-10', amount: 300, description: 'Conad' }),
    ]
    expect(mergeableInterestRows(rows)).toBe(2)
    expect(mergeInterestRows(rows).map((r) => [r.date, r.amount, r.description])).toEqual([
      ['2026-04-10', 300, 'Conad'],
      ['2026-04-20', 15, 'Interessi Revolut 2026-04 (2 accrediti)'],
      ['2026-05-01', 7, 'Interessi giornalieri'],
    ])
  })

  it('Revolut: interessi dei salvadanai sommati per mese sul conto «Revolut Deposito»', () => {
    const { records } = parseStatementRows(
      [
        REVOLUT_HEADER,
        ['Interessi', 'Deposito', '2026-04-20', '2026-04-20', 'Interessi netti', '0.01', '0', 'EUR', 'COMPLETATO', '1'],
        ['Interessi', 'Deposito', '2026-04-21', '2026-04-21', 'Interessi netti', '0.02', '0', 'EUR', 'COMPLETATO', '1'],
        ['Interessi', 'Deposito', '2026-05-01', '2026-05-01', 'Interessi netti', '0.04', '0', 'EUR', 'COMPLETATO', '1'],
        ['Pagamento', 'Deposito', '2026-04-22', '2026-04-22', 'From Conto deposito', '200', '0', 'EUR', 'COMPLETATO', '1'],
      ],
      'revolut',
      'r.csv',
    )
    expect(records.map((r) => [r.account, r.date, r.amount, r.kind])).toEqual([
      ['Revolut Deposito', '2026-04-21', 3, 'income'],
      ['Revolut Deposito', '2026-05-01', 4, 'income'],
    ])
  })

  it('estratto depositi Revolut: importi con «€» corrotto e date «30 Apr 2026»', () => {
    const { records, issues } = parseStatementRows(
      [
        ['Data', 'Descrizione', 'Tasso di interesse lordo guadagnato', 'Entrate', 'Uscite', 'Saldo'],
        ['30 Apr 2026', 'Deposito sul conto "Conto vacanze"', '', '200,07â‚¬', '', '200,07â‚¬'],
        ['1 mag 2026', 'Interessi netti pagati', '2.00%', '0,01â‚¬', '', '200,08â‚¬'],
      ],
      'revolut-savings',
      'Revolut_deposito_2026.csv',
    )
    expect(issues).toEqual([])
    expect(records.map((r) => [r.date, r.kind, r.amount])).toEqual([
      ['2026-04-30', 'transfer', 20007],
      ['2026-05-01', 'income', 1],
    ])
  })

  it('Trade Republic: solo DEFAULT, niente Saveback, importo netto di fee e tasse', () => {
    const header = ['datetime', 'date', 'account_type', 'category', 'type', 'name', 'amount', 'fee', 'tax', 'currency', 'description', 'transaction_id']
    const { records } = parseStatementRows(
      [
        header,
        ['', '2026-05-02', 'DEFAULT', 'TRADING', 'BUY', 'MSCI World', '-100', '-1', '', 'EUR', 'Buy MSCI World', 't1'],
        ['', '2026-05-03', 'DEFAULT', 'TRADING', 'BENEFITS_SAVEBACK', 'MSCI World', '-2', '', '', 'EUR', 'Saveback', 't2'],
        ['', '2026-05-04', 'SAVINGS', 'CASH', 'CARD_TRANSACTION', '', '-3', '', '', 'EUR', 'x', 't3'],
        ['', '2026-05-31', 'DEFAULT', 'CASH', 'INTEREST_PAYMENT', '', '1.50', '', '-0.39', 'EUR', 'Interessi', 't4'],
      ],
      'trade-republic',
      'TradeRepublic_2026.csv',
    )
    expect(records.map((r) => [r.kind, r.expenseType, r.amount, r.description])).toEqual([
      ['expense', 'investment', 10100, 'MSCI World'],
      ['income', undefined, 111, 'Interessi Trade Republic 2026-05 (1 accrediti)'],
    ])
  })

  it('Satispay: solo operazioni approvate', () => {
    const { records } = parseStatementRows(
      [
        ['Data', 'Nome', 'Descrizione', 'Importo', 'Tipo', 'Stato', 'Disponibilità', 'Disponibilità dopo la transazione'],
        ['2026-03-01', 'Bar', '', '-1,50', 'Pagamento', '✅ Approvato', '20', '18,50'],
        ['2026-03-02', 'Bar', '', '-2', 'Pagamento', '❌ Annullato', '20', '18'],
      ],
      'satispay',
      'Satispay.xlsx',
    )
    expect(records).toHaveLength(1)
    expect(records[0]).toMatchObject({ amount: 150, account: 'Satispay', direction: 'out' })
  })

  it('rifiuta un file di un altro formato', () => {
    const { records, issues } = parseStatementRows([['Data', 'Importo']], 'revolut', 'x.csv')
    expect(records).toEqual([])
    expect(issues[0].code).toBe('unsupported_format')
  })
})

describe('associazione dei conti', () => {
  const accounts = [{ name: 'Conto' }, { name: 'Revolut' }, { name: 'Revolut conto deposito' }, { name: 'Trade Republic', aliases: ['TradeRepublic'] }, { name: 'Satispay' }]
  it('usa nome, alias e parole chiave', () => {
    expect(suggestAccount('Revolut', accounts)).toBe('Revolut')
    expect(suggestAccount('Revolut Deposito', accounts)).toBe('Revolut conto deposito')
    expect(suggestAccount('Trade Republic', accounts)).toBe('Trade Republic')
    expect(suggestAccount('Satispay', [{ name: 'Satyspay', aliases: ['Satispay'] }])).toBe('Satyspay')
    expect(suggestAccount('Paypal', accounts)).toBe('')
  })
})

describe('confronto con il foglio', () => {
  it('corrispondenza, voce mancante nel foglio e voce mancante nell estratto', () => {
    const ops = [op({ kind: 'expense', date: '2026-03-01', amount: 290, description: 'Pedaggio' }), op({ kind: 'expense', date: '2026-03-02', amount: 1200, description: 'Pranzo' })]
    const rows = [row({ date: '2026-03-01', amount: 290, description: 'Autostrade' }), row({ date: '2026-03-02', amount: 4500, description: 'Benzina' })]
    const result = reconcileStatements(ops, rows)
    expect(result.map((i) => i.status).sort()).toEqual(['matched', 'missing_in_general', 'missing_in_statement'])
  })

  it('segnala importo diverso e data sfasata invece di accettarli in silenzio', () => {
    const ops = [op({ kind: 'expense', date: '2026-03-01', amount: 500, description: 'Caffetteria' }), op({ kind: 'expense', date: '2026-03-05', amount: 2000, description: 'Cena' })]
    const rows = [row({ date: '2026-03-01', amount: 550, description: 'Caffetteria' }), row({ date: '2026-03-07', amount: 2000, description: 'Ristorante' })]
    const byStatus = Object.fromEntries(reconcileStatements(ops, rows).map((i) => [i.status, i]))
    expect(byStatus.amount_mismatch).toMatchObject({ amountDifference: 50 })
    expect(byStatus.date_mismatch).toMatchObject({ dateDifference: 2 })
  })

  it('riconosce divisioni e somme', () => {
    const ops = [
      op({ kind: 'expense', date: '2026-03-01', amount: 3000, category: 'Cibo' }),
      op({ kind: 'expense', date: '2026-03-01', amount: 1000, category: 'Casa' }),
      op({ kind: 'expense', date: '2026-03-10', amount: 450, description: 'Caffè settimana' }),
    ]
    const rows = [
      row({ date: '2026-03-01', amount: 4000, description: 'Esselunga' }),
      row({ date: '2026-03-10', amount: 150 }),
      row({ date: '2026-03-10', amount: 300 }),
    ]
    const result = reconcileStatements(ops, rows)
    expect(result.map((i) => [i.status, i.statements.length, i.sides.length])).toEqual([
      ['matched_group', 1, 2],
      ['matched_group', 2, 1],
    ])
  })

  it('un trasferimento corrisponde sia all uscita sia all entrata, sui due conti', () => {
    const ops = [op({ kind: 'transfer', date: '2026-01-07', amount: 5210, account: 'Revolut', toAccount: 'Revolut Deposito' } as Partial<Operation> & Pick<Operation, 'kind' | 'date' | 'amount'>)]
    const rows = [row({ date: '2026-01-07', amount: 5210, kind: 'transfer' }), row({ date: '2026-01-07', amount: 5210, kind: 'transfer', direction: 'in', account: 'Revolut Deposito' })]
    expect(reconcileStatements(ops, rows).map((i) => [i.status, i.sides[0]?.direction])).toEqual([
      ['matched', 'out'],
      ['matched', 'in'],
    ])
  })

  it('non abbina entrate e uscite né movimenti di altri conti o fuori periodo', () => {
    const ops = [
      op({ kind: 'income', date: '2026-03-01', amount: 500 }),
      op({ kind: 'expense', date: '2026-03-01', amount: 500, account: 'Satispay' }),
      op({ kind: 'expense', date: '2025-01-01', amount: 999 }),
    ]
    const result = reconcileStatements(ops, [row({ date: '2026-03-01', amount: 500 })])
    expect(result.map((i) => i.status)).toEqual(['missing_in_general', 'missing_in_statement'])
    expect(result[1].sides[0].op.kind).toBe('income')
  })

  it('propone categoria e tipologia dal movimento simile più recente', () => {
    const ops = [
      op({ kind: 'expense', date: '2026-01-01', amount: 100, description: 'Conad', category: 'Cibo', subcategory: 'Spesa', expenseType: 'necessary' } as Partial<Operation> & Pick<Operation, 'kind' | 'date' | 'amount'>),
      op({ kind: 'transfer', date: '2026-01-02', amount: 100, description: 'A EUR Conto vacanze', account: 'Revolut', toAccount: 'Vacanze' } as Partial<Operation> & Pick<Operation, 'kind' | 'date' | 'amount'>),
    ]
    expect(suggestEntry(row({ date: '2026-02-01', amount: 587, description: 'CONAD SUPERSTORE' }), ops)).toMatchObject({ kind: 'expense', category: 'Cibo', subcategory: 'Spesa', expenseType: 'necessary', amount: 587 })
    expect(suggestEntry(row({ date: '2026-02-01', amount: 200, kind: 'transfer', description: 'A EUR Conto vacanze' }), ops)).toMatchObject({ kind: 'transfer', account: 'Revolut', toAccount: 'Vacanze' })
    expect(suggestEntry(row({ date: '2026-02-01', amount: 200, description: 'Mai visto' }), ops)).toMatchObject({ kind: 'expense', category: '', expenseType: 'additional' })
  })

  it('una ricarica Satispay diventa un trasferimento da «Conto» a Satispay senza descrizione', () => {
    const { records } = parseStatementRows(
      [
        ['Data', 'Nome', 'Descrizione', 'Importo', 'Tipo', 'Stato', 'Disponibilità', 'Disponibilità dopo la transazione'],
        ['2026-03-02', 'Ricarica Satispay', '(IT*****70)', '13,70', 'Accredito', '✅ Approvato', '0', '13,70'],
        ['2026-03-03', 'Bar', 'Ricarica Satispay', '-2', 'Pagamento', '✅ Approvato', '13,70', '11,70'],
      ],
      'satispay',
      'Satispay.xlsx',
    )
    expect(records.map((r) => r.kind)).toEqual(['transfer', 'expense'])
    const history = [op({ kind: 'expense', date: '2026-01-01', amount: 100, description: 'Ricarica Satispay', category: 'Altro' })]
    expect(suggestEntry(records[0], history)).toMatchObject({ kind: 'transfer', account: 'Conto', toAccount: 'Satispay', description: '', amount: 1370 })
    expect(suggestEntry(records[0], history, { bankAccount: 'Conto corrente' })).toMatchObject({ account: 'Conto corrente' })
    // Un'uscita con la stessa dicitura non è una ricarica.
    expect(suggestEntry(records[1], history).kind).toBe('expense')
  })
})

describe('regressioni dell’analisi dell’algoritmo', () => {
  type OpInput = Partial<Operation> & Pick<Operation, 'kind' | 'date' | 'amount'>
  const shape = (items: ReturnType<typeof reconcileStatements>) =>
    items.map((i) => [i.status, i.statements.map((s) => `${s.date}:${s.amount}`).join('+'), i.sides.map((l) => `${l.op.date}:${l.amount}`).join('+')])

  it('abbinamento globale: una riga non «ruba» il movimento che serviva a un’altra', () => {
    const ops = [op({ kind: 'expense', date: '2026-03-11', amount: 150 }), op({ kind: 'expense', date: '2026-03-08', amount: 150 })]
    const rows = [row({ date: '2026-03-10', amount: 150 }), row({ date: '2026-03-12', amount: 150 })]
    expect(shape(reconcileStatements(ops, rows)).sort()).toEqual([
      ['date_mismatch', '2026-03-10:150', '2026-03-08:150'],
      ['date_mismatch', '2026-03-12:150', '2026-03-11:150'],
    ])
  })

  it('preferisce la corrispondenza esatta quando il numero di coppie è lo stesso', () => {
    const ops = [op({ kind: 'expense', date: '2026-03-05', amount: 700 }), op({ kind: 'expense', date: '2026-03-07', amount: 700 })]
    const rows = [row({ date: '2026-03-05', amount: 700 })]
    expect(shape(reconcileStatements(ops, rows))[0]).toEqual(['matched', '2026-03-05:700', '2026-03-05:700'])
  })

  it('una somma casuale di movimenti incoerenti non nasconde una voce mancante', () => {
    const ops = [op({ kind: 'expense', date: '2026-03-05', amount: 350, description: 'Bar' }), op({ kind: 'expense', date: '2026-03-06', amount: 650, description: 'Cinema' })]
    const rows = [row({ date: '2026-03-04', amount: 1000, description: 'Amazon' }), row({ date: '2026-03-05', amount: 360, description: 'Bar' }), row({ date: '2026-03-06', amount: 640, description: 'Cinema' })]
    expect(shape(reconcileStatements(ops, rows))).toEqual([
      ['amount_mismatch', '2026-03-05:360', '2026-03-05:350'],
      ['amount_mismatch', '2026-03-06:640', '2026-03-06:650'],
      ['missing_in_general', '2026-03-04:1000', ''],
    ])
  })

  it('una scomposizione ambigua non viene accettata', () => {
    // 1000 = 300 + 700 = 400 + 600, tutte lo stesso giorno: non si sa quale sia quella giusta.
    const ops = [300, 700, 400, 600].map((amount) => op({ kind: 'expense', date: '2026-03-05', amount }))
    const result = reconcileStatements(ops, [row({ date: '2026-03-05', amount: 1000 })])
    expect(result.some((i) => i.status === 'matched_group')).toBe(false)
    expect(result.find((i) => i.statements.length)?.status).toBe('missing_in_general')
  })

  it('importo diverso: soglia relativa per le spese piccole', () => {
    const ops = [op({ kind: 'expense', date: '2026-03-05', amount: 20, description: 'Parcheggio' })]
    const result = reconcileStatements(ops, [row({ date: '2026-03-05', amount: 60, description: 'Edicola' })])
    expect(result.map((i) => i.status)).toEqual(['missing_in_general', 'missing_in_statement'])
    // Una commissione di 10 centesimi su 5,87 € resta una differenza d'importo.
    const fee = reconcileStatements([op({ kind: 'expense', date: '2026-03-05', amount: 587 })], [row({ date: '2026-03-05', amount: 597 })])
    expect(fee.map((i) => [i.status, i.amountDifference])).toEqual([['amount_mismatch', 10]])
  })

  it('importo diverso: abbina per controparte, non solo per differenza minima', () => {
    const ops = [op({ kind: 'expense', date: '2026-03-04', amount: 1010, description: 'Bar Roma' }), op({ kind: 'expense', date: '2026-03-05', amount: 1020, description: 'Esselunga' })]
    const rows = [row({ date: '2026-03-05', amount: 1000, description: 'Esselunga' }), row({ date: '2026-03-04', amount: 1015, description: 'Bar Roma' })]
    expect(shape(reconcileStatements(ops, rows)).sort()).toEqual([
      ['amount_mismatch', '2026-03-04:1015', '2026-03-04:1010'],
      ['amount_mismatch', '2026-03-05:1000', '2026-03-05:1020'],
    ])
  })

  it('estratti Revolut sovrapposti: la stessa operazione è un duplicato, non una voce mancante', () => {
    const a = parseStatementRows(
      [
        REVOLUT_HEADER,
        ['Pagamento con carta', 'Attuale', '2026-03-01', '2026-03-01', 'Conad', '-5', '0', 'EUR', 'COMPLETATO', '1'],
        ['Pagamento con carta', 'Attuale', '2026-03-10', '2026-03-10', 'Esselunga', '-20', '0', 'EUR', 'COMPLETATO', '1'],
      ],
      'revolut',
      'gen-mar.csv',
    ).records
    const b = parseStatementRows([REVOLUT_HEADER, ['Pagamento con carta', 'Attuale', '2026-03-10', '2026-03-10', 'Esselunga', '-20', '0', 'EUR', 'COMPLETATO', '1']], 'revolut', 'mar-mag.csv').records
    const ops = [op({ kind: 'expense', date: '2026-03-01', amount: 500 }), op({ kind: 'expense', date: '2026-03-10', amount: 2000 })]
    expect(reconcileStatements(ops, [...a, ...b]).map((i) => i.status).sort()).toEqual(['duplicate', 'matched', 'matched'])
  })

  it('due operazioni identiche nello stesso file restano distinte', () => {
    const coffee = ['Pagamento con carta', 'Attuale', '2026-03-10', '2026-03-10', 'Bar', '-1.20', '0', 'EUR', 'COMPLETATO', '1']
    const { records } = parseStatementRows([REVOLUT_HEADER, coffee, coffee], 'revolut', 'r.csv')
    expect(records).toHaveLength(2)
    expect(new Set(records.map((r) => r.id)).size).toBe(2)
  })

  it('interessi del Deposito presenti in due estratti: contati una volta sola', () => {
    const main = parseStatementRows([REVOLUT_HEADER, ['Interessi', 'Deposito', '2026-04-20', '2026-04-20', 'Interessi netti', '0.05', '0', 'EUR', 'COMPLETATO', '1']], 'revolut', 'r.csv').records
    const savings = parseStatementRows([['Data', 'Descrizione', 'Entrate', 'Uscite', 'Saldo'], ['20 Apr 2026', 'Interessi netti pagati', '0,05€', '', '1€']], 'revolut-savings', 'Revolut_dep.csv').records
    const ops = [op({ kind: 'income', date: '2026-04-20', amount: 5, account: 'Revolut Deposito' })]
    expect(reconcileStatements(ops, [...main, ...savings]).map((i) => i.status).sort()).toEqual(['duplicate', 'matched'])
  })

  it('interessi dello stesso mese con importi diversi (export che si dividono il mese) non sono duplicati', () => {
    const interest = (date: string, amount: number, file: string) =>
      row({ date, amount, kind: 'income', direction: 'in', account: 'Revolut Deposito', description: 'Interessi', interest: true, file })
    const result = reconcileStatements([], [interest('2026-01-14', 3, 'dep-1.csv'), interest('2026-01-31', 4, 'dep-2.csv')])
    expect(result.map((i) => i.status)).toEqual(['missing_in_general', 'missing_in_general'])
  })

  it('un conto di cui l’estratto riporta solo gli interessi non segnala i giroconti come mancanti', () => {
    // L'estratto principale Revolut tiene del Deposito solo gli interessi: i giroconti compaiono sul conto principale.
    const { records } = parseStatementRows(
      [
        REVOLUT_HEADER,
        ['Interessi', 'Deposito', '2026-01-31', '2026-01-31', 'Interessi netti', '0.05', '0', 'EUR', 'COMPLETATO', '1'],
        ['Pagamento', 'Attuale', '2026-02-10', '2026-02-10', 'A EUR Conto deposito', '-100', '0', 'EUR', 'COMPLETATO', '1'],
        ['Pagamento', 'Deposito', '2026-02-10', '2026-02-10', 'Da EUR Conto', '100', '0', 'EUR', 'COMPLETATO', '1'],
        ['Interessi', 'Deposito', '2026-03-31', '2026-03-31', 'Interessi netti', '0.07', '0', 'EUR', 'COMPLETATO', '1'],
      ],
      'revolut',
      'r.csv',
    )
    const ops = [
      op({ kind: 'income', date: '2026-01-31', amount: 5, account: 'Revolut Deposito' }),
      op({ kind: 'transfer', date: '2026-02-10', amount: 10000, account: 'Revolut', toAccount: 'Revolut Deposito' } as OpInput),
      op({ kind: 'income', date: '2026-03-31', amount: 7, account: 'Revolut Deposito' }),
    ]
    expect(reconcileStatements(ops, records).map((i) => i.status)).toEqual(['matched', 'matched', 'matched'])
  })

  it('i giorni tra due file lontani non sono coperti dall’estratto', () => {
    const ops = [op({ kind: 'expense', date: '2026-02-15', amount: 777 })]
    const rows = [row({ date: '2026-01-10', amount: 100, file: 'gennaio.csv' }), row({ date: '2026-03-10', amount: 200, file: 'marzo.csv' })]
    expect(reconcileStatements(ops, rows).map((i) => i.status)).toEqual(['missing_in_general', 'missing_in_general'])
    // Nello stesso file, invece, tutto il periodo tra la prima e l'ultima riga è coperto.
    const single = rows.map((r) => ({ ...r, file: 'gen-mar.csv' }))
    expect(reconcileStatements(ops, single).map((i) => i.status)).toContain('missing_in_statement')
  })

  it('segnala un trasferimento registrato nel foglio come entrata', () => {
    const ops = [op({ kind: 'income', date: '2026-03-01', amount: 20000, description: 'Ricarica' })]
    const [item] = reconcileStatements(ops, [row({ date: '2026-03-01', amount: 20000, kind: 'transfer', direction: 'in' })])
    expect(item).toMatchObject({ status: 'matched', kindMismatch: true })
  })

  it('le righe ripetute più volte hanno chiavi distinte', () => {
    const s = row({ date: '2026-03-01', amount: 5 })
    const keys = reconcileStatements([], [s, s, s]).map((i) => i.key)
    expect(new Set(keys).size).toBe(3)
  })

  it('descrizioni: numeri e parole generiche non bastano per dirle simili', () => {
    expect(descriptionsMatch('Netflix 2026', 'Bonifico 2026')).toBe(false)
    expect(descriptionsMatch('Pagamento carta Esselunga', 'Pagamento carta Amazon')).toBe(false)
    expect(descriptionsMatch('A EUR Conto vacanze', 'Da EUR Conto deposito')).toBe(false)
    expect(descriptionsMatch('A EUR Conto vacanze', 'Da EUR Conto vacanze')).toBe(true)
    expect(descriptionsMatch('CONAD SUPERSTORE', 'Conad')).toBe(true)
    expect(descriptionsMatch('Caffè Bar Roma', 'Bar Roma')).toBe(true)
  })

  it('proposta di trasferimento in entrata: l’altro conto è il lato diverso da quello dell’estratto', () => {
    const ops = [op({ kind: 'transfer', date: '2026-01-02', amount: 100, description: 'A EUR Conto vacanze', account: 'Revolut', toAccount: 'Vacanze' } as OpInput)]
    const s = row({ date: '2026-02-01', amount: 200, kind: 'transfer', direction: 'in', description: 'Da EUR Conto vacanze' })
    expect(suggestEntry(s, ops)).toMatchObject({ kind: 'transfer', account: 'Vacanze', toAccount: 'Revolut' })
  })

  it('una riga in entrata non viene proposta come uscita', () => {
    const ops = [op({ kind: 'expense', date: '2026-01-02', amount: 1000, description: 'Mario Rossi', account: 'Satispay' } as OpInput)]
    const s = row({ provider: 'satispay', account: 'Satispay', date: '2026-02-01', amount: 1000, kind: 'transfer', direction: 'in', description: 'Mario Rossi' })
    expect(suggestEntry(s, ops).kind).not.toBe('expense')
  })

  it('la proposta riporta la valuta della riga', () => {
    expect(suggestEntry(row({ date: '2026-02-01', amount: 999, currency: 'USD', description: 'Hotel' }), [])).toMatchObject({ amount: 999, currency: 'USD' })
  })

  it('unire interessi già uniti conta tutti gli accrediti', () => {
    const rows = [
      row({ date: '2026-04-10', amount: 6, kind: 'income', direction: 'in', description: 'Interessi Revolut 2026-04 (3 accrediti)', interest: true, accruals: 3 }),
      row({ date: '2026-04-20', amount: 2, kind: 'income', direction: 'in', description: 'Interessi giornalieri' }),
    ]
    expect(mergeInterestRows(rows)[0]).toMatchObject({ amount: 8, accruals: 4, description: 'Interessi Revolut 2026-04 (4 accrediti)' })
  })

  it('estratto depositi in dollari e commissione Trade Republic positiva', () => {
    const usd = parseStatementRows([['Data', 'Descrizione', 'Entrate', 'Uscite', 'Saldo'], ['30 Apr 2026', 'Deposito', '$100.00', '', '$100.00']], 'revolut-savings', 'Revolut_dep.csv').records
    expect(usd[0]).toMatchObject({ currency: 'USD', amount: 10000 })
    const header = ['datetime', 'date', 'account_type', 'category', 'type', 'name', 'amount', 'fee', 'tax', 'currency', 'description', 'transaction_id']
    const tr = parseStatementRows([header, ['', '2026-05-02', 'DEFAULT', 'TRADING', 'BUY', 'MSCI World', '-100', '1', '', 'EUR', 'Buy', 't1']], 'trade-republic', 'tr.csv').records
    expect(tr[0].amount).toBe(10100)
  })
})
