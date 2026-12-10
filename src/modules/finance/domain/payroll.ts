import { normalizeKey, parseAmount, parseDecimal } from './parsers.js'
import { isNumberToken, parseHeaderedValues, parseItNumber, parseRatei, parseVoices, toPayslipLines, type PayslipLine, type PayslipLineInput, type PayslipVoice } from './payslipLayout.js'
import type { IncomeOperation, Operation } from './types.js'

export interface PayrollRecord {
  recordKey: string
  year: number | null
  month: number | null
  type: string
  basePay: number | null
  grossPay: number | null
  totalDeductions: number | null
  netPay: number | null
  hoursWorked: number | null
  inpsTaxable: number | null
  irpefTaxable: number | null
  irpefPaid: number | null
  vacationRemaining: number | null
  permitsRemaining: number | null
  /**
   * Tutte le voci lette dal cedolino, con gli stessi nomi di colonna del
   * dataset storico (es. "Contributo_IVS_Trattenuta"). Valori in euro/ore,
   * come nel CSV generato dal notebook "Busta_paga (build_csv)".
   */
  details: Record<string, number>
  sourceHash: string
  /** Esito della verifica (anomalie), salvato nella colonna "Note" del foglio. */
  notes?: string
}

export interface PayrollExtraction {
  record: PayrollRecord
  warnings: string[]
  /** Voci con importo senza colonna dedicata, da riportare nelle note del foglio. */
  unrecognized: string[]
}

const MONTH_NAMES = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre']

/** Ordine delle colonne del dataset storico (COLONNE_ORDINE del notebook). */
export const PAYROLL_COLUMNS = [
  'Mese', 'Anno', 'Tipo_Busta', 'Busta_Aggiuntiva',
  'Paga_Base', 'Contingenza', 'Terzo_Elemento', 'Totale_Retribuzione_Base',
  'Paga_Oraria', 'Ore_Lavorate', 'Compenso', 'Ore_Sottratte', 'Compenso_Sottratto',
  'Retribuzione_Variabile',
  'Contributo_Fondo_EST',
  'Contributo_IVS_Base', 'Contributo_IVS_Percentuale', 'Contributo_IVS_Trattenuta',
  'Contributo_CIGS_Base', 'Contributo_CIGS_Percentuale', 'Contributo_CIGS_Trattenuta',
  'Ente_Bilat_Commercio_Base', 'Ente_Bilat_Commercio_Percentuale', 'Ente_Bilat_Commercio_Trattenute',
  'Ente_Bilat_Commercio_Azienda_Percentuale', 'Ente_Bilat_Commercio_Azienda_Competenze',
  'IRPEF_Imponibile_Base', 'IRPEF_Lorda_Base', 'IRPEF_Pagata',
  'Detrazioni_LavDip_Base', 'Imponibile_rinnovi_Base', 'Imposta_sostitutiva_Trattenuta',
  'Ferie_Maturate', 'Ferie_Godute', 'Ferie_Restanti',
  'Permessi_Maturati', 'Permessi_Goduti', 'Permessi_Restanti',
  'Totale_Competenze', 'Totale_Trattenute', 'Netto_Busta',
  'Progressivo_Imp_INPS', 'Progressivo_Imp_IRPEF', 'Progressivo_IRPEF_Pagata',
  'Ore_Festivita_Godute',
  'Contr_aggiuntivi_FONTE_Personale_Base', 'Contr_aggiuntivi_FONTE_Personale_Percentuale',
  'Contr_aggiuntivi_FONTE_Personale',
  'Contr_aggiuntivi_FONTE_Azienda_Percentuale', 'Contr_aggiuntivi_FONTE_Azienda',
  'TFR_trasferito_FONTE', 'Ctr_prev_compl_deducib',
  'Ore_Ferie_Godute', 'Compenso_Ferie_Godute',
  'Paga_Oraria_Mensilita_Aggiuntiva', 'Ore_Mensilita_Aggiuntiva', 'Importo_Mensilita_Aggiuntiva',
  'Imponibile_TassAut', 'IRPEF_Lorda_TassAut', 'Ritenute_IRPEF_TassAut',
  // Voci aggiunte dall'app (in coda, così i fogli esistenti restano compatibili).
  'Ore_Permessi_Goduti', 'Compenso_Permessi_Goduti',
  'Paga_Giornaliera_Festivita_Non_Godute', 'Giorni_Festivita_Non_Godute', 'Compenso_Festivita_Non_Godute',
  'Ore_Lavoro_Domenicale', 'Compenso_Lavoro_Domenicale', 'Ore_Maggiorazione_Domenicale', 'Importo_Maggiorazione_Domenicale',
  'Quota_Iscrizione_FONTE', 'Quota_Iscrizione_FONTE_Azienda', 'Compenso_Festivita_Godute', 'Arrotondamento',
  'Scatti_Anzianita', 'Superminimo', 'Ore_Straordinario', 'Compenso_Straordinario',
  'Ferie_Residuo_AP', 'Permessi_Residuo_AP', 'ROL_Residuo_AP', 'ROL_Maturati', 'ROL_Goduti', 'ROL_Restanti',
  'Addizionale_Regionale', 'Addizionale_Comunale', 'Acconto_Addizionale_Comunale', 'Trattamento_Integrativo',
] as const

/** Colonne numeriche (tutte tranne quelle di periodo/tipo). */
export const PAYROLL_DETAIL_COLUMNS: readonly string[] = PAYROLL_COLUMNS.slice(4)

/** Campi principali del record ↔ colonna del dataset da cui vengono letti. */
export const CORE_FIELD_COLUMNS = {
  basePay: 'Paga_Base',
  grossPay: 'Totale_Competenze',
  totalDeductions: 'Totale_Trattenute',
  netPay: 'Netto_Busta',
  hoursWorked: 'Ore_Lavorate',
  inpsTaxable: 'Contributo_IVS_Base',
  irpefTaxable: 'IRPEF_Imponibile_Base',
  irpefPaid: 'IRPEF_Pagata',
  vacationRemaining: 'Ferie_Restanti',
  permitsRemaining: 'Permessi_Restanti',
} as const

/** Etichette generiche, usate solo se il layout Zucchetti non viene riconosciuto. */
const FALLBACK_ALIASES: Record<keyof typeof CORE_FIELD_COLUMNS, readonly string[]> = {
  basePay: ['pagabase'],
  grossPay: ['totalecompetenze', 'competenzecomplessive'],
  totalDeductions: ['totaletrattenute', 'trattenutetotali'],
  netPay: ['nettobusta', 'nettoinbusta', 'nettoapagare', 'nettodapagare', 'nettodelmese', 'nettomese'],
  hoursWorked: ['orelavorate'],
  inpsTaxable: ['imponibileinps'],
  irpefTaxable: ['imponibileirpef'],
  irpefPaid: ['irpefpagata', 'ritenuteirpef'],
  vacationRemaining: ['ferierestanti', 'residuoferie'],
  permitsRemaining: ['permessirestanti', 'residuopermessi'],
}

function findLabeledValue(lines: string[], aliases: readonly string[], isMoney: boolean): number | null {
  for (const line of lines) {
    const normalized = normalizeKey(line)
    if (!aliases.some((alias) => normalized.includes(alias))) continue
    const numbers = line.match(/-?\d[\d.,]*/g) ?? []
    for (let index = numbers.length - 1; index >= 0; index--) {
      const parsed = parseDecimal(numbers[index])
      if (parsed !== null) return isMoney ? parseAmount(numbers[index]) : parsed
    }
  }
  return null
}

const MONEY_FIELDS = new Set(['basePay', 'grossPay', 'totalDeductions', 'netPay', 'inpsTaxable', 'irpefTaxable', 'irpefPaid'])

// Numero nel formato del cedolino: "1.257,46000", "10,61756", "116,80".
const N = '(\\d[\\d.,]*)'

/** Converte un numero in formato italiano (es. "1.257,46") in number (port di clean_num). */
export function cleanNum(text: string | undefined | null): number | null {
  if (text === undefined || text === null) return null
  let clean = String(text).trim().replace(/[^\d,.-]/g, '')
  if (!clean) return null
  const trailingMinus = clean.length > 1 && clean.endsWith('-')
  if (trailingMinus) clean = `-${clean.slice(0, -1)}`
  if (clean.includes(',') && clean.includes('.')) clean = clean.replace(/\./g, '').replace(',', '.')
  else if (clean.includes(',')) clean = clean.replace(',', '.')
  const value = Number(clean)
  return Number.isFinite(value) ? value : null
}

type Details = Record<string, number>

/** Somma senza rumore dei float (ore e importi hanno al massimo 5 decimali). */
const round5 = (value: number) => Math.round(value * 1e5) / 1e5

/** Accumula (più righe della stessa voce, es. due "Ferie godute"). */
function add(d: Details, column: string, value: number | null) {
  if (value === null) return
  d[column] = round5((d[column] ?? 0) + value)
}

/** Imposta solo la prima volta (tariffe, percentuali, imponibili). */
function put(d: Details, column: string, value: number | null) {
  if (value !== null && d[column] === undefined) d[column] = value
}

/** Applica un pattern e assegna i gruppi catturati alle colonne indicate (null = gruppo ignorato). */
function grab(text: string, pattern: RegExp, columns: (string | null)[], d: Details): RegExpExecArray | null {
  const match = pattern.exec(text)
  if (!match) return null
  columns.forEach((column, index) => {
    if (!column) return
    const value = cleanNum(match[index + 1])
    if (value !== null && d[column] === undefined) d[column] = value
  })
  return match
}

// ---- Periodo -----------------------------------------------------------------------

const MONTH_PATTERN = new RegExp(`\\b(${MONTH_NAMES.join('|')})\\s+(\\d{4})(\\s+AGG\\.?)?`, 'i')

/**
 * Mese/anno di retribuzione. Si cerca prima vicino a "PERIODO DI RETRIBUZIONE"
 * (altre date nel cedolino, es. "Del 09-07-2020", non usano il nome del mese).
 * "Giugno 2026 AGG." indica una busta aggiuntiva.
 */
function extractPeriod(lines: readonly PayslipLine[]): { year: number | null; month: number | null; additional: boolean } {
  const headerIndex = lines.findIndex((line) => normalizeKey(line.text).includes('periodosdisretribuzione') || normalizeKey(line.text).includes('periododiretribuzione'))
  const near = headerIndex >= 0 ? lines.slice(headerIndex, headerIndex + 4) : []
  for (const candidates of [near, lines]) {
    for (const line of candidates) {
      const match = MONTH_PATTERN.exec(line.text)
      if (!match) continue
      const month = MONTH_NAMES.findIndex((name) => name.toLowerCase() === match[1].toLowerCase()) + 1
      return { year: Number(match[2]), month, additional: Boolean(match[3]) }
    }
  }
  return { year: null, month: null, additional: false }
}

/** Periodo dal nome file (es. "03-26 Cognome Nome.pdf"), usato se il testo non lo riporta. */
function periodFromFileName(fileName: string): { year: number | null; month: number | null } {
  const match = /(?:^|[^0-9])(\d{1,2})[-_](\d{2}|\d{4})(?:[^0-9]|$)/.exec(fileName)
  if (!match) return { year: null, month: null }
  const month = Number(match[1])
  let year = Number(match[2])
  if (year < 100) year += 2000
  return { year, month: month >= 1 && month <= 12 ? month : null }
}

// ---- Elementi della retribuzione -----------------------------------------------------

type RetributionColumn = 'Paga_Base' | 'Contingenza' | 'Terzo_Elemento' | 'Scatti_Anzianita' | 'Superminimo'

const RETRIBUTION_HEADER = (_: string, rest: string): RetributionColumn | null => {
  const key = normalizeKey(rest)
  if (key.startsWith('pagabase')) return 'Paga_Base'
  if (key.startsWith('conting')) return 'Contingenza'
  if (key.startsWith('3elem') || key.startsWith('terzoelem')) return 'Terzo_Elemento'
  if (key.startsWith('scatti')) return 'Scatti_Anzianita'
  if (key.startsWith('supermin')) return 'Superminimo'
  return null
}

function extractRetribution(lines: readonly PayslipLine[], d: Details) {
  const values = parseHeaderedValues(lines, (line) => normalizeKey(line.text).includes('pagabase'), RETRIBUTION_HEADER)
  for (const [column, value] of Object.entries(values)) put(d, column, value as number)
  // TOTALE della retribuzione: riga "PROSSIMO SCATTO … TOTALE", valore (l'ultimo) sulla riga dopo.
  const index = lines.findIndex((line) => /PROSSIMO\s*SCATTO/i.test(line.text) && /TOTALE/i.test(line.text))
  if (index >= 0) {
    const valueLine = lines.slice(index + 1, index + 3).find((line) => line.tokens.some((t) => isNumberToken(t.text)))
    const numbers = valueLine?.tokens.filter((t) => isNumberToken(t.text)) ?? []
    if (numbers.length) put(d, 'Totale_Retribuzione_Base', parseItNumber(numbers[numbers.length - 1].text))
  }
}

// ---- Voci del mese → colonne del dataset ----------------------------------------------

interface VoiceRule {
  test: (voice: PayslipVoice) => boolean
  apply: (voice: PayslipVoice, d: Details) => void
}

/** Valore informativo (imponibili e imposte in colonna IMPORTO BASE) o importo. */
const valueOf = (voice: PayslipVoice) => voice.amount ?? voice.base ?? voice.reference

const fiscal = (test: (key: string) => boolean, column: string, sum = false): VoiceRule => ({
  test: (v) => test(v.key),
  apply: (v, d) => (sum ? add(d, column, valueOf(v)) : put(d, column, valueOf(v))),
})

const workedHours = (hoursColumn: string, amountColumn: string, rateColumn?: string) => (v: PayslipVoice, d: Details) => {
  if (rateColumn) put(d, rateColumn, v.base)
  add(d, hoursColumn, v.reference)
  add(d, amountColumn, v.amount)
}

/** Mensilità aggiuntiva della voce ("13ma Mensilita'", "Quattordicesima"), se lo è. */
function additionalMonth(voice: PayslipVoice): 13 | 14 | null {
  const key = voice.key
  if (/^13(a|ma|esima)?mensilit/.test(key) || key.startsWith('tredicesima')) return 13
  if (/^14(a|ma|esima)?mensilit/.test(key) || key.startsWith('quattordicesima')) return 14
  return null
}

/**
 * Regole di riconoscimento: dalla descrizione (normalizzata), non dal codice,
 * che può cambiare tra un'azienda/versione e l'altra. La prima che corrisponde vince.
 */
const VOICE_RULES: VoiceRule[] = [
  // Previdenza complementare FONTE (quote a carico dipendente e ditta).
  { test: (v) => v.key.includes('tfr') && v.key.includes('trasferit'), apply: (v, d) => put(d, 'TFR_trasferito_FONTE', v.amount ?? v.base) },
  {
    test: (v) => v.key.includes('quotaiscrizione'),
    apply: (v, d) => add(d, v.companyShare ? 'Quota_Iscrizione_FONTE_Azienda' : 'Quota_Iscrizione_FONTE', v.amount),
  },
  {
    test: (v) => v.key.includes('fonte') && v.key.startsWith('contr'),
    apply: (v, d) => {
      if (v.companyShare) {
        put(d, 'Contr_aggiuntivi_FONTE_Azienda_Percentuale', v.reference)
        add(d, 'Contr_aggiuntivi_FONTE_Azienda', v.amount)
      } else {
        put(d, 'Contr_aggiuntivi_FONTE_Personale_Base', v.base)
        put(d, 'Contr_aggiuntivi_FONTE_Personale_Percentuale', v.reference)
        add(d, 'Contr_aggiuntivi_FONTE_Personale', v.amount)
      }
    },
  },
  {
    test: (v) => v.key.includes('entebilat'),
    apply: (v, d) => {
      if (v.companyShare) {
        put(d, 'Ente_Bilat_Commercio_Azienda_Percentuale', v.reference)
        add(d, 'Ente_Bilat_Commercio_Azienda_Competenze', v.amount)
      } else {
        put(d, 'Ente_Bilat_Commercio_Base', v.base)
        put(d, 'Ente_Bilat_Commercio_Percentuale', v.reference)
        add(d, 'Ente_Bilat_Commercio_Trattenute', v.amount)
      }
    },
  },
  { test: (v) => v.key.includes('fondoest') && !v.companyShare, apply: (v, d) => add(d, 'Contributo_Fondo_EST', v.amount) },
  {
    test: (v) => v.key.includes('ivs') && !v.companyShare,
    apply: (v, d) => {
      put(d, 'Contributo_IVS_Base', v.base)
      put(d, 'Contributo_IVS_Percentuale', v.reference)
      add(d, 'Contributo_IVS_Trattenuta', v.amount)
    },
  },
  {
    test: (v) => v.key.includes('cigs') && !v.companyShare,
    apply: (v, d) => {
      put(d, 'Contributo_CIGS_Base', v.base)
      put(d, 'Contributo_CIGS_Percentuale', v.reference)
      add(d, 'Contributo_CIGS_Trattenuta', v.amount)
    },
  },
  // Retribuzione e assenze.
  { test: (v) => additionalMonth(v) !== null, apply: workedHours('Ore_Mensilita_Aggiuntiva', 'Importo_Mensilita_Aggiuntiva', 'Paga_Oraria_Mensilita_Aggiuntiva') },
  { test: (v) => v.key.includes('retribuzionevariabile'), apply: (v, d) => add(d, 'Retribuzione_Variabile', v.amount) },
  { test: (v) => /^(retribuzione|stipendio|paga)(ordinaria|mensile|oraria)?$/.test(v.key), apply: workedHours('Ore_Lavorate', 'Compenso', 'Paga_Oraria') },
  // Festività cadute di domenica: pagate a giornata, es. "Festivita' non godute 68,60577 1,00000 GG 68,61".
  {
    test: (v) => v.key.includes('festivit') && v.key.includes('nongodut'),
    apply: workedHours('Giorni_Festivita_Non_Godute', 'Compenso_Festivita_Non_Godute', 'Paga_Giornaliera_Festivita_Non_Godute'),
  },
  { test: (v) => v.key.includes('festivit') && v.key.includes('godut'), apply: workedHours('Ore_Festivita_Godute', 'Compenso_Festivita_Godute') },
  { test: (v) => v.key.startsWith('ferie') && !v.key.includes('nongodut'), apply: workedHours('Ore_Ferie_Godute', 'Compenso_Ferie_Godute') },
  {
    test: (v) => v.key.includes('godut') && (v.key.startsWith('perm') || v.key.startsWith('rol') || v.key.includes('exf')),
    apply: workedHours('Ore_Permessi_Goduti', 'Compenso_Permessi_Goduti'),
  },
  /**
   * Lavoro domenicale (codice variabile a seconda dell'azienda): se la descrizione contiene
   * "magg" è la sola maggiorazione, altrimenti il compenso delle ore lavorate di domenica.
   */
  {
    test: (v) => v.key.includes('domenic'),
    apply: (v, d) =>
      v.key.includes('magg')
        ? workedHours('Ore_Maggiorazione_Domenicale', 'Importo_Maggiorazione_Domenicale')(v, d)
        : workedHours('Ore_Lavoro_Domenicale', 'Compenso_Lavoro_Domenicale')(v, d),
  },
  { test: (v) => v.key.includes('straordinar'), apply: workedHours('Ore_Straordinario', 'Compenso_Straordinario') },
  { test: (v) => v.key.includes('assenz') || v.key.includes('nonretribuit') || v.key.includes('aspettativ'), apply: workedHours('Ore_Sottratte', 'Compenso_Sottratto') },
  // Dati fiscali (righe "F…": imponibili in colonna base, ritenute tra le trattenute).
  fiscal((k) => k.startsWith('imponibiletass'), 'Imponibile_TassAut'),
  fiscal((k) => k.startsWith('irpeflordatass'), 'IRPEF_Lorda_TassAut'),
  fiscal((k) => k.startsWith('ritenuteirpeftass'), 'Ritenute_IRPEF_TassAut'),
  fiscal((k) => k === 'imponibileirpef', 'IRPEF_Imponibile_Base'),
  fiscal((k) => k === 'irpeflorda', 'IRPEF_Lorda_Base'),
  fiscal((k) => k === 'ritenuteirpef', 'IRPEF_Pagata'),
  fiscal((k) => k.startsWith('detrazionilavdip') || k.startsWith('detrazionilavoro'), 'Detrazioni_LavDip_Base'),
  fiscal((k) => k.startsWith('imponibilerinnov'), 'Imponibile_rinnovi_Base'),
  fiscal((k) => k.startsWith('impostasostitutiv'), 'Imposta_sostitutiva_Trattenuta'),
  fiscal((k) => k.startsWith('ctrprevcompl'), 'Ctr_prev_compl_deducib'),
  fiscal((k) => k.includes('addizional') && k.includes('regional'), 'Addizionale_Regionale', true),
  fiscal((k) => k.includes('addizional') && k.includes('comunal') && k.includes('acconto'), 'Acconto_Addizionale_Comunale', true),
  fiscal((k) => k.includes('addizional') && k.includes('comunal'), 'Addizionale_Comunale', true),
  fiscal((k) => k.includes('trattamentointegrativ'), 'Trattamento_Integrativo', true),
]

const fmt = (value: number) => value.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Voce con un importo che entra nei totali (o che potrebbe entrarci, se le colonne sono ignote). */
function countsInTotals(voice: PayslipVoice, positioned: boolean): boolean {
  if (voice.figurative) return false
  if (positioned) return voice.deduction !== null || voice.competence !== null
  // Senza posizioni le righe fiscali "F…" con un solo numero sono informative.
  return voice.amount !== null && !(voice.code?.startsWith('F') && voice.base === null)
}

function describeVoice(voice: PayslipVoice): string {
  const side = voice.competence !== null ? 'competenza' : voice.deduction !== null ? 'trattenuta' : 'importo'
  return `${voice.code ? `${voice.code} ` : ''}${voice.description}: ${side} ${fmt(voice.amount ?? 0)} €`
}

function applyVoices(voices: readonly PayslipVoice[], positioned: boolean, d: Details) {
  const unrecognized: PayslipVoice[] = []
  let extraMonth: 13 | 14 | null = null
  for (const voice of voices) {
    extraMonth ??= additionalMonth(voice)
    const rule = VOICE_RULES.find((candidate) => candidate.test(voice))
    if (rule) rule.apply(voice, d)
    else if (countsInTotals(voice, positioned)) unrecognized.push(voice)
  }
  return { unrecognized, extraMonth }
}

// ---- Ratei, totali, progressivi --------------------------------------------------------

const RATEO_COLUMNS = {
  ferie: { residual: 'Ferie_Residuo_AP', accrued: 'Ferie_Maturate', used: 'Ferie_Godute', balance: 'Ferie_Restanti' },
  permessi: { residual: 'Permessi_Residuo_AP', accrued: 'Permessi_Maturati', used: 'Permessi_Goduti', balance: 'Permessi_Restanti' },
  rol: { residual: 'ROL_Residuo_AP', accrued: 'ROL_Maturati', used: 'ROL_Goduti', balance: 'ROL_Restanti' },
} as const

function rateoKind(key: string): keyof typeof RATEO_COLUMNS | null {
  if (key.startsWith('ferie')) return 'ferie'
  if (key.startsWith('rol') || key.startsWith('riduzioneorario')) return 'rol'
  if (key.startsWith('perm') || key.includes('exf') || key.includes('exfest') || key.includes('festivitasoppresse')) return 'permessi'
  return null
}

function extractRatei(lines: readonly PayslipLine[], d: Details, warnings: string[]) {
  for (const row of parseRatei(lines)) {
    const kind = rateoKind(row.key)
    if (!kind) {
      warnings.push(`Rateo non riconosciuto «${row.label}»: non viene salvato in una colonna dedicata.`)
      continue
    }
    const columns = RATEO_COLUMNS[kind]
    if (row.residual !== null) put(d, columns.residual, row.residual)
    put(d, columns.accrued, row.accrued ?? 0)
    put(d, columns.used, row.used ?? 0)
    if (row.balance !== null) put(d, columns.balance, row.balance)
  }
}

function extractTotals(text: string, d: Details) {
  // "TOTALEsCOMPETENZE 2.000,00": la "s" è uno spazio reso male dal PDF.
  grab(text, new RegExp(`TOTALE\\s*s?\\s*COMPETENZE[ \\t]+${N}`), ['Totale_Competenze'], d)
  grab(text, new RegExp(`TOTALE\\s*s?\\s*TRATTENUTE[ \\t]+${N}`), ['Totale_Trattenute'], d)
  if (d.Totale_Competenze === undefined || d.Totale_Trattenute === undefined) {
    // Layout alternativo (pdfplumber): i due valori precedono "Residuo AP Maturato Goduto Saldo".
    grab(text, new RegExp(`${N}\\s+${N}\\s*Residuo AP\\s*Maturato\\s*Goduto\\s*Saldo`), ['Totale_Trattenute', 'Totale_Competenze'], d)
  }
  grab(text, /ARROTONDAMENTO[ \t]+(-?\d[\d.,]*-?)/, ['Arrotondamento'], d)
  if (!grab(text, new RegExp(`NETTO\\s*s?\\s*DEL\\s*s?\\s*MESE\\s+${N}`), ['Netto_Busta'], d)) {
    grab(text, new RegExp(`${N}\\s*€`), ['Netto_Busta'], d)
  }
}

type ProgressiveColumn = 'Progressivo_Imp_INPS' | 'Progressivo_Imp_IRPEF' | 'Progressivo_IRPEF_Pagata'

const PROGRESSIVE_HEADER = (_: string, rest: string): ProgressiveColumn | null => {
  const key = normalizeKey(rest)
  if (key.startsWith('impinps')) return 'Progressivo_Imp_INPS'
  if (key.startsWith('impirpef')) return 'Progressivo_Imp_IRPEF'
  if (key.startsWith('irpefpagata')) return 'Progressivo_IRPEF_Pagata'
  return null
}

function extractProgressives(lines: readonly PayslipLine[], d: Details) {
  const values = parseHeaderedValues(lines, (line) => normalizeKey(line.text).includes('impinps'), PROGRESSIVE_HEADER)
  for (const [column, value] of Object.entries(values)) put(d, column, value as number)
}

// ---- Estrazione completa -----------------------------------------------------------------

export interface PayrollDetailsExtraction {
  year: number | null
  month: number | null
  type: string
  details: Details
  /** Voci con importo senza una colonna dedicata (es. nuove voci introdotte dall'azienda). */
  unrecognized: string[]
  warnings: string[]
}

/**
 * Tutte le voci del cedolino Zucchetti (port evoluto di estrai_dati_pdf del notebook).
 * Accetta righe posizionate (dal PDF) o semplici stringhe.
 */
export function extractPayrollDetails(input: readonly PayslipLineInput[]): PayrollDetailsExtraction {
  const lines = toPayslipLines(input)
  const text = lines.map((line) => line.text).join('\n')
  const d: Details = {}
  const warnings: string[] = []
  const period = extractPeriod(lines)
  extractRetribution(lines, d)
  const { voices, positioned } = parseVoices(lines)
  const { unrecognized, extraMonth } = applyVoices(voices, positioned, d)
  extractRatei(lines, d, warnings)
  extractTotals(text, d)
  extractProgressives(lines, d)

  // Tredicesima/quattordicesima: busta a parte ("AGG.") o senza retribuzione ordinaria.
  // Se la mensilità è pagata insieme allo stipendio del mese il cedolino resta "Normale".
  const hasOrdinaryPay = d.Compenso !== undefined || d.Ore_Lavorate !== undefined
  const type = extraMonth && (period.additional || !hasOrdinaryPay) ? (extraMonth === 13 ? 'Tredicesima' : 'Quattordicesima') : 'Normale'

  if (unrecognized.length) {
    warnings.push(`Voci non riconosciute (verranno annotate nelle note): ${unrecognized.map(describeVoice).join('; ')}.`)
  }
  // Controllo di completezza: con le colonne note la somma delle voci deve tornare con i totali.
  if (positioned) {
    const sum = (pick: (v: PayslipVoice) => number | null) => round5(voices.filter((v) => !v.figurative).reduce((total, v) => total + (pick(v) ?? 0), 0))
    const checks: [string, number, number | undefined][] = [
      ['competenze', sum((v) => v.competence), d.Totale_Competenze],
      ['trattenute', sum((v) => v.deduction), d.Totale_Trattenute],
    ]
    for (const [label, found, total] of checks) {
      if (total !== undefined && Math.abs(found - total) > 0.011) {
        warnings.push(`Le voci lette sommano ${fmt(found)} € di ${label}, ma il totale del cedolino è ${fmt(total)} €: controlla le voci, il layout potrebbe essere cambiato.`)
      }
    }
  }
  return { year: period.year, month: period.month, type, details: d, unrecognized: unrecognized.map(describeVoice), warnings }
}

export function extractPayrollRecord(fileName: string, input: readonly PayslipLineInput[], sourceHash: string): PayrollExtraction {
  const extracted = extractPayrollDetails(input)
  const lineTexts = toPayslipLines(input).map((line) => line.text).filter(Boolean)
  const fromName = periodFromFileName(fileName)
  const year = extracted.year ?? fromName.year
  const month = extracted.month ?? fromName.month

  const normalizedSource = normalizeKey(fileName)
  let type = extracted.type
  const hasOrdinaryPay = extracted.details.Compenso !== undefined || extracted.details.Ore_Lavorate !== undefined
  if (type === 'Normale' && !hasOrdinaryPay) {
    if (normalizedSource.includes('14esima') || normalizedSource.includes('quattordicesima')) type = 'Quattordicesima'
    else if (normalizedSource.includes('13esima') || normalizedSource.includes('tredicesima')) type = 'Tredicesima'
  }

  const keyPeriod = year && month ? `${year}-${String(month).padStart(2, '0')}` : 'periodo-da-verificare'
  const record: PayrollRecord = {
    recordKey: `${keyPeriod}-${normalizeKey(type)}`,
    year,
    month,
    type,
    basePay: null,
    grossPay: null,
    totalDeductions: null,
    netPay: null,
    hoursWorked: null,
    inpsTaxable: null,
    irpefTaxable: null,
    irpefPaid: null,
    vacationRemaining: null,
    permitsRemaining: null,
    details: extracted.details,
    sourceHash,
  }

  for (const [field, column] of Object.entries(CORE_FIELD_COLUMNS) as [keyof typeof CORE_FIELD_COLUMNS, string][]) {
    const value = extracted.details[column]
    const isMoney = MONEY_FIELDS.has(field)
    record[field] = value !== undefined
      ? (isMoney ? Math.round(value * 100) : value)
      : findLabeledValue(lineTexts, FALLBACK_ALIASES[field], isMoney)
  }

  const warnings: string[] = []
  if (!lineTexts.length) warnings.push('Il PDF non contiene testo estraibile. I PDF scannerizzati non sono ancora supportati.')
  if (!year || !month) warnings.push('Mese/anno non identificati con certezza: verifica il periodo prima di salvare.')
  if (record.netPay === null) warnings.push('Netto in busta non riconosciuto: inseriscilo o correggilo nella revisione.')
  if (lineTexts.length && Object.keys(extracted.details).length < 5) {
    warnings.push('Poche voci riconosciute: il cedolino potrebbe avere un layout diverso da quello Zucchetti atteso.')
  }
  warnings.push(...extracted.warnings)
  return { record, warnings, unrecognized: extracted.unrecognized }
}

export function payrollRecordToSheetRow(record: PayrollRecord): (string | number)[] {
  const euros = (cents: number | null) => cents === null ? '' : cents / 100
  return [
    record.recordKey,
    record.year ?? '',
    record.month ?? '',
    record.type,
    euros(record.basePay),
    euros(record.grossPay),
    euros(record.totalDeductions),
    euros(record.netPay),
    record.hoursWorked ?? '',
    euros(record.inpsTaxable),
    euros(record.irpefTaxable),
    euros(record.irpefPaid),
    record.vacationRemaining ?? '',
    record.permitsRemaining ?? '',
    record.sourceHash,
    new Date().toISOString(),
  ]
}

// ---- Confronto con lo stipendio registrato nel foglio ---------------------------

export interface SalaryMatch {
  /**
   * match: un'entrata "Stipendio" del mese di accredito ha lo stesso importo del netto;
   * mismatch: c'è un'entrata "Stipendio" in quel mese ma con importo diverso;
   * missing: nessuna entrata "Stipendio" nel mese di accredito; unknown: periodo o netto mancanti.
   */
  status: 'match' | 'mismatch' | 'missing' | 'unknown'
  /** Entrata usata per il confronto (la più plausibile). */
  operation: IncomeOperation | null
  /** Importo registrato − netto in busta, in centesimi. */
  difference: number | null
  /** Tutte le entrate "Stipendio" del mese di accredito. */
  candidates: IncomeOperation[]
  /** Mese di accredito considerato (YYYY-MM-DD, estremi inclusi). */
  from: string | null
  to: string | null
}

const isoDay = (year: number, month: number, day: number) => `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`

/** È un'entrata di stipendio? (categoria "Stipendio", anche con emoji, es. "💵 Stipendio"). */
export function isSalaryOperation(operation: Operation): operation is IncomeOperation {
  return operation.kind === 'income' && normalizeKey(operation.category).includes('stipendio')
}

/** Sottocategoria delle mensilità aggiuntive (es. "13-14esima", "Tredicesima"). */
export function isExtraMonthSubcategory(subcategory: string): boolean {
  const key = normalizeKey(subcategory)
  return key.includes('1314') || /^1[34](a|ma|esima)/.test(key) || key.includes('tredicesim') || key.includes('quattordicesim')
}

/** La busta è una tredicesima o quattordicesima? */
export function isExtraMonthPayroll(record: Pick<PayrollRecord, 'type'>): boolean {
  return record.type === 'Tredicesima' || record.type === 'Quattordicesima'
}

/** Mese in cui viene accreditato il cedolino: quello successivo (novembre → dicembre). */
export function salaryCreditMonth(record: Pick<PayrollRecord, 'year' | 'month'>): { year: number; month: number } | null {
  if (!record.year || !record.month) return null
  return record.month === 12 ? { year: record.year + 1, month: 1 } : { year: record.year, month: record.month + 1 }
}

/**
 * Confronta il netto in busta con le entrate "Stipendio" del foglio.
 * Lo stipendio di un mese viene accreditato nel mese successivo (cedolino di
 * novembre → bonifico di dicembre): si cerca solo in quel mese, dal primo
 * all'ultimo giorno.
 * Tredicesima e quattordicesima si confrontano solo con le entrate della sottocategoria
 * "13-14esima" (accreditate nel mese del cedolino o in quello dopo); la busta ordinaria
 * ignora invece quelle entrate.
 */
export function compareNetWithSalary(record: Pick<PayrollRecord, 'year' | 'month' | 'netPay'> & Partial<Pick<PayrollRecord, 'type'>>, operations: readonly Operation[]): SalaryMatch {
  const empty: SalaryMatch = { status: 'unknown', operation: null, difference: null, candidates: [], from: null, to: null }
  const credit = salaryCreditMonth(record)
  if (!credit || record.netPay === null) return empty
  const extra = isExtraMonthPayroll({ type: record.type ?? 'Normale' })
  const from = extra ? isoDay(record.year!, record.month!, 1) : isoDay(credit.year, credit.month, 1)
  const to = isoDay(credit.year, credit.month, new Date(credit.year, credit.month, 0).getDate())
  const candidates = operations
    .filter(isSalaryOperation)
    .filter((operation) => isExtraMonthSubcategory(operation.subcategory ?? '') === extra)
    .filter((operation) => operation.date.slice(0, 10) >= from && operation.date.slice(0, 10) <= to)
    .sort((a, b) => a.date.localeCompare(b.date))
  if (!candidates.length) return { ...empty, status: 'missing', from, to }

  const netPay = record.netPay
  const exact = candidates.find((operation) => Math.abs(operation.amount - netPay) <= 1)
  // Senza corrispondenza esatta: l'entrata del mese più vicina al netto.
  const operation = exact ?? [...candidates].sort((a, b) => Math.abs(a.amount - netPay) - Math.abs(b.amount - netPay))[0]
  return {
    status: exact ? 'match' : 'mismatch',
    operation,
    difference: operation.amount - netPay,
    candidates,
    from,
    to,
  }
}
