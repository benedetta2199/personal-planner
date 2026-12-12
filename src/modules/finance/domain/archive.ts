/**
 * Archivio degli anni chiusi.
 *
 * Chiudere un anno sposta i suoi movimenti in un archivio (una sola riga del database per anno,
 * compressa da Postgres) e fissa il saldo di ogni conto al 1° gennaio successivo. Così l'app carica
 * solo gli anni aperti, nel database e nel browser, mentre saldi e patrimonio restano esatti:
 * il saldo iniziale «a una data» (vedi `applyLedger`) vale qualunque sia il passato caricato.
 *
 * Restano nel registro:
 *  - gli acquisti e le vendite delle posizioni di investimento, da cui si calcola il portafoglio;
 *  - i movimenti di conti non configurati (il loro saldo non si potrebbe riportare).
 * Un anno si chiude solo se è passato e se è il più vecchio ancora aperto; si riapre solo l'ultimo
 * chiuso. Riaprire rimette i movimenti e i saldi iniziali di prima.
 */
import type { Cents, IsoDate, Operation } from './types.js'
import { computeAccountBalances, computeFlowSummary } from './calculations.js'
import { subKey } from './filters.js'
import { applyLedger, type LedgerState } from './ledger.js'

export interface YearArchive {
  version: 1
  year: number
  /** Movimenti archiviati, con i nomi di conti e categorie (si ricollegano anche dopo una rinomina). */
  operations: Operation[]
  /** Saldo iniziale di ogni conto (per ID) prima della chiusura: serve a riaprire l'anno. */
  accounts: Record<string, { openingBalance: Cents | null; openingDate: IsoDate | null }>
  /** Riepilogo dell'anno, in valuta base. */
  summary: { count: number; income: Cents; expenses: Cents; invested: Cents }
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T
const yearOf = (d: IsoDate) => Number(d.slice(0, 4))

/** Movimenti che non si archiviano: investimenti (portafoglio) e conti non configurati. */
export function keptOperations(state: LedgerState): Set<string> {
  const configured = new Set(state.config.accounts.map((a) => a.name))
  const ds = applyLedger(null, state)
  const positions = new Set(ds.operations.filter((o) => o.kind === 'expense' && o.expenseType === 'investment').map((o) => subKey(o.category, o.subcategory)))
  const kept = new Set<string>()
  for (const op of ds.operations) {
    const investment = (op.kind === 'expense' && op.expenseType === 'investment') || (op.kind === 'income' && positions.has(subKey(op.category, op.subcategory)))
    const accounts = op.kind === 'transfer' ? [op.account, op.toAccount] : [op.account]
    if (investment || accounts.some((a) => !configured.has(a))) kept.add(op.id)
  }
  return kept
}

/** Anni con movimenti da archiviare, dal più vecchio; solo anni già finiti. */
export function archivableYears(state: LedgerState, today: IsoDate): number[] {
  const kept = keptOperations(state)
  const current = yearOf(today)
  return [...new Set(state.entries.filter((e) => !kept.has(e.id) && yearOf(e.date) < current).map((e) => yearOf(e.date)))].sort((a, b) => a - b)
}

/** Chiude `year`: restituisce l'archivio da salvare e il registro senza quei movimenti. */
export function planClose(state: LedgerState, year: number, today: IsoDate): { archive: YearArchive; next: LedgerState } {
  const years = archivableYears(state, today)
  if (year >= yearOf(today)) throw new Error(`Il ${year} non è ancora finito: si possono chiudere solo gli anni passati.`)
  if (!years.length || years[0] !== year) throw new Error(years.length ? `Chiudi prima il ${years[0]}: gli anni si archiviano dal più vecchio.` : 'Non ci sono anni da chiudere.')

  const kept = keptOperations(state)
  const operations = state.entries.filter((e) => yearOf(e.date) === year && !kept.has(e.id))
  const ds = applyLedger(null, state)
  // Saldo a fine anno di ogni conto, nella sua valuta (senza valore di mercato).
  const balances = new Map(computeAccountBalances(ds, { asOf: `${year}-12-31`, useMarketValue: false }).map((b) => [b.account.name, b.balance]))
  const flows = computeFlowSummary(ds, operations)

  const archive: YearArchive = {
    version: 1,
    year,
    operations: clone(operations),
    accounts: Object.fromEntries(state.config.accounts.map((a) => [a.id, { openingBalance: a.openingBalance, openingDate: a.openingDate ?? null }])),
    summary: { count: operations.length, income: flows.income, expenses: flows.expenses, invested: flows.invested },
  }

  const next = clone(state)
  const archived = new Set(operations.map((o) => o.id))
  next.entries = next.entries.filter((e) => !archived.has(e.id))
  for (const a of next.config.accounts) {
    a.openingBalance = balances.get(a.name) ?? 0
    a.openingDate = `${year + 1}-01-01`
  }
  return { archive, next }
}

/** Riapre un anno: rimette i movimenti e i saldi iniziali di prima della chiusura. */
export function planReopen(state: LedgerState, archive: YearArchive): LedgerState {
  const next = clone(state)
  const ids = new Set(next.entries.map((e) => e.id))
  next.entries.push(...clone(archive.operations).filter((o) => !ids.has(o.id)))
  next.entries.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
  for (const a of next.config.accounts) {
    const before = archive.accounts[a.id]
    if (!before) continue
    a.openingBalance = before.openingBalance
    a.openingDate = before.openingDate
  }
  return next
}

/** Archivio letto dal database, o null se non valido. */
export function isYearArchive(v: unknown): v is YearArchive {
  const a = v as Partial<YearArchive> | null
  return !!a && a.version === 1 && typeof a.year === 'number' && Array.isArray(a.operations) && !!a.accounts && typeof a.accounts === 'object'
}
