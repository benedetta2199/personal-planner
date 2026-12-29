/**
 * Riconciliazione tra gli estratti conto scaricati dalle app (Revolut, Trade Republic,
 * Satispay) e i movimenti del foglio Google del bilancio.
 *
 * Porting della logica del notebook «Finanze (build_csv+check)», con queste differenze:
 *  - il confronto avviene con i movimenti già sincronizzati (nessun CSV intermedio);
 *  - le differenze non vengono «assorbite» in silenzio (tolleranza sui centesimi, date
 *    sfasate): sono mostrate come tali, così si possono correggere sul foglio;
 *  - un trasferimento è confrontato da entrambi i lati (uscita dal conto di origine,
 *    entrata nel conto di destinazione) e solo entro pochi giorni, mai a qualsiasi data.
 */
import { isSavebackOp } from './calculations.js'
import { normalizeKey, parseAmount, parseCurrency, parseDate } from './parsers.js'
import type { ExpenseType, Operation } from './types.js'

export type StatementProvider = 'revolut' | 'revolut-savings' | 'trade-republic' | 'satispay'
export type StatementKind = 'income' | 'expense' | 'transfer'
export type Direction = 'in' | 'out'

export interface StatementRow {
  id: string
  /** Riga del file (1-based); per gli interessi aggregati, la prima riga del mese. */
  row: number
  provider: StatementProvider
  date: string
  kind: StatementKind
  /** Entrata o uscita per il conto dell'estratto. */
  direction: Direction
  expenseType?: ExpenseType
  /** Conto come rilevato dall'estratto (es. «Revolut», «Revolut Deposito»), poi associato a un conto dell'app. */
  account: string
  /** Importo positivo in centesimi, già al netto di commissioni e tasse. */
  amount: number
  currency: string
  description: string
  status: string
  /** Interessi del mese sommati in una sola riga (come nel foglio). */
  interest?: boolean
  /** Numero di accrediti sommati in una riga di interessi aggregata. */
  accruals?: number
  /** File da cui proviene la riga: ogni file definisce un periodo coperto dall'estratto. */
  file?: string
}

export interface FileIssue {
  severity: 'error' | 'warning'
  row?: number
  code: string
  message: string
}

export type ReconciliationStatus =
  | 'matched'
  | 'matched_group'
  | 'date_mismatch'
  | 'amount_mismatch'
  | 'duplicate'
  | 'missing_in_general'
  | 'missing_in_statement'

/** Un movimento del foglio visto da uno dei conti coinvolti. */
export interface LedgerSide {
  op: Operation
  account: string
  direction: Direction
  amount: number
  currency: string
}

export interface ReconciliationItem {
  key: string
  status: ReconciliationStatus
  statements: StatementRow[]
  sides: LedgerSide[]
  /** Estratto − foglio, in centesimi. */
  amountDifference?: number
  /** Giorni tra la data dell'estratto e quella del foglio (estratto − foglio). */
  dateDifference?: number
  /** L'estratto indica un trasferimento tra conti, il foglio un'entrata o un'uscita. */
  kindMismatch?: boolean
}

// ---------------------------------------------------------------------------
// Lettura degli estratti
// ---------------------------------------------------------------------------

const HEADER_ALIASES = {
  date: ['giorno', 'data', 'date', 'datetime'],
  description: ['descrizione', 'description', 'nome', 'name'],
  amount: ['importo', 'amount', 'valore'],
  currency: ['valuta', 'currency', 'divisa'],
  id: ['id', 'rowid', 'idoperazione', 'transactionid', 'idtransaction'],
  kind: ['tipo', 'type'],
} as const

type HeaderKey = keyof typeof HEADER_ALIASES

function headerMap(header: unknown[]): Partial<Record<HeaderKey, number>> {
  const mapped: Partial<Record<HeaderKey, number>> = {}
  header.forEach((value, index) => {
    const key = normalizeKey(value)
    for (const [field, aliases] of Object.entries(HEADER_ALIASES) as [HeaderKey, readonly string[]][]) {
      const isProviderId = field === 'id' && key.startsWith('idcomunica')
      if (mapped[field] === undefined && (aliases.includes(key) || isProviderId)) mapped[field] = index
    }
  })
  return mapped
}

const text = (value: unknown) => String(value ?? '').trim()

const MONTHS: Record<string, number> = {
  gennaio: 1, gen: 1, january: 1, jan: 1,
  febbraio: 2, feb: 2, february: 2,
  marzo: 3, mar: 3, march: 3,
  aprile: 4, apr: 4, april: 4,
  maggio: 5, mag: 5, may: 5,
  giugno: 6, giu: 6, june: 6, jun: 6,
  luglio: 7, lug: 7, july: 7, jul: 7,
  agosto: 8, ago: 8, august: 8, aug: 8,
  settembre: 9, set: 9, sep: 9, september: 9,
  ottobre: 10, ott: 10, october: 10, oct: 10,
  novembre: 11, nov: 11, november: 11,
  dicembre: 12, dic: 12, december: 12, dec: 12,
}

/** Date ISO, seriali, gg/mm/aaaa e «30 apr 2026» / «30 Apr 2026». */
export function statementDate(value: unknown): string | null {
  const parsed = parseDate(value)
  if (parsed) return parsed
  const raw = text(value)
  if (/^\d+(?:\.\d+)?$/.test(raw)) return parseDate(Number(raw))
  const match = /^(\d{1,2})\s+([a-zà-ÿ]+)\.?\s+(\d{4})/i.exec(raw)
  if (!match) return null
  const month = MONTHS[match[2].toLocaleLowerCase('it')]
  return month ? parseDate(`${match[3]}-${month}-${match[1]}`) : null
}

/** Valuta dal simbolo scritto accanto a un importo (anche «€» corrotto dalla codifica in «â‚¬»). */
function symbolCurrency(...values: unknown[]): string | null {
  for (const value of values) {
    const raw = text(value)
    if (!raw) continue
    if (/€|â‚¬/.test(raw)) return 'EUR'
    if (/£|Â£/.test(raw)) return 'GBP'
    if (/\$/.test(raw)) return 'USD'
  }
  return null
}

/** Importo anche con simboli di valuta corrotti dalla codifica (es. «200,07â‚¬» di Revolut). */
function statementAmount(value: unknown): number | null {
  const direct = parseAmount(value)
  if (direct !== null) return direct
  const cleaned = text(value).replace(/[^\d,.()+-]/g, '')
  return cleaned ? parseAmount(cleaned) : null
}

const SKIPPED_STATUS = /revert|annullat|rifiutat|fallit|declin|cancel|failed|stornat/i
const PENDING_STATUS = /pending|in sospeso|in attesa/i
/** Trasferimenti di Revolut verso/da salvadanai e conti deposito. */
const REVOLUT_POCKET = /\b(a|da|to|from)\s+(eur\s+)?conto\b|conto deposito|conto vacanze|salvadanaio|pocket|vault/i

function cell(row: unknown[], header: unknown[], ...names: string[]): unknown {
  const index = header.findIndex((c) => names.includes(normalizeKey(c)))
  return index >= 0 ? row[index] : undefined
}

export const DEFAULT_ACCOUNT: Record<StatementProvider, string> = {
  revolut: 'Revolut',
  'revolut-savings': 'Revolut Deposito',
  'trade-republic': 'Trade Republic',
  satispay: 'Satispay',
}
const REVOLUT_SAVINGS_ACCOUNT = 'Revolut Deposito'

interface RawStatement {
  row: number
  date: string
  signed: number
  kind: StatementKind
  expenseType?: ExpenseType
  account: string
  currency: string
  description: string
  status: string
  id: string
  interest?: boolean
}

/** Riconosce il formato dalle intestazioni (e, per l'estratto dei depositi Revolut, dal nome del file). */
export function detectProvider(rows: unknown[][], fileName = ''): StatementProvider | null {
  const header = rows.find((row) => row.some((c) => text(c)))
  if (!header) return null
  const h = new Set(header.map(normalizeKey))
  if (h.has('transactionid') && h.has('accounttype')) return 'trade-republic'
  if (h.has('datadicompletamento') && h.has('prodotto')) return 'revolut'
  if (h.has('entrate') && h.has('uscite') && (h.has('saldo') || normalizeKey(fileName).includes('revolut'))) return 'revolut-savings'
  if (h.has('disponibilitadopolatransazione') || (h.has('stato') && h.has('nome') && h.has('importo'))) return 'satispay'
  return null
}

/**
 * Legge le righe di un estratto. Come nel notebook:
 *  - Revolut: solo operazioni completate; data di inizio (quella dell'acquisto); del prodotto
 *    «Deposito» si tengono solo gli interessi, sommati per mese;
 *  - Trade Republic: solo conto DEFAULT, senza Saveback; importo = amount + fee + tax;
 *    interessi sommati per mese;
 *  - Satispay: solo operazioni approvate;
 *  - estratto depositi Revolut: depositi/prelievi e interessi sommati per mese.
 */
export function parseStatementRows(rows: unknown[][], provider: StatementProvider, fileName: string): { records: StatementRow[]; issues: FileIssue[] } {
  const issues: FileIssue[] = []
  const headerIndex = rows.findIndex((row) => row.some((c) => text(c)))
  if (headerIndex < 0) return { records: [], issues: [{ severity: 'error', code: 'empty_file', message: 'Il file non contiene righe.' }] }
  const header = rows[headerIndex]
  if (detectProvider([header], fileName) !== provider) {
    return { records: [], issues: [{ severity: 'error', code: 'unsupported_format', message: `Formato ${provider} non riconosciuto nel file «${fileName}».` }] }
  }
  const map = headerMap(header)
  const get = (row: unknown[], field: HeaderKey) => (map[field] === undefined ? undefined : row[map[field]!])

  const raws: RawStatement[] = []
  for (let index = headerIndex + 1; index < rows.length; index++) {
    const row = rows[index]
    if (!row?.some((c) => text(c))) continue
    const rowNumber = index + 1
    const parsed = readRow(provider, row, header, get)
    if (parsed === 'skip') continue
    if (!parsed) {
      issues.push({ severity: 'error', row: rowNumber, code: 'invalid_statement_row', message: 'Data o importo non validi: riga esclusa.' })
      continue
    }
    if (PENDING_STATUS.test(parsed.status)) {
      issues.push({ severity: 'warning', row: rowNumber, code: 'pending_transaction', message: 'Operazione ancora in sospeso: il confronto potrebbe cambiare.' })
    }
    raws.push({ ...parsed, row: rowNumber })
  }

  const records: StatementRow[] = []
  const seen = new Set<string>()
  /** Occorrenze di ogni impronta nel file: due operazioni identiche nello stesso giorno restano distinte. */
  const occurrences = new Map<string, number>()
  const interests = new Map<string, RawStatement[]>()
  for (const r of raws) {
    if (r.interest) {
      // Gli interessi di un mese si sommano (al netto delle ritenute): una sola riga per conto, valuta e mese.
      const key = `${r.account}|${r.currency}|${r.date.slice(0, 7)}`
      interests.set(key, [...(interests.get(key) ?? []), r])
      continue
    }
    if (r.id && seen.has(r.id)) {
      issues.push({ severity: 'warning', row: r.row, code: 'duplicate_statement_row', message: 'Operazione ripetuta nello stesso estratto: ignorata.' })
      continue
    }
    // Senza ID nativo l'identità dipende solo dal contenuto (non dal numero di riga), così la stessa
    // operazione presente in due export sovrapposti ha lo stesso id ed è riconosciuta come duplicata.
    const fingerprint = `${r.date}|${normalizeKey(r.account)}|${r.signed}|${r.currency}|${normalizeKey(r.description)}`
    const nth = (occurrences.get(fingerprint) ?? 0) + 1
    occurrences.set(fingerprint, nth)
    const id = r.id || `${provider}-${fingerprint}-${nth}`
    seen.add(id)
    records.push(toRecord(provider, fileName, r, id))
  }
  // Interessi: una riga al mese, alla data dell'ultimo accredito (come nel foglio).
  for (const [key, group] of interests) {
    const total = group.reduce((s, r) => s + r.signed, 0)
    if (total === 0) continue
    const last = group.reduce((a, b) => (b.date > a.date ? b : a))
    const month = last.date.slice(0, 7)
    records.push({
      ...toRecord(
        provider,
        fileName,
        { ...last, row: group[0].row, signed: total, kind: 'income', description: `Interessi ${last.account} ${month} (${group.length} accrediti)` },
        `${provider}-interessi-${normalizeKey(key)}`,
        true,
      ),
      accruals: group.length,
    })
  }
  records.sort((a, b) => a.date.localeCompare(b.date) || a.row - b.row)
  return { records, issues }
}

const INTEREST_DESCRIPTION = /interessi/i
const interestGroupKey = (r: StatementRow) => `${r.account}|${r.currency}|${r.direction}|${r.date.slice(0, 7)}`

/** Numero di righe con «Interessi» nella descrizione che verrebbero unite da `mergeInterestRows`. */
export function mergeableInterestRows(rows: StatementRow[]): number {
  const counts = new Map<string, number>()
  for (const r of rows) if (INTEREST_DESCRIPTION.test(r.description)) counts.set(interestGroupKey(r), (counts.get(interestGroupKey(r)) ?? 0) + 1)
  return [...counts.values()].filter((n) => n > 1).reduce((s, n) => s + n, 0)
}

/**
 * Somma in un'unica riga per mese (e per conto, valuta e verso) tutte le righe con
 * «Interessi» nella descrizione, alla data dell'ultimo accredito del mese.
 */
export function mergeInterestRows(rows: StatementRow[]): StatementRow[] {
  const groups = new Map<string, StatementRow[]>()
  const rest: StatementRow[] = []
  for (const r of rows) {
    if (!INTEREST_DESCRIPTION.test(r.description)) {
      rest.push(r)
      continue
    }
    const key = interestGroupKey(r)
    groups.set(key, [...(groups.get(key) ?? []), r])
  }
  const merged: StatementRow[] = []
  for (const [key, group] of groups) {
    if (group.length === 1) {
      merged.push(group[0])
      continue
    }
    const last = group.reduce((a, b) => (b.date > a.date ? b : a))
    const total = group.reduce((s, r) => s + r.amount, 0)
    // Una riga già aggregata vale per tutti gli accrediti che contiene.
    const accruals = group.reduce((n, r) => n + (r.accruals ?? 1), 0)
    const month = last.date.slice(0, 7)
    merged.push({
      ...last,
      id: `${last.provider}-interessi-uniti-${normalizeKey(key)}`,
      row: Math.min(...group.map((r) => r.row)),
      amount: total,
      kind: last.direction === 'in' ? 'income' : last.kind,
      description: `Interessi ${last.account} ${month} (${accruals} accrediti)`,
      interest: true,
      accruals,
    })
  }
  return [...rest, ...merged].sort((a, b) => a.date.localeCompare(b.date) || a.row - b.row)
}

function toRecord(provider: StatementProvider, file: string, r: RawStatement, id: string, interest = false): StatementRow {
  return {
    id,
    row: r.row,
    provider,
    file,
    date: r.date,
    kind: r.kind,
    direction: r.signed < 0 ? 'out' : 'in',
    expenseType: r.expenseType,
    account: r.account,
    amount: Math.abs(r.signed),
    currency: r.currency,
    description: r.description,
    status: r.status,
    ...(interest ? { interest: true } : {}),
  }
}

type Getter = (row: unknown[], field: HeaderKey) => unknown
type ParsedRow = Omit<RawStatement, 'row'>

function readRow(provider: StatementProvider, row: unknown[], header: unknown[], get: Getter): ParsedRow | null | 'skip' {
  const status = text(cell(row, header, 'state', 'stato'))
  if (status && SKIPPED_STATUS.test(status)) return 'skip'
  const description = text(get(row, 'description'))

  if (provider === 'revolut') {
    const date = statementDate(cell(row, header, 'datadiinizio') ?? cell(row, header, 'datadicompletamento'))
    const amount = statementAmount(get(row, 'amount'))
    if (amount === 0) return 'skip' // es. «Closing transaction»
    if (!date || amount === null) return null
    const type = normalizeKey(get(row, 'kind'))
    const isInterest = type.includes('interess') || type.includes('interest')
    // La commissione è un'uscita in più; sugli interessi («netti») è la ritenuta, già esclusa dall'importo.
    const fee = isInterest ? 0 : Math.abs(statementAmount(cell(row, header, 'costo')) ?? 0)
    const signed = amount - fee
    const product = normalizeKey(cell(row, header, 'prodotto'))
    const currency = parseCurrency(get(row, 'currency')) ?? 'EUR'
    if (product && product !== 'attuale' && product !== 'current') {
      // Salvadanai/conti deposito: i movimenti compaiono già sul conto principale; si tengono gli interessi.
      if (!isInterest) return 'skip'
      return { date, signed, kind: 'income', account: REVOLUT_SAVINGS_ACCOUNT, currency, description, status, id: '', interest: true }
    }
    let kind: StatementKind
    if (type.includes('ricarica') || type.includes('topup') || type.includes('cambiavaluta') || type.includes('exchange') || /ricarica/i.test(description) || REVOLUT_POCKET.test(description)) kind = 'transfer'
    else if (isInterest) kind = 'income'
    else if (type.includes('rimborso') || type.includes('refund')) kind = 'income'
    else kind = signed < 0 ? 'expense' : 'income'
    const id = text(get(row, 'id'))
    return { date, signed, kind, account: DEFAULT_ACCOUNT.revolut, currency, description, status, id, interest: isInterest }
  }

  if (provider === 'revolut-savings') {
    const date = statementDate(get(row, 'date'))
    const incomingCell = cell(row, header, 'entrate')
    const outgoingCell = cell(row, header, 'uscite')
    const incoming = Math.abs(statementAmount(incomingCell) ?? 0)
    const outgoing = Math.abs(statementAmount(outgoingCell) ?? 0)
    const signed = incoming - outgoing
    if (signed === 0) return 'skip'
    if (!date) return null
    const isInterest = /interess|interest/i.test(description)
    // L'estratto non ha una colonna della valuta: la si ricava dal simbolo accanto agli importi.
    const currency = parseCurrency(get(row, 'currency')) ?? symbolCurrency(incomingCell, outgoingCell, cell(row, header, 'saldo')) ?? 'EUR'
    return {
      date,
      signed,
      kind: isInterest ? 'income' : 'transfer',
      account: REVOLUT_SAVINGS_ACCOUNT,
      currency,
      description,
      status: 'COMPLETATO',
      id: '',
      interest: isInterest,
    }
  }

  if (provider === 'trade-republic') {
    const accountType = normalizeKey(cell(row, header, 'accounttype'))
    if (accountType && accountType !== 'default') return 'skip'
    const type = normalizeKey(get(row, 'kind'))
    if (type.includes('saveback')) return 'skip'
    // «date» è la data locale; «datetime» è in UTC e può cadere il giorno prima.
    const date = statementDate(cell(row, header, 'date') || get(row, 'date'))
    const amount = statementAmount(get(row, 'amount'))
    if (amount === 0) return 'skip'
    if (!date || amount === null) return null
    // La commissione è sempre un costo, qualunque segno abbia nel file (come per Revolut);
    // la tassa invece mantiene il segno, perché può essere anche un rimborso.
    const fee = Math.abs(statementAmount(cell(row, header, 'fee')) ?? 0)
    const signed = amount - fee + (statementAmount(cell(row, header, 'tax')) ?? 0)
    const name = text(cell(row, header, 'name'))
    const fullDescription = description || name
    const currency = parseCurrency(get(row, 'currency')) ?? 'EUR'
    const id = text(get(row, 'id'))
    const base = { date, signed, account: DEFAULT_ACCOUNT['trade-republic'], currency, description: fullDescription, status, id }
    if (type.includes('interest')) return { ...base, kind: 'income', interest: true }
    if (type === 'buy') return { ...base, kind: 'expense', expenseType: 'investment', description: name || fullDescription }
    if (type === 'sell' || type.includes('dividend')) return { ...base, kind: 'income', description: name || fullDescription }
    if (type.includes('transfer')) return { ...base, kind: 'transfer' }
    return { ...base, kind: signed < 0 ? 'expense' : 'income' }
  }

  // Satispay
  const date = statementDate(get(row, 'date'))
  const amount = statementAmount(get(row, 'amount'))
  if (amount === 0) return 'skip'
  if (!date || amount === null) return null
  const name = text(cell(row, header, 'nome'))
  const desc = text(cell(row, header, 'descrizione'))
  const type = normalizeKey(get(row, 'kind'))
  const kind: StatementKind =
    type.includes('ricarica') || type.includes('prelievo') || type.includes('trasferiment') || isSatispayTopUp(`${name} ${desc}`, amount)
      ? 'transfer'
      : amount < 0
        ? 'expense'
        : 'income'
  return {
    date,
    signed: amount,
    kind,
    account: DEFAULT_ACCOUNT.satispay,
    currency: parseCurrency(get(row, 'currency')) ?? 'EUR',
    description: [name, desc && desc !== name ? desc : ''].filter(Boolean).join(' · '),
    status,
    id: text(get(row, 'id')),
  }
}

/** Ricarica di Satispay dal conto bancario: entrata con «Ricarica Satispay» nella descrizione. */
function isSatispayTopUp(description: string, signed: number): boolean {
  return signed > 0 && /ricarica\s+satispay/i.test(description)
}

// ---------------------------------------------------------------------------
// Associazione dei conti
// ---------------------------------------------------------------------------

const accountWords = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/**
 * Propone il conto dell'app per un conto rilevato nell'estratto: prima per nome o alias,
 * poi per parole chiave (es. «Revolut Deposito» → un conto con «deposito» o «vacanze»).
 */
export function suggestAccount(label: string, accounts: { name: string; aliases?: string[] }[]): string {
  const key = normalizeKey(label)
  const byName = accounts.find((a) => [a.name, ...(a.aliases ?? [])].some((n) => normalizeKey(n) === key))
  if (byName) return byName.name
  const words = accountWords(label)
  const has = (a: { name: string; aliases?: string[] }, re: RegExp) => [a.name, ...(a.aliases ?? [])].some((n) => re.test(accountWords(n)))
  if (/deposito|savings/.test(words)) {
    const brand = words.split(/\s+/)[0]
    const pocket = accounts.find((a) => has(a, /deposit|vacanz|risparm|salvadanai|pocket|vault/) && has(a, new RegExp(brand)))
      ?? accounts.find((a) => has(a, /deposit|vacanz|risparm|salvadanai/))
    return pocket?.name ?? ''
  }
  const compact = key.replace(/\s/g, '')
  const partial = accounts.find((a) => {
    const n = normalizeKey(a.name)
    return n.length >= 4 && (compact.includes(n) || n.includes(compact)) && !has(a, /deposit|vacanz|risparm/)
  })
  return partial?.name ?? ''
}

// ---------------------------------------------------------------------------
// Confronto
// ---------------------------------------------------------------------------

/** Finestra (giorni) per le date sfasate: come nel notebook. */
export const NEAR_DAYS = 3
/** Finestra (giorni) entro cui due movimenti con importo diverso possono essere la stessa operazione. */
const AMOUNT_MISMATCH_DAYS = 1
/**
 * Differenza d'importo considerata «stessa operazione» anche con descrizioni diverse (commissioni,
 * arrotondamenti): al più 50 centesimi e al più il 10% dell'importo, così due spese piccole e diverse
 * (es. 0,20 € e 0,60 €) non passano per un errore di battitura.
 */
const SMALL_DIFF = 50
const SMALL_DIFF_RATIO = 0.1
const MAX_GROUP = 5
const MAX_GROUP_CANDIDATES = 14
/** File dello stesso conto separati da al più questi giorni coprono un periodo continuo. */
const PERIOD_GAP_DAYS = 7

const norm = (s: string) => s.replace(/^[^\p{L}\p{N}]+/u, '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('it')

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000)
}

/** Parole che non distinguono un'operazione da un'altra: tipo di pagamento, valute, preposizioni, forme societarie. */
const STOPWORDS = new Set([
  'pagamento', 'pagamenti', 'payment', 'carta', 'card', 'bonifico', 'bonifici', 'sepa', 'pos', 'addebito', 'accredito',
  'acquisto', 'operazione', 'transazione', 'transaction', 'trasferimento', 'transfer', 'conto', 'account',
  'eur', 'euro', 'usd', 'gbp', 'chf', 'the', 'and', 'from', 'per', 'con', 'del', 'della', 'dei', 'dal', 'dalla',
  'sul', 'sulla', 'alla', 'allo', 'presso', 'via', 'srl', 'spa', 'snc', 'sas', 'ltd', 'inc', 'gmbh', 'www', 'com',
])

interface DescriptionProfile {
  /** Parole significative concatenate. */
  key: string
  tokens: Set<string>
}
const profiles = new Map<string, DescriptionProfile>()

function profile(description: string): DescriptionProfile {
  let p = profiles.get(description)
  if (!p) {
    const words = description.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().match(/[a-z0-9]+/g) ?? []
    const significant = words.filter((w) => w.length >= 3 && !/^\d+$/.test(w) && !STOPWORDS.has(w))
    p = { key: significant.join(''), tokens: new Set(significant) }
    if (profiles.size > 5000) profiles.clear()
    profiles.set(description, p)
  }
  return p
}

/**
 * Descrizioni della stessa controparte: uguali, una contenuta nell'altra (es. «Conad» e «CONAD
 * SUPERSTORE»), oppure con almeno metà delle parole significative in comune rispetto alla descrizione
 * più lunga. Numeri (anni, codici carta) e parole generiche («pagamento», «carta», «EUR», «conto»…) non contano.
 */
export function descriptionsMatch(a: string, b: string): boolean {
  const left = profile(a)
  const right = profile(b)
  if (!left.key || !right.key) return false
  if (left.key === right.key || (Math.min(left.key.length, right.key.length) >= 4 && (left.key.includes(right.key) || right.key.includes(left.key)))) return true
  const overlap = [...left.tokens].filter((t) => right.tokens.has(t)).length
  return overlap / Math.max(left.tokens.size, right.tokens.size) >= 0.5
}

/** Movimenti del foglio scomposti per conto: un trasferimento ha un lato in uscita e uno in entrata. */
export function ledgerSides(operations: Operation[]): LedgerSide[] {
  const sides: LedgerSide[] = []
  for (const op of operations) {
    if (op.kind === 'transfer') {
      sides.push({ op, account: op.account, direction: 'out', amount: op.amount, currency: op.currency })
      if (op.toAccount) sides.push({ op, account: op.toAccount, direction: 'in', amount: op.toAmount || op.amount, currency: op.toCurrency || op.currency })
    } else {
      sides.push({ op, account: op.account, direction: op.kind === 'income' ? 'in' : 'out', amount: op.amount, currency: op.currency })
    }
  }
  return sides
}

const signedAmount = (s: StatementRow) => (s.direction === 'out' ? -s.amount : s.amount)
const sideKey = (s: LedgerSide) => `${s.op.id}|${s.direction}`
/**
 * Identità di una riga dell'estratto. Gli interessi aggregati di un mese con lo stesso importo sono
 * la stessa riga da qualunque estratto provengano (es. gli interessi del Deposito sono sia
 * nell'estratto Revolut sia in quello dei depositi): così non vengono contati due volte. Con importi
 * diversi restano distinti, perché i due file possono coprire parti diverse del mese.
 */
export const statementKey = (s: StatementRow) =>
  s.interest ? `interessi|${norm(s.account)}|${s.currency}|${s.direction}|${s.date.slice(0, 7)}|${s.amount}` : `${s.provider}|${s.id}`
export const itemKey = (item: Pick<ReconciliationItem, 'statements' | 'sides'>) =>
  item.statements.length ? item.statements.map(statementKey).join('+') : item.sides.map((s) => `ledger|${sideKey(s)}`).join('+')

// ---- Abbinamento uno a uno ---------------------------------------------------------

/** Costo di una coppia, confrontato in ordine lessicografico (più basso = più plausibile). */
type Cost = number[]

function compareCost(a: Cost, b: Cost): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0)
    if (d) return d
  }
  return 0
}

/**
 * Assegnazione di costo minimo (algoritmo ungherese, O(n²·m)) di una matrice n × m con n ≤ m:
 * per ogni riga, la colonna assegnata.
 */
function hungarian(cost: number[][]): number[] {
  const n = cost.length
  const m = cost[0].length
  const u = new Array<number>(n + 1).fill(0)
  const v = new Array<number>(m + 1).fill(0)
  const p = new Array<number>(m + 1).fill(0)
  const way = new Array<number>(m + 1).fill(0)
  for (let i = 1; i <= n; i++) {
    p[0] = i
    let j0 = 0
    const minv = new Array<number>(m + 1).fill(Infinity)
    const used = new Array<boolean>(m + 1).fill(false)
    do {
      used[j0] = true
      const i0 = p[j0]
      let delta = Infinity
      let j1 = 0
      for (let j = 1; j <= m; j++) {
        if (used[j]) continue
        const cur = cost[i0 - 1][j - 1] - u[i0] - v[j]
        if (cur < minv[j]) {
          minv[j] = cur
          way[j] = j0
        }
        if (minv[j] < delta) {
          delta = minv[j]
          j1 = j
        }
      }
      for (let j = 0; j <= m; j++) {
        if (used[j]) {
          u[p[j]] += delta
          v[j] -= delta
        } else minv[j] -= delta
      }
      j0 = j1
    } while (p[j0] !== 0)
    do {
      const j1 = way[j0]
      p[j0] = p[j1]
      j0 = j1
    } while (j0)
  }
  const assignment = new Array<number>(n).fill(-1)
  for (let j = 1; j <= m; j++) if (p[j]) assignment[p[j] - 1] = j - 1
  return assignment
}

/**
 * Abbinamento uno a uno ottimo tra `left` e `right`: il massimo numero di coppie e, a parità di
 * numero, le coppie più plausibili (somma minima dei ranghi dei costi). `cost` restituisce null per
 * le coppie non ammesse. A differenza di una scelta riga per riga, una riga non «ruba» il candidato
 * che serviva a un'altra. Il grafo è diviso in componenti connesse, ciascuna risolta a parte.
 */
function optimalPairs<A, B>(left: A[], right: B[], cost: (a: A, b: B) => Cost | null): { a: A; b: B }[] {
  interface Edge { i: number; j: number; cost: Cost }
  const edges: Edge[] = []
  left.forEach((a, i) =>
    right.forEach((b, j) => {
      const c = cost(a, b)
      if (c) edges.push({ i, j, cost: c })
    }),
  )
  if (!edges.length) return []

  // Componenti connesse (union-find): i nodi di destra seguono quelli di sinistra.
  const parent = Array.from({ length: left.length + right.length }, (_, k) => k)
  const find = (k: number) => {
    let root = k
    while (parent[root] !== root) root = parent[root]
    while (parent[k] !== root) [parent[k], k] = [root, parent[k]]
    return root
  }
  for (const e of edges) parent[find(e.i)] = find(left.length + e.j)
  const components = new Map<number, Edge[]>()
  for (const e of edges) {
    const root = find(e.i)
    components.set(root, [...(components.get(root) ?? []), e])
  }

  const pairs: { a: A; b: B }[] = []
  for (const list of components.values()) {
    // Ranghi dei costi (0 = coppia più plausibile): interi piccoli, quindi aritmetica esatta.
    const sorted = [...list].sort((x, y) => compareCost(x.cost, y.cost))
    const rank = new Map<Edge, number>()
    let r = 0
    sorted.forEach((e, k) => {
      if (k && compareCost(sorted[k - 1].cost, e.cost)) r++
      rank.set(e, r)
    })
    const lefts = [...new Set(list.map((e) => e.i))]
    const rights = [...new Set(list.map((e) => e.j))]
    // Una coppia non ammessa costa più di qualunque insieme di coppie ammesse: così si massimizza
    // prima il numero di coppie e solo dopo la plausibilità.
    const forbidden = (r + 1) * Math.min(lefts.length, rights.length) + 1
    const transpose = lefts.length > rights.length
    const rowsIdx = new Map((transpose ? rights : lefts).map((x, k) => [x, k]))
    const colsIdx = new Map((transpose ? lefts : rights).map((x, k) => [x, k]))
    const matrix = [...rowsIdx.keys()].map(() => new Array<number>(colsIdx.size).fill(forbidden))
    for (const e of list) {
      const [row, col] = transpose ? [rowsIdx.get(e.j)!, colsIdx.get(e.i)!] : [rowsIdx.get(e.i)!, colsIdx.get(e.j)!]
      matrix[row][col] = rank.get(e)!
    }
    const rowKeys = [...rowsIdx.keys()]
    const colKeys = [...colsIdx.keys()]
    hungarian(matrix).forEach((col, row) => {
      if (col < 0 || matrix[row][col] === forbidden) return
      const [i, j] = transpose ? [colKeys[col], rowKeys[row]] : [rowKeys[row], colKeys[col]]
      pairs.push({ a: left[i], b: right[j] })
    })
  }
  return pairs
}

// ---- Gruppi (una voce = somma di più voci) --------------------------------------------

/** Elementi di un gruppo coerenti tra loro: tutti nello stesso giorno, oppure tutti della stessa controparte. */
function coherentGroup(items: { date: string; description: string }[]): boolean {
  return items.every((x) => x.date === items[0].date) || items.every((x) => descriptionsMatch(x.description, items[0].description))
}

/**
 * Sottoinsieme (2..MAX_GROUP elementi, tra i primi MAX_GROUP_CANDIDATES) con somma esattamente
 * uguale a `target` e formato da elementi coerenti. Con 14 candidati i sottoinsiemi possibili sono
 * oltre 3.400, quindi una somma esatta può essere una coincidenza: se esistono due sottoinsiemi non
 * equivalenti (stessi importi, date e descrizioni) l'abbinamento è ambiguo e non viene fatto.
 */
function uniqueSubsetSum<T>(items: T[], amountOf: (x: T) => number, signature: (x: T) => string, coherent: (xs: T[]) => boolean, target: number): T[] | null {
  const pool = items.slice(0, MAX_GROUP_CANDIDATES)
  const pick: T[] = []
  const state: { found: T[] | null; signature: string; ambiguous: boolean } = { found: null, signature: '', ambiguous: false }
  /** true = ricerca conclusa (ambiguità trovata). */
  const search = (start: number, left: number): boolean => {
    if (left === 0 && pick.length >= 2) {
      if (!coherent(pick)) return false
      const sig = pick.map(signature).sort().join('+')
      if (!state.found) {
        state.found = [...pick]
        state.signature = sig
        return false
      }
      if (sig === state.signature) return false
      state.ambiguous = true
      return true
    }
    if (left <= 0 || pick.length >= MAX_GROUP) return false
    for (let i = start; i < pool.length; i++) {
      pick.push(pool[i])
      const done = search(i + 1, left - amountOf(pool[i]))
      pick.pop()
      if (done) return true
    }
    return false
  }
  search(0, target)
  return state.ambiguous ? null : state.found
}

// ---- Confronto -------------------------------------------------------------------------

export interface Period {
  from: string
  to: string
}

/** Estende il periodo coperto dal file della riga (le righe degli interessi non lo definiscono). */
function extendPeriod(periods: Map<string, Period>, s: StatementRow) {
  if (s.interest) return
  const file = s.file ?? s.provider
  const period = periods.get(file)
  periods.set(file, period ? { from: s.date < period.from ? s.date : period.from, to: s.date > period.to ? s.date : period.to } : { from: s.date, to: s.date })
}

/**
 * Movimenti confrontabili con gli estratti. I saveback (entrata «Saveback» + acquisto della stessa
 * cifra) si compensano e non muovono denaro: gli estratti non li riportano, quindi si escludono.
 */
const comparableSides = (operations: Operation[]) => ledgerSides(operations.filter((op) => !isSavebackOp(op)))

/** Unisce i periodi dei file che si sovrappongono o sono separati da al più PERIOD_GAP_DAYS giorni. */
function mergePeriods(periods: Period[]): Period[] {
  const merged: Period[] = []
  for (const p of [...periods].sort((a, b) => a.from.localeCompare(b.from))) {
    const last = merged[merged.length - 1]
    if (last && daysBetween(p.from, last.to) <= PERIOD_GAP_DAYS) {
      if (p.to > last.to) last.to = p.to
    } else merged.push({ ...p })
  }
  return merged
}

/**
 * Confronta le righe degli estratti (con `account` già associato al conto dell'app)
 * con i movimenti del foglio. Per ogni conto vengono considerati solo i movimenti nei periodi
 * coperti dagli estratti: ogni file copre dalla sua prima alla sua ultima riga, e i file
 * separati da un intervallo lungo non coprono i giorni in mezzo. Con `since` le righe
 * dell'estratto precedenti a quella data (di solito il primo movimento del foglio) vengono ignorate.
 *
 * Ordine dei controlli (dal più al meno sicuro):
 *  1. stesso importo e verso, data uguale (corrisponde) o sfasata di al più NEAR_DAYS giorni
 *     (data diversa), con un abbinamento globale che massimizza le coppie;
 *  2. una riga dell'estratto = somma di più movimenti coerenti del foglio (o viceversa), solo se
 *     la scomposizione è unica → corrisponde (gruppo);
 *  3. data vicina e importo quasi uguale (o stessa descrizione) → importo diverso;
 *  4. il resto: manca nel foglio / manca nell'estratto.
 */
export function reconcileStatements(operations: Operation[], statements: StatementRow[], options: { since?: string } = {}): ReconciliationItem[] {
  const results: ReconciliationItem[] = []
  const byAccount = new Map<string, { rows: StatementRow[]; periods: Map<string, Period> }>()
  const seen = new Map<string, number>()
  for (const s of statements) {
    // Come nel notebook: le operazioni precedenti al primo movimento del foglio non si confrontano.
    if (options.since && s.date < options.since) continue
    const account = norm(s.account)
    const entry = byAccount.get(account) ?? { rows: [], periods: new Map<string, Period>() }
    byAccount.set(account, entry)
    // Periodo coperto da ciascun file, contando anche le sue righe duplicate. Le righe degli interessi
    // non lo definiscono: un file può riportare di un conto solo gli interessi (es. il Deposito
    // nell'estratto principale Revolut, che ne omette i giroconti), e in quel caso non elenca i movimenti.
    extendPeriod(entry.periods, s)

    const key = statementKey(s)
    const times = seen.get(key) ?? 0
    seen.set(key, times + 1)
    if (times) {
      results.push({ key: `${key}|duplicate${times > 1 ? `|${times}` : ''}`, status: 'duplicate', statements: [s], sides: [] })
      continue
    }
    entry.rows.push(s)
  }

  const allSides = comparableSides(operations)
  for (const [account, { rows, periods }] of byAccount) {
    const coverage = mergePeriods([...periods.values()])
    // Candidati: movimenti nei periodi coperti o vicini a una riga (anche di interessi), con NEAR_DAYS giorni di margine.
    const near = (date: string) =>
      coverage.some((p) => daysBetween(p.from, date) <= NEAR_DAYS && daysBetween(date, p.to) <= NEAR_DAYS) ||
      rows.some((r) => Math.abs(daysBetween(r.date, date)) <= NEAR_DAYS)
    const inside = (date: string) => coverage.some((p) => date >= p.from && date <= p.to)
    const sides = allSides.filter((s) => norm(s.account) === account && near(s.op.date))
    results.push(...reconcileAccount(rows, sides, inside))
  }

  const order: Record<ReconciliationStatus, number> = { amount_mismatch: 0, missing_in_general: 1, missing_in_statement: 2, date_mismatch: 3, duplicate: 4, matched_group: 5, matched: 6 }
  const dateOf = (i: ReconciliationItem) => i.statements[0]?.date ?? i.sides[0]?.op.date ?? ''
  return results.sort((a, b) => order[a.status] - order[b.status] || dateOf(a).localeCompare(dateOf(b)))
}

export interface AccountCoverage {
  /** Conto dell'app (come scritto nelle righe dell'estratto già associate). */
  account: string
  /** Periodi coperti dagli estratti caricati per il conto. */
  periods: Period[]
  /** Movimenti del conto che il confronto non ha potuto verificare: fuori dai periodi coperti. */
  unverified: LedgerSide[]
}

/**
 * Per ogni conto degli estratti: i periodi coperti e i movimenti dell'app rimasti fuori dal
 * confronto (né abbinati né segnalati), così che un esito «tutto torna» non nasconda nulla.
 */
export function accountCoverage(operations: Operation[], statements: StatementRow[], items: ReconciliationItem[], options: { since?: string } = {}): AccountCoverage[] {
  const byAccount = new Map<string, { label: string; periods: Map<string, Period> }>()
  for (const s of statements) {
    if (options.since && s.date < options.since) continue
    const key = norm(s.account)
    const entry = byAccount.get(key) ?? { label: s.account, periods: new Map<string, Period>() }
    byAccount.set(key, entry)
    extendPeriod(entry.periods, s)
  }
  const used = new Set(items.flatMap((i) => i.sides.map(sideKey)))
  const sides = comparableSides(operations)
  return [...byAccount].map(([key, { label, periods }]) => ({
    account: label,
    periods: mergePeriods([...periods.values()]),
    unverified: sides.filter((l) => norm(l.account) === key && !used.has(sideKey(l))).sort((a, b) => a.op.date.localeCompare(b.op.date)),
  }))
}

function reconcileAccount(rows: StatementRow[], sides: LedgerSide[], inPeriod: (date: string) => boolean): ReconciliationItem[] {
  const out: ReconciliationItem[] = []
  const usedS = new Set<StatementRow>()
  const usedL = new Set<string>()
  const freeSides = () => sides.filter((l) => !usedL.has(sideKey(l)))
  const freeRows = () => rows.filter((s) => !usedS.has(s))
  const compatible = (s: StatementRow, l: LedgerSide) => s.direction === l.direction && s.currency === l.currency
  const push = (status: ReconciliationStatus, st: StatementRow[], ls: LedgerSide[], extra: Partial<ReconciliationItem> = {}) => {
    st.forEach((s) => usedS.add(s))
    ls.forEach((l) => usedL.add(sideKey(l)))
    const item = { status, statements: st, sides: ls, ...extra } as ReconciliationItem
    item.key = itemKey(item)
    out.push(item)
  }
  /**
   * Coppia uno a uno. Si segnala quando l'estratto riconosce con certezza un trasferimento tra conti
   * (ricarica, salvadanaio, cambio valuta) ma il foglio lo registra come entrata o uscita: i totali
   * di entrate e uscite ne risultano falsati. Il caso inverso non si segnala, perché l'estratto non
   * può sapere se un bonifico va a un altro conto della stessa persona.
   */
  const pair = (status: ReconciliationStatus, s: StatementRow, l: LedgerSide, extra: Partial<ReconciliationItem> = {}) =>
    push(status, [s], [l], { ...extra, ...(s.kind === 'transfer' && l.op.kind !== 'transfer' ? { kindMismatch: true } : {}) })
  const sameCounterpart = (s: StatementRow, l: LedgerSide) => descriptionsMatch(s.description, l.op.description)

  // 1. Stesso importo e verso: prima il massimo numero di coppie, poi la data più vicina, poi la descrizione simile.
  const sameAmount = optimalPairs(rows, sides, (s, l) => {
    if (!compatible(s, l) || l.amount !== s.amount) return null
    const days = Math.abs(daysBetween(s.date, l.op.date))
    return days <= NEAR_DAYS ? [days, sameCounterpart(s, l) ? 0 : 1] : null
  })
  for (const { a: s, b: l } of sameAmount) {
    const shift = daysBetween(s.date, l.op.date)
    if (shift === 0) pair('matched', s, l)
    else pair('date_mismatch', s, l, { dateDifference: shift })
  }

  // Nei gruppi la data può essere sfasata (come nel notebook, ±NEAR_DAYS): si riporta lo scarto maggiore.
  const groupShift = (shifts: number[]) => {
    const max = shifts.reduce((m, d) => (Math.abs(d) > Math.abs(m) ? d : m), 0)
    return max ? { dateDifference: max } : {}
  }
  const sideSignature = (l: LedgerSide) => `${l.amount}|${l.op.date}|${normalizeKey(l.op.description)}`
  const rowSignature = (s: StatementRow) => `${s.amount}|${s.date}|${normalizeKey(s.description)}`
  // 2a. Una riga dell'estratto divisa in più voci nel foglio (es. spesa divisa tra categorie)
  for (const s of freeRows()) {
    const near = freeSides()
      .filter((l) => compatible(s, l) && l.amount < s.amount && Math.abs(daysBetween(s.date, l.op.date)) <= NEAR_DAYS)
      .sort((a, b) => Math.abs(daysBetween(s.date, a.op.date)) - Math.abs(daysBetween(s.date, b.op.date)))
    const coherent = (ls: LedgerSide[]) => coherentGroup(ls.map((l) => ({ date: l.op.date, description: l.op.description })))
    const group = uniqueSubsetSum(near, (l) => l.amount, sideSignature, coherent, s.amount)
    if (group) push('matched_group', [s], group, groupShift(group.map((l) => daysBetween(s.date, l.op.date))))
  }
  // 2b. Più righe dell'estratto registrate come una sola voce (es. più caffè in un'unica spesa)
  for (const l of freeSides()) {
    const near = freeRows()
      .filter((s) => compatible(s, l) && s.amount < l.amount && Math.abs(daysBetween(s.date, l.op.date)) <= NEAR_DAYS)
      .sort((a, b) => Math.abs(daysBetween(a.date, l.op.date)) - Math.abs(daysBetween(b.date, l.op.date)))
    const group = uniqueSubsetSum(near, (s) => s.amount, rowSignature, coherentGroup, l.amount)
    if (group) push('matched_group', group, [l], groupShift(group.map((s) => daysBetween(s.date, l.op.date))))
  }

  // 3. Importo diverso: data vicina e differenza piccola, oppure stessa controparte.
  //    Tra più candidati: prima la stessa controparte, poi la differenza minore, poi la data più vicina.
  const amountMismatches = optimalPairs(freeRows(), freeSides(), (s, l) => {
    if (!compatible(s, l)) return null
    const days = Math.abs(daysBetween(s.date, l.op.date))
    if (days > AMOUNT_MISMATCH_DAYS) return null
    const diff = Math.abs(l.amount - s.amount)
    const larger = Math.max(s.amount, l.amount)
    const same = sameCounterpart(s, l)
    const close = diff <= Math.min(SMALL_DIFF, larger * SMALL_DIFF_RATIO)
    if (!close && !(same && diff <= larger / 2)) return null
    return [same ? 0 : 1, diff, days]
  })
  for (const { a: s, b: l } of amountMismatches) {
    pair('amount_mismatch', s, l, { amountDifference: s.amount - l.amount, dateDifference: daysBetween(s.date, l.op.date) })
  }

  // 4. Rimasti. I movimenti del foglio nei giorni di margine fuori dai periodi coperti non vengono
  //    segnalati: appartengono, con ogni probabilità, al periodo dell'estratto precedente o successivo.
  for (const s of freeRows()) push('missing_in_general', [s], [])
  for (const l of freeSides()) if (inPeriod(l.op.date)) push('missing_in_statement', [], [l])
  return out
}

// ---------------------------------------------------------------------------
// Proposte per le voci mancanti
// ---------------------------------------------------------------------------

export interface EntrySuggestion {
  kind: StatementKind
  expenseType?: ExpenseType
  account: string
  toAccount: string
  category: string
  subcategory: string
  description: string
  date: string
  amount: number
  /** Valuta di `amount` riferita a `account`; assente quando l'importo è quello accreditato su `toAccount`. */
  currency?: string
}

/**
 * Voce da aggiungere al foglio per una riga dell'estratto mancante. Categoria, tipologia e
 * (per i trasferimenti) l'altro conto vengono copiati dal movimento passato più recente con
 * descrizione simile e compatibile con il verso della riga, se esiste.
 *
 * Eccezione: una ricarica di Satispay è sempre un trasferimento dal conto bancario
 * (`bankAccount`, di default «Conto») a Satispay, senza descrizione.
 */
export function suggestEntry(s: StatementRow, operations: Operation[], options: { bankAccount?: string } = {}): EntrySuggestion {
  if (s.provider === 'satispay' && isSatispayTopUp(s.description, signedAmount(s))) {
    return { kind: 'transfer', account: options.bankAccount || 'Conto', toAccount: s.account, category: '', subcategory: '', description: '', date: s.date, amount: s.amount }
  }
  // Un trasferimento passato vale solo per una riga che è un trasferimento; un'entrata solo per una
  // riga in entrata e un'uscita solo per una in uscita (anche se l'estratto la considera un trasferimento).
  const flow = s.direction === 'in' ? 'income' : 'expense'
  const similar = [...operations]
    .reverse()
    .find((op) => descriptionsMatch(s.description, op.description) && (op.kind === 'transfer' ? s.kind === 'transfer' : op.kind === flow))
  const kind: StatementKind = similar?.kind ?? s.kind
  const base: EntrySuggestion = {
    kind,
    account: s.account,
    toAccount: '',
    category: '',
    subcategory: '',
    description: s.description,
    date: s.date,
    amount: s.amount,
  }
  if (kind === 'transfer') {
    // L'altro conto è il lato del trasferimento simile diverso da quello dell'estratto.
    let other = ''
    if (similar?.kind === 'transfer') {
      const here = norm(s.account)
      if (norm(similar.account) === here) other = similar.toAccount
      else if (norm(similar.toAccount) === here) other = similar.account
      else other = s.direction === 'in' ? similar.account : similar.toAccount
      if (norm(other) === here) other = ''
    }
    // In entrata l'importo è quello accreditato su `s.account` (`toAccount`): la valuta del conto di origine non è nota.
    return s.direction === 'in' ? { ...base, account: other, toAccount: s.account } : { ...base, toAccount: other, currency: s.currency }
  }
  return {
    ...base,
    currency: s.currency,
    category: similar && similar.kind !== 'transfer' ? similar.category : '',
    subcategory: similar && similar.kind !== 'transfer' ? similar.subcategory : '',
    expenseType: kind === 'expense' ? (similar?.kind === 'expense' ? similar.expenseType : s.expenseType ?? 'additional') : undefined,
  }
}
