import { normalizeKey } from './parsers.js'

/**
 * Lettura "a colonne" del cedolino.
 *
 * Il testo del PDF arriva come righe di celle posizionate (x di inizio e di fine).
 * Le tabelle del cedolino (voci del mese, ratei, progressivi, elementi della
 * retribuzione) hanno un'intestazione: ogni numero viene assegnato alla colonna la
 * cui intestazione inizia più a destra ma non oltre il numero stesso. Così i valori
 * restano al loro posto anche se una colonna è vuota, se ne compare una nuova
 * (es. "Residuo AP" a inizio anno) o se cambia l'ordine delle voci.
 *
 * Le righe possono anche essere semplici stringhe (vecchi test, PDF senza
 * posizioni): in quel caso si usa la grammatica delle voci Zucchetti
 * (base, riferimento + unità, importo; importi figurativi tra parentesi).
 */

export interface PdfTextCell {
  /** Inizio del testo (coordinate PDF). */
  x: number
  /** Fine del testo; se ignota uguale a x. */
  right: number
  text: string
}

export interface PdfTextLine {
  page: number
  y: number
  cells: PdfTextCell[]
}

/** Riga in ingresso: con posizioni (lettura dal PDF) o solo testo. */
export type PayslipLineInput = string | PdfTextLine

export interface Token {
  text: string
  /** Posizione stimata del token (null se la riga non ha posizioni). */
  x: number | null
  right: number | null
}

export interface PayslipLine {
  text: string
  tokens: Token[]
  positioned: boolean
}

/** Frammento di testo come lo restituisce pdf.js (getTextContent). */
export interface PdfTextItem {
  str: string
  /** Matrice di trasformazione: [4] = x, [5] = y, [3] ≈ altezza del carattere. */
  transform: number[]
  width: number
}

/** Distanza verticale massima tra due frammenti consecutivi della stessa riga. */
const LINE_GAP = 2.05

/**
 * Ricostruisce le righe di una pagina dai frammenti di pdf.js: ordina per y
 * (dall'alto) e unisce i frammenti consecutivi distanti meno di LINE_GAP, così
 * il risultato non dipende dall'ordine in cui il PDF scrive il testo. Scarta i
 * duplicati del finto grassetto. Le pagine restano in sequenza.
 */
export function buildPdfLines(pages: readonly (readonly PdfTextItem[])[]): PdfTextLine[] {
  const lines: PdfTextLine[] = []
  pages.forEach((items, pageIndex) => {
    const sorted = items
      .filter((item) => item.str.trim())
      .map((item) => ({ x: item.transform[4], y: item.transform[5], right: item.transform[4] + Math.max(0, item.width || 0), text: item.str }))
      .sort((a, b) => b.y - a.y || a.x - b.x)
    let current: { y: number; lastY: number; cells: PdfTextCell[] } | null = null
    const groups: { y: number; cells: PdfTextCell[] }[] = []
    for (const item of sorted) {
      if (!current || current.lastY - item.y >= LINE_GAP) {
        current = { y: item.y, lastY: item.y, cells: [] }
        groups.push(current)
      }
      current.lastY = item.y
      // Alcuni cedolini simulano il grassetto ristampando lo stesso testo quasi
      // sovrapposto: si scarta la copia (equivalente di dedupe_chars di pdfplumber).
      if (current.cells.some((other) => other.text === item.text && Math.abs(other.x - item.x) < 1.5)) continue
      current.cells.push({ x: item.x, right: item.right, text: item.text })
    }
    for (const group of groups) lines.push({ page: pageIndex + 1, y: group.y, cells: group.cells.sort((a, b) => a.x - b.x) })
  })
  return lines
}

/** Rende le righe in un formato unico, con i token e le loro posizioni stimate. */
export function toPayslipLines(input: readonly PayslipLineInput[]): PayslipLine[] {
  return input.map((line) => {
    if (typeof line === 'string') {
      const text = line.replace(/[ \t]+/g, ' ').trim()
      return { text, tokens: text ? text.split(' ').map((t) => ({ text: t, x: null, right: null })) : [], positioned: false }
    }
    const cells = [...line.cells].sort((a, b) => a.x - b.x)
    const tokens: Token[] = []
    for (const cell of cells) tokens.push(...cellTokens(cell))
    return { text: tokens.map((t) => t.text).join(' '), tokens, positioned: true }
  })
}

/** Divide una cella in token, stimando la posizione di ciascuno in proporzione ai caratteri. */
function cellTokens(cell: PdfTextCell): Token[] {
  const text = cell.text
  const width = Math.max(0, cell.right - cell.x)
  const tokens: Token[] = []
  const re = /\S+/g
  let match: RegExpExecArray | null
  while ((match = re.exec(text))) {
    const start = match.index
    const end = start + match[0].length
    tokens.push({
      text: match[0],
      x: cell.x + (text.length ? (width * start) / text.length : 0),
      right: cell.x + (text.length ? (width * end) / text.length : 0),
    })
  }
  return tokens
}

// ---- Numeri -------------------------------------------------------------------------

/** Numero del cedolino: sempre con la virgola decimale ("1.257,46000", "8,00", "12,34-"). */
const IT_NUMBER = /^-?(?:\d{1,3}(?:\.\d{3})+|\d+),\d+-?$/

export function isNumberToken(text: string): boolean {
  return IT_NUMBER.test(text.replace(/^\(|\)$/g, ''))
}

/** "1.257,46" → 1257.46; "12,34-" → -12.34 (segno in coda, usato per le rettifiche). */
export function parseItNumber(text: string): number | null {
  let clean = text.trim().replace(/^\(|\)$/g, '').replace(/[€\s]/g, '')
  let negative = false
  if (clean.endsWith('-')) {
    negative = true
    clean = clean.slice(0, -1)
  }
  if (clean.startsWith('-')) {
    negative = !negative
    clean = clean.slice(1)
  }
  if (!/^[\d.,]+$/.test(clean)) return null
  if (clean.includes(',')) clean = clean.replace(/\./g, '').replace(',', '.')
  const value = Number(clean)
  if (!Number.isFinite(value)) return null
  return negative ? -value : value
}

// ---- Colonne guidate dall'intestazione ---------------------------------------------

export interface HeaderColumn<K extends string> {
  key: K
  /** Inizio dell'intestazione (null se la riga non ha posizioni). */
  x: number | null
}

/**
 * Colonne di un'intestazione: per ogni cella/token riconosciuto da `classify`
 * prende la posizione del primo token. Le etichette su più parole ("Imp. INPS")
 * vanno passate come celle o riconosciute dal primo token.
 */
export function headerColumns<K extends string>(line: PayslipLine, classify: (text: string, rest: string) => K | null): HeaderColumn<K>[] {
  const columns: HeaderColumn<K>[] = []
  line.tokens.forEach((token, index) => {
    const rest = line.tokens.slice(index).map((t) => t.text).join(' ')
    const key = classify(token.text, rest)
    if (key && !columns.some((c) => c.key === key)) columns.push({ key, x: token.x })
  })
  return line.positioned ? columns.sort((a, b) => a.x! - b.x!) : columns
}

const hasPositions = <K extends string>(columns: readonly HeaderColumn<K>[]) => columns.length > 0 && columns.every((c) => c.x !== null)

/** Colonna di un valore: l'intestazione che inizia più a destra senza superare il valore. */
export function columnFor<K extends string>(columns: readonly HeaderColumn<K>[], x: number, tolerance = 3): K | null {
  if (!columns.length) return null
  let found: HeaderColumn<K> | null = null
  for (const column of columns) if (column.x !== null && column.x <= x + tolerance) found = column
  return (found ?? columns[0]).key
}

// ---- Voci del mese --------------------------------------------------------------------

export type VoiceColumn = 'base' | 'reference' | 'deduction' | 'competence'

export interface PayslipVoice {
  /** Codice voce Zucchetti (es. "Z00001", "F02000"), se presente. */
  code: string | null
  /** Descrizione così come appare ("Contr. base FONTE su retr.TFR"). */
  description: string
  /** Descrizione normalizzata (minuscole, solo lettere/cifre, senza "C/Ditta"). */
  key: string
  /** IMPORTO BASE (paga oraria, imponibile, …). */
  base: number | null
  /** RIFERIMENTO (ore, giorni, percentuale). */
  reference: number | null
  /** Unità del riferimento ("ORE", "GG", "%"). */
  unit: string | null
  /** Importo nella colonna TRATTENUTE. */
  deduction: number | null
  /** Importo nella colonna COMPETENZE. */
  competence: number | null
  /** Importo della voce: trattenuta, competenza o (senza posizioni) l'ultimo numero dopo il riferimento. */
  amount: number | null
  /** Importo tra parentesi: figurativo, non entra nei totali. */
  figurative: boolean
  /** Quota a carico dell'azienda ("C/Ditta"). */
  companyShare: boolean
  text: string
}

const UNIT_TOKENS = new Set(['ORE', 'GG', 'GIORNI', '%', 'H', 'ORE.', 'GG.', '€'])
const isUnit = (text: string) => UNIT_TOKENS.has(text.toUpperCase())
const isParen = (text: string) => text === '(' || text === ')'
const isValueToken = (text: string) => isNumberToken(text) || isUnit(text) || isParen(text)

/** Codice voce: 6 caratteri alfanumerici con almeno una cifra ("Z00001", "000777", "ZP0100"). */
const VOICE_CODE = /^(?=[A-Z0-9]*\d)[A-Z0-9]{5,7}$/

export function isVoiceHeader(line: PayslipLine): boolean {
  const key = normalizeKey(line.text)
  return key.includes('trattenute') && key.includes('competenze') && (key.includes('riferimento') || key.includes('importo'))
}

const VOICE_HEADER_COLUMNS = (text: string): VoiceColumn | null => {
  const key = normalizeKey(text)
  if (key.startsWith('importo')) return 'base'
  if (key.startsWith('riferim')) return 'reference'
  if (key.startsWith('trattenut')) return 'deduction'
  if (key.startsWith('competenz')) return 'competence'
  return null
}

/** Fine della tabella delle voci (piè di pagina, totali, progressivi). */
const VOICES_END = /ZUCCHETTI|CONGUAGLIO|PROGRESSIVI|TOTALE\s*s?\s*COMPETENZE|TOTALE\s*s?\s*TRATTENUTE|NETTO\s*s?\s*DEL|^RATEI\b/i

/** Righe che sembrano voci (codice in testa, eventualmente dopo gli asterischi). */
const looksLikeVoice = (line: PayslipLine) => {
  const tokens = line.tokens.filter((t) => t.text !== '*')
  return tokens.length >= 2 && VOICE_CODE.test(tokens[0].text)
}

/**
 * Tutte le voci del mese. Se l'intestazione delle colonne è riconosciuta usa le
 * posizioni; altrimenti prende le righe che iniziano con un codice voce.
 */
export function parseVoices(lines: readonly PayslipLine[]): { voices: PayslipVoice[]; positioned: boolean } {
  const voices: PayslipVoice[] = []
  let positioned = false
  let columns: HeaderColumn<VoiceColumn>[] | null = null
  let inTable = false
  for (const line of lines) {
    if (isVoiceHeader(line)) {
      columns = headerColumns(line, VOICE_HEADER_COLUMNS)
      if (columns.length < 3 || !hasPositions(columns)) columns = null
      positioned ||= columns !== null
      inTable = true
      continue
    }
    if (inTable && VOICES_END.test(line.text)) {
      inTable = false
      continue
    }
    if (!inTable && !looksLikeVoice(line)) continue
    const voice = parseVoice(line, inTable ? columns : null)
    if (voice) voices.push(voice)
  }
  return { voices, positioned }
}

export function parseVoice(line: PayslipLine, columns: readonly HeaderColumn<VoiceColumn>[] | null): PayslipVoice | null {
  const tokens = line.tokens.filter((t) => t.text !== '*')
  if (!tokens.length) return null
  // Inizio dei valori: da lì in poi solo numeri, unità e parentesi, e si parte da un numero o "(".
  let start = tokens.length
  while (start > 0 && isValueToken(tokens[start - 1].text)) start--
  while (start < tokens.length && isUnit(tokens[start].text)) start++
  const head = tokens.slice(0, start)
  const tail = tokens.slice(start)
  if (!tail.some((t) => isNumberToken(t.text))) {
    // Voce senza importi (rara): utile solo se ha almeno una descrizione.
    if (!head.length) return null
  }
  let code: string | null = null
  let descTokens = head
  if (descTokens.length && VOICE_CODE.test(descTokens[0].text)) {
    code = descTokens[0].text
    descTokens = descTokens.slice(1)
  }
  if (descTokens[0]?.text === '-') descTokens = descTokens.slice(1)
  const description = descTokens.map((t) => t.text).join(' ').trim()
  if (!description) return null
  const companyShare = /c\/\s*ditta/i.test(description)
  const key = normalizeKey(description.replace(/c\/\s*ditta/gi, ''))

  const voice: PayslipVoice = {
    code,
    description,
    key,
    base: null,
    reference: null,
    unit: null,
    deduction: null,
    competence: null,
    amount: null,
    figurative: false,
    companyShare,
    text: line.text,
  }

  // Numeri con eventuale unità e flag "tra parentesi".
  const values: { value: number; token: Token; unit: string | null; inParens: boolean }[] = []
  let depth = 0
  tail.forEach((token, index) => {
    const raw = token.text
    if (raw === '(') return void depth++
    if (raw === ')') return void (depth = Math.max(0, depth - 1))
    if (!isNumberToken(raw)) return
    const value = parseItNumber(raw)
    if (value === null) return
    const next = tail[index + 1]?.text
    values.push({ value, token, unit: next && isUnit(next) && !isParen(next) ? next.toUpperCase() : null, inParens: depth > 0 || (raw.startsWith('(') && raw.endsWith(')')) })
  })
  if (values.some((v) => v.inParens)) voice.figurative = true

  const usePositions = columns && columns.length >= 3 && values.every((v) => v.token.x !== null)
  if (usePositions) {
    for (const item of values) {
      const column = columnFor(columns!, item.token.x!)
      if (column === 'reference') {
        voice.reference = item.value
        voice.unit = item.unit
      } else if (column === 'base') voice.base = item.value
      else if (column === 'deduction') voice.deduction = item.value
      else if (column === 'competence') voice.competence = item.value
    }
    voice.amount = voice.deduction ?? voice.competence
  } else {
    // Grammatica: [base] [riferimento UNITÀ] [importo]. Senza unità: [base] importo.
    const refIndex = values.findIndex((v) => v.unit !== null)
    if (refIndex >= 0) {
      voice.reference = values[refIndex].value
      voice.unit = values[refIndex].unit
      if (refIndex > 0) voice.base = values[refIndex - 1].value
      if (refIndex < values.length - 1) voice.amount = values[values.length - 1].value
    } else if (values.length === 1) {
      voice.amount = values[0].value
    } else if (values.length >= 2) {
      voice.base = values[0].value
      voice.amount = values[values.length - 1].value
    }
  }
  return voice
}

// ---- Tabelle con intestazione: ratei e progressivi ----------------------------------------

export interface RateoRow {
  label: string
  key: string
  residual: number | null
  accrued: number | null
  used: number | null
  balance: number | null
  unit: string | null
}

type RateoColumn = 'residual' | 'accrued' | 'used' | 'balance'

const RATEI_HEADER_COLUMNS = (text: string): RateoColumn | null => {
  const key = normalizeKey(text)
  if (key.startsWith('residuo')) return 'residual'
  if (key.startsWith('maturat')) return 'accrued'
  if (key.startsWith('godut') || key.startsWith('fruit')) return 'used'
  if (key.startsWith('saldo') || key.startsWith('residu')) return 'balance'
  return null
}

const RATEI_END = /NETTO\s*s?\s*DEL|COMUNICAZIONI|ZUCCHETTI/i
const NOT_A_RATEO = /^(TOTALE|ARROTONDAMENTO|NETTO|RATEI|T\.F\.R)/i

/**
 * Righe dei ratei (Ferie, Perm.Ex-Fs, ROL…) sotto l'intestazione
 * "Residuo AP / Maturato / Goduto / Saldo".
 */
export function parseRatei(lines: readonly PayslipLine[]): RateoRow[] {
  const headerIndex = lines.findIndex((line) => {
    const key = normalizeKey(line.text)
    return key.includes('maturat') && key.includes('saldo')
  })
  if (headerIndex === -1) {
    // Intestazione non trovata: righe che iniziano con un rateo noto, valori in ordine.
    return lines.filter((line) => RATEO_LABEL.test(line.text) && !looksLikeVoice(line)).flatMap((line) => {
      const row = parseRateoRow(line, [], Infinity)
      return row ? [row] : []
    })
  }
  const columns = headerColumns(lines[headerIndex], RATEI_HEADER_COLUMNS)
  // "Maturato / Goduto / Residuo": senza una colonna "Saldo" l'ultimo residuo è il saldo.
  const last = columns[columns.length - 1]
  if (last?.key === 'residual' && !columns.some((c) => c.key === 'balance') && columns.length > 1) last.key = 'balance'
  const positioned = columns.length >= 2 && hasPositions(columns)
  // Fine della tabella: ultima colonna + margine (oltre ci sono i totali del cedolino).
  const maxX = positioned ? last.x! + 90 : Infinity
  const rows: RateoRow[] = []
  for (const line of lines.slice(headerIndex + 1)) {
    if (RATEI_END.test(line.text)) break
    const row = parseRateoRow(line, positioned ? columns : [], maxX)
    if (row) rows.push(row)
  }
  return rows
}

/** Etichette dei ratei più comuni (usate solo se manca l'intestazione della tabella). */
const RATEO_LABEL = /^(Ferie|Perm|ROL|Ex[ .-]?F|Banca\s*ore)/i

function parseRateoRow(line: PayslipLine, columns: readonly HeaderColumn<RateoColumn>[], maxX: number): RateoRow | null {
  const first = line.tokens[0]?.text ?? ''
  if (!first || isNumberToken(first) || NOT_A_RATEO.test(line.text)) return null
  const labelTokens: Token[] = []
  const numbers: Token[] = []
  let unit: string | null = null
  for (const token of line.tokens) {
    if (isNumberToken(token.text)) {
      if (token.x === null || token.x <= maxX) numbers.push(token)
    } else if (isUnit(token.text)) unit = token.text.toUpperCase()
    else if (!numbers.length) labelTokens.push(token)
  }
  if (!numbers.length || !labelTokens.length) return null
  const label = labelTokens.map((t) => t.text).join(' ')
  const row: RateoRow = { label, key: normalizeKey(label), residual: null, accrued: null, used: null, balance: null, unit }
  const values = numbers.map((t) => parseItNumber(t.text) ?? 0)
  if (columns.length && numbers.every((t) => t.x !== null)) {
    numbers.forEach((token, index) => {
      const column = columnFor(columns, token.x!)
      if (column) row[column] = values[index]
    })
  } else {
    // Senza posizioni: 4 valori = residuo/maturato/goduto/saldo, 3 = maturato/goduto/saldo, 2 = maturato/saldo.
    if (values.length >= 4) [row.residual, row.accrued, row.used, row.balance] = values
    else if (values.length === 3) [row.accrued, row.used, row.balance] = values
    else if (values.length === 2) [row.accrued, row.balance] = values
    else row.balance = values[0]
  }
  return row
}

/**
 * Valori sotto un'intestazione di più colonne (es. "Imp. INPS | Imp. IRPEF | IRPEF pagata"
 * oppure "PAGA BASE | CONTING. | 3'ELEMEN."): restituisce colonna → valore.
 * Con le posizioni ogni numero va alla sua colonna; senza, si assegnano in ordine
 * solo se il numero di valori coincide con quello delle colonne.
 */
export function parseHeaderedValues<K extends string>(
  lines: readonly PayslipLine[],
  isHeader: (line: PayslipLine) => boolean,
  classify: (text: string, rest: string) => K | null,
): Partial<Record<K, number>> {
  // L'intestazione è solo testo: una riga con numeri è già una riga di valori.
  const index = lines.findIndex((line) => isHeader(line) && !line.tokens.some((t) => isNumberToken(t.text)))
  if (index === -1) return {}
  const header = lines[index]
  const valueLine = lines.slice(index + 1, index + 4).find((line) => line.tokens.some((t) => isNumberToken(t.text)))
  if (!valueLine) return {}
  const numbers = valueLine.tokens.filter((t) => isNumberToken(t.text))
  const result: Partial<Record<K, number>> = {}
  const columns = headerColumns(header, classify)
  if (columns.length >= 2 && hasPositions(columns) && numbers.every((t) => t.x !== null)) {
    for (const token of numbers) {
      const column = columnFor(columns, token.x!)
      const value = parseItNumber(token.text)
      if (column && value !== null && result[column] === undefined) result[column] = value
    }
    return result
  }
  if (numbers.length === columns.length) {
    columns.forEach((column, i) => {
      const value = parseItNumber(numbers[i].text)
      if (value !== null) result[column.key] = value
    })
  }
  return result
}
