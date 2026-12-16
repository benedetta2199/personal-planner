<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import UiBadge from '@/core/ui/UiBadge.vue'
import UiButton from '@/core/ui/UiButton.vue'
import UiCard from '@/core/ui/UiCard.vue'
import UiIcon from '@/core/ui/UiIcon.vue'
import { auditNotes, auditPayroll, compareNetWithSalary, CORE_FIELD_COLUMNS, isExtraMonthPayroll, isExtraMonthSubcategory, isSalaryOperation, salaryCreditMonth, normalizeKey, PAYROLL_DETAIL_COLUMNS, parseAmount, parseDecimal, type AuditCheck, type AuditStatus, type PatronDay, type PayrollRecord, type PreviousPayroll, type SalaryMatch } from '../domain'
import EntryDialog from '../components/EntryDialog.vue'
import PdfPreview from '../components/PdfPreview.vue'
import { useLedgerStore, type EntryPrefill } from '../store/ledgerStore'
import { formatDate, formatMoney, formatAmount, formatDecimal } from '@/core/utils/format'
import { readPayrollPdf } from '../data/localFiles'
import { MAX_PAYROLL_PDF_BYTES, savePayrollRecord, type PayrollSaveResult } from '../data/payrollApi'
import { useFinanceStore } from '../store/financeStore'
import { usePayslipsStore, type ExistingPayslip } from '../store/payslipsStore'
import type { StoredPayslip } from '../store/payslipsDb'
import { isModuleSaved, saveNow } from '@/core/db/tableSync'
import { persistedState } from '@/core/utils/persisted'
import { safeUrl } from '@/core/utils/url'

interface PayrollDraft {
  record: PayrollRecord
  file: File
  /** Anteprima aperta (rilevante solo su schermi stretti, dove è minimizzabile). */
  previewOpen: boolean
  warnings: string[]
  /** Voci con importo senza colonna dedicata: finiscono nelle note del foglio. */
  unrecognized: string[]
  error: string
  saved: SaveOutcome | null
  saving: boolean
  /** Esito del controllo "cedolino già salvato" (nel database). */
  sheetCheck: SheetCheck
  /** Conferma esplicita di sovrascrivere la riga esistente. */
  overwrite: boolean
  /** Verifica della busta paga (ore, festività, domeniche, ratei, totali). */
  audit: AuditState
}

interface AuditState {
  open: boolean
  loading: boolean
  /** true quando la ricerca del cedolino precedente è stata fatta per il periodo attuale. */
  loaded: boolean
  previous: PreviousPayroll | null
  /** Da dove arriva il cedolino precedente: caricato ora o già salvato. */
  source: 'session' | 'db' | null
  /** Motivo per cui il cedolino precedente non è disponibile. */
  missingReason: string
  /** Ore lavorate di domenica dichiarate (default 0; null = campo svuotato, non indicate). */
  sundayHours: number | null
}

const newAudit = (): AuditState => ({ open: false, loading: false, loaded: false, previous: null, source: null, missingReason: '', sundayHours: 0 })

type SheetCheck = { state: 'idle' | 'new' } | { state: 'exists'; existing: ExistingPayslip }

/** Salvataggio in due tempi: prima il database, poi la copia su Drive (PDF e riga del foglio). */
interface SaveOutcome {
  /** Il cedolino è nel database (false: per ora solo su questo dispositivo, senza connessione). */
  inDb: boolean
  drive: PayrollSaveResult | null
  driveError: string
  id: string
}

type PayrollValueField = 'basePay' | 'grossPay' | 'totalDeductions' | 'netPay' | 'hoursWorked' | 'inpsTaxable' | 'irpefTaxable' | 'irpefPaid' | 'vacationRemaining' | 'permitsRemaining'

const store = useFinanceStore()
const ledger = useLedgerStore()
const payslips = usePayslipsStore()
const drafts = ref<PayrollDraft[]>([])
const readError = ref('')
const readWarnings = ref<string[]>([])
const reading = ref(false)
const inputId = 'payroll-files'

/** Impostazioni delle buste paga (preferenza di questo browser). */
const { state: settings } = persistedState<{ patron: PatronDay | null }>('gp.finance.payroll.v1', () => ({ patron: { month: 6, day: 24 } }))
const monthName = (month: number) => new Intl.DateTimeFormat('it-IT', { month: 'long' }).format(new Date(2026, month - 1, 1))
const daysInMonth = (month: number) => new Date(Date.UTC(2024, month, 0)).getUTCDate()

function setPatronMonth(event: Event) {
  const month = Number((event.target as HTMLSelectElement).value)
  if (!month) {
    settings.value.patron = null
    return
  }
  const day = Math.min(settings.value.patron?.day ?? 1, daysInMonth(month))
  settings.value.patron = { month, day }
}

function setPatronDay(event: Event) {
  const input = event.target as HTMLInputElement
  const patron = settings.value.patron
  const day = Math.round(Number(input.value))
  if (!patron || !Number.isFinite(day) || day < 1 || day > daysInMonth(patron.month)) {
    input.value = patron ? String(patron.day) : ''
    return
  }
  settings.value.patron = { ...patron, day }
}

const fields: { key: PayrollValueField; label: string; unit: 'money' | 'number' }[] = [
  { key: 'basePay', label: 'Paga base', unit: 'money' },
  { key: 'grossPay', label: 'Totale competenze', unit: 'money' },
  { key: 'totalDeductions', label: 'Totale trattenute', unit: 'money' },
  { key: 'netPay', label: 'Netto in busta', unit: 'money' },
  { key: 'hoursWorked', label: 'Ore lavorate', unit: 'number' },
  { key: 'inpsTaxable', label: 'Imponibile INPS', unit: 'money' },
  { key: 'irpefTaxable', label: 'Imponibile IRPEF', unit: 'money' },
  { key: 'irpefPaid', label: 'IRPEF pagata', unit: 'money' },
  { key: 'vacationRemaining', label: 'Ferie residue', unit: 'number' },
  { key: 'permitsRemaining', label: 'Permessi residui', unit: 'number' },
]

/** Voci aggiuntive (quelle principali sono già nella griglia sopra). */
const coreColumns = new Set<string>(Object.values(CORE_FIELD_COLUMNS))
const extraColumns = PAYROLL_DETAIL_COLUMNS.filter((column) => !coreColumns.has(column))

function detailColumns(record: PayrollRecord) {
  return extraColumns.filter((column) => record.details[column] !== undefined)
}

function detailLabel(column: string) {
  return column.replace(/_/g, ' ')
}

function setDetail(draft: PayrollDraft, column: string, event: Event) {
  const input = event.target as HTMLInputElement
  const raw = input.value.trim()
  const value = parseDecimal(raw)
  // Testo non numerico: si ripristina il valore precedente invece di cancellarlo.
  if (raw && value === null) {
    input.value = formatDecimal(draft.record.details[column], 6)
    return
  }
  if (value === null) delete draft.record.details[column]
  else draft.record.details[column] = value
  draft.saved = null
}

/** Confronto netto in busta ↔ entrate "Stipendio" del foglio (ricalcolato a ogni modifica). */
function salaryMatch(record: PayrollRecord): SalaryMatch {
  return compareNetWithSalary(record, store.dataset.operations)
}

function salaryTone(match: SalaryMatch) {
  return match.status === 'match' ? 'good' : match.status === 'mismatch' ? 'warning' : match.status === 'missing' ? 'critical' : 'neutral'
}

function salaryLabel(match: SalaryMatch) {
  return { match: 'Coincide', mismatch: 'Importo diverso', missing: 'Stipendio non trovato', unknown: 'Da verificare' }[match.status]
}

/** Mese di accredito dello stipendio (quello dopo il cedolino), es. "dicembre 2026". */
function creditMonthLabel(record: PayrollRecord) {
  const credit = salaryCreditMonth(record)
  if (!credit) return ''
  const label = `${monthLabel(credit.month)} ${credit.year}`
  // Tredicesima/quattordicesima: cercata anche nel mese del cedolino.
  return isExtraMonthPayroll(record) ? `${monthLabel(record.month!)} ${record.year} o ${label}` : label
}

/** Voce del foglio con cui si confronta il netto: «Stipendio» o «Stipendio › 13-14esima». */
function salaryTargetLabel(record: PayrollRecord) {
  return isExtraMonthPayroll(record) ? `Stipendio › ${extraMonthSubcategory()}` : 'Stipendio'
}

/** Nome della sottocategoria delle mensilità aggiuntive nella configurazione (default "13-14esima"). */
function extraMonthSubcategory() {
  const salary = ledger.state.config.categories.find((c) => c.kind === 'income' && normalizeKey(c.name).includes('stipendio'))
  return salary?.subcategories.find((sub) => isExtraMonthSubcategory(sub.name))?.name ?? '13-14esima'
}

// ---- Stipendio non trovato: aggiunta diretta della voce al bilancio -----------
const entryDialog = ref<{ open: boolean; prefill: EntryPrefill | null }>({ open: false, prefill: null })

/**
 * Entrata «Stipendio» proposta dal cedolino: netto in busta, accredito nel mese seguente
 * nello stesso giorno e sullo stesso conto dell'ultimo stipendio registrato.
 */
function salaryPrefill(record: PayrollRecord): EntryPrefill {
  const last = store.dataset.operations.filter(isSalaryOperation).sort((a, b) => b.date.localeCompare(a.date))[0]
  const category =
    ledger.state.config.categories.find((c) => c.kind === 'income' && normalizeKey(c.name).includes('stipendio'))?.name ?? last?.category ?? 'Stipendio'
  const extra = isExtraMonthPayroll(record)
  const { year, month } = salaryCreditMonth(record)!
  const lastDay = new Date(year, month, 0).getDate()
  const day = Math.min(last ? Number(last.date.slice(8, 10)) || 27 : 27, lastDay)
  return {
    kind: 'income',
    date: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    account: last?.account,
    category,
    subcategory: extra ? extraMonthSubcategory() : last?.category === category && !isExtraMonthSubcategory(last.subcategory) ? last.subcategory || undefined : undefined,
    description: `${extra ? record.type : 'Stipendio'} ${draftTitle({ record } as PayrollDraft).toLowerCase()}`,
    amount: record.netPay ?? undefined,
  }
}
function addSalaryEntry(record: PayrollRecord) {
  entryDialog.value = { open: true, prefill: salaryPrefill(record) }
}

/** Su schermi stretti l'anteprima è sotto il modulo, minimizzabile e chiusa di default. */
const COMPACT_QUERY = '(max-width: 1100px)'
const compactMedia = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(COMPACT_QUERY) : null
const compact = ref(compactMedia?.matches ?? false)
const onCompactChange = (event: MediaQueryListEvent) => (compact.value = event.matches)
compactMedia?.addEventListener('change', onCompactChange)

onBeforeUnmount(() => {
  compactMedia?.removeEventListener('change', onCompactChange)
})

const readyCount = computed(() => drafts.value.filter((draft) => isReady(draft.record)).length)

function isReady(record: PayrollRecord) {
  return Boolean(record.year && record.year >= 2000 && record.year <= 2100 && record.month && record.month >= 1 && record.month <= 12 && record.netPay !== null && record.netPay > 0)
}

/** Avanzamento della lettura locale dei PDF (per barra e scheletri). */
const progress = ref<{ done: number; total: number; name: string } | null>(null)
const dragging = ref(false)

async function loadFiles(event: Event) {
  const input = event.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  input.value = ''
  await readFiles(files)
}

function onDrop(event: DragEvent) {
  dragging.value = false
  const files = [...(event.dataTransfer?.files ?? [])].filter((file) => file.name.toLowerCase().endsWith('.pdf'))
  if (!files.length) {
    readError.value = 'Trascina file PDF.'
    return
  }
  void readFiles(files)
}

async function readFiles(files: File[]) {
  if (!files.length || reading.value) return
  reading.value = true
  progress.value = { done: 0, total: files.length, name: files[0].name }
  readError.value = ''
  readWarnings.value = []
  drafts.value = []
  const loaded: PayrollDraft[] = []
  const warnings: string[] = []
  for (const [index, file] of files.entries()) {
    progress.value = { done: index, total: files.length, name: file.name }
    try {
      const extraction = await readPayrollPdf(file)
      if (loaded.some((draft) => draft.record.sourceHash === extraction.record.sourceHash)) {
        warnings.push(`Cedolino ${index + 1}: file duplicato, escluso dall'anteprima.`)
        continue
      }
      const fileWarnings = file.size > MAX_PAYROLL_PDF_BYTES ? ['PDF oltre 3 MB: verranno salvati solo i dati nel foglio, non il file.'] : []
      loaded.push({
        record: extraction.record,
        file,
        previewOpen: false,
        warnings: [...extraction.warnings, ...fileWarnings],
        unrecognized: extraction.unrecognized,
        error: '',
        saved: null,
        saving: false,
        sheetCheck: { state: 'idle' },
        overwrite: false,
        audit: newAudit(),
      })
      // Mostra subito il cedolino letto, senza attendere gli altri.
      drafts.value = [...loaded]
      // Controllo duplicati sul proxy reattivo, così l'esito aggiorna la card.
      void checkSheet(drafts.value[drafts.value.length - 1])
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason)
      warnings.push(`Cedolino ${index + 1}: ${message}`)
    }
  }
  drafts.value = loaded
  readWarnings.value = warnings
  if (!loaded.length && !warnings.length) readError.value = 'Nessun PDF selezionato.'
  reading.value = false
  progress.value = null
}

/** Titolo leggibile della card: periodo e tipo, se noti. */
function draftTitle(draft: PayrollDraft) {
  const { year, month, type } = draft.record
  if (!year || !month) return draft.file.name
  const name = new Intl.DateTimeFormat('it-IT', { month: 'long' }).format(new Date(year, month - 1, 1))
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${year}${type !== 'Normale' ? ` · ${type}` : ''}`
}

/**
 * Valore mostrato nei campi, in formato italiano ("1.292,46", "33,75").
 * I campi sono di testo (inputmode decimale): un <input type="number"> scarta i
 * numeri con la virgola e resterebbe vuoto.
 */
function euros(value: number | null, unit: 'money' | 'number') {
  if (value === null) return ''
  return unit === 'money' ? formatAmount(value) : formatDecimal(value, 6)
}

/** Aggiorna il campo alla conferma (invio o uscita dal campo), accettando "1.292,46" o "1292.46". */
function setValue(draft: PayrollDraft, field: PayrollValueField, unit: 'money' | 'number', event: Event) {
  const input = event.target as HTMLInputElement
  const raw = input.value.trim()
  const value = raw ? (unit === 'money' ? parseAmount(raw) : parseDecimal(raw)) : null
  // Testo non numerico: si ripristina il valore precedente invece di cancellarlo.
  if (raw && (value === null || value < 0)) {
    input.value = euros(draft.record[field], unit)
    return
  }
  draft.record[field] = value
  // Il valore riformattato ("1292" → "1.292,00") anche se il numero non cambia.
  input.value = euros(value, unit)
  draft.saved = null
}

// ---- Controllo "già salvato" (nel database) ----------------------------------------

function checkSheet(draft: PayrollDraft, keepConfirm = false) {
  if (!keepConfirm) draft.overwrite = false
  if (!draft.record.year || !draft.record.month) {
    draft.sheetCheck = { state: 'idle' }
    return
  }
  const existing = payslips.findExisting(draft.record)
  draft.sheetCheck = existing ? { state: 'exists', existing } : { state: 'new' }
}
// Dati arrivati dal database dopo aver caricato i PDF: il controllo si aggiorna.
watch(
  () => payslips.state.payslips.length,
  () => drafts.value.filter((d) => !d.saved).forEach((d) => checkSheet(d, true)),
)

/** Ricontrolla dopo una modifica di periodo/tipo (e ricarica il cedolino precedente se la verifica è aperta). */
const checkTimers = new WeakMap<PayrollDraft, number>()
function scheduleCheck(draft: PayrollDraft) {
  window.clearTimeout(checkTimers.get(draft))
  draft.audit.loaded = false
  checkTimers.set(draft, window.setTimeout(() => {
    checkSheet(draft)
    if (draft.audit.open) void loadPrevious(draft)
  }, 300))
}

function existingLabel(existing: ExistingPayslip) {
  const p = existing.payslip
  const period = p.month ? `${monthLabel(p.month)} ${p.year ?? ''}`.trim() : String(p.year ?? '')
  return p.type && p.type !== 'Normale' ? `${period} · ${p.type}` : period
}

function driveLabel(p: StoredPayslip) {
  if (!p.driveSyncedAt) return 'copia su Drive da fare'
  const date = new Date(p.driveSyncedAt)
  return Number.isNaN(date.getTime()) ? 'copiato su Drive' : `copiato su Drive il ${new Intl.DateTimeFormat('it-IT', { dateStyle: 'medium' }).format(date)}`
}

function canSave(draft: PayrollDraft) {
  if (!isReady(draft.record) || draft.saving || draft.saved) return false
  return draft.sheetCheck.state !== 'exists' || draft.overwrite
}

function setPeriod(draft: PayrollDraft, field: 'year' | 'month', event: Event) {
  const raw = (event.target as HTMLInputElement).value
  const value = raw ? Number(raw) : null
  draft.record[field] = value
  draft.saved = null
  updateRecordKey(draft.record)
  scheduleCheck(draft)
}

function updateRecordKey(record: PayrollRecord) {
  if (record.year && record.month) {
    record.recordKey = `${record.year}-${String(record.month).padStart(2, '0')}-${record.type.toLowerCase().replace(/[^a-z0-9]/g, '')}`
  }
}

function setType(draft: PayrollDraft, event: Event) {
  draft.record.type = (event.target as HTMLSelectElement).value
  draft.saved = null
  updateRecordKey(draft.record)
  scheduleCheck(draft)
}

// ---- Verifica della busta paga -----------------------------------------------------

const monthLabel = (month: number) => new Intl.DateTimeFormat('it-IT', { month: 'long' }).format(new Date(2026, month - 1, 1))

function previousPeriod(record: PayrollRecord): { year: number; month: number } | null {
  if (!record.year || !record.month) return null
  return record.month === 1 ? { year: record.year - 1, month: 12 } : { year: record.year, month: record.month - 1 }
}

/** Cedolino ordinario del mese prima: prima tra quelli caricati ora, poi tra quelli salvati. */
async function loadPrevious(draft: PayrollDraft) {
  const audit = draft.audit
  const period = previousPeriod(draft.record)
  audit.previous = null
  audit.source = null
  audit.missingReason = ''
  audit.loaded = true
  if (!period) {
    audit.missingReason = 'periodo del cedolino non indicato'
    return
  }
  const inSession = drafts.value.find((other) => other !== draft && other.record.type === 'Normale' && other.record.year === period.year && other.record.month === period.month)
  if (inSession) {
    audit.previous = { year: period.year, month: period.month, details: inSession.record.details }
    audit.source = 'session'
    return
  }
  const stored = payslips.previousOf(draft.record)
  if (stored) {
    audit.previous = { year: period.year, month: period.month, details: stored.details }
    audit.source = 'db'
    return
  }
  audit.missingReason = 'non è tra le buste paga salvate: caricalo insieme a questo'
}

async function verify(draft: PayrollDraft) {
  draft.audit.open = true
  await loadPrevious(draft)
}

function auditChecks(draft: PayrollDraft): AuditCheck[] {
  return auditPayroll(draft.record, { previous: draft.audit.previous, sundayHoursWorked: draft.audit.sundayHours, patron: settings.value.patron })
}

function auditSummary(checks: AuditCheck[]): { tone: 'good' | 'warning' | 'critical'; label: string } {
  const errors = checks.filter((c) => c.status === 'error').length
  const warnings = checks.filter((c) => c.status === 'warning').length
  if (errors) return { tone: 'critical', label: `${errors} ${errors === 1 ? 'anomalia' : 'anomalie'}${warnings ? ` · ${warnings} da controllare` : ''}` }
  if (warnings) return { tone: 'warning', label: `${warnings} da controllare` }
  return { tone: 'good', label: 'Nessuna anomalia' }
}

const AUDIT_ICONS: Record<AuditStatus, 'checkCircle' | 'alert' | 'error' | 'info'> = { ok: 'checkCircle', warning: 'alert', error: 'error', info: 'info' }

function previousLabel(draft: PayrollDraft) {
  const { previous, source, missingReason } = draft.audit
  if (previous) return `Confronto con ${monthLabel(previous.month)} ${previous.year} (${source === 'session' ? 'caricato ora' : 'già salvato'}).`
  const period = previousPeriod(draft.record)
  return `Cedolino precedente${period ? ` (${monthLabel(period.month)} ${period.year})` : ''} non disponibile: ${missingReason}. I controlli che lo richiedono sono saltati.`
}

function setSundayHours(draft: PayrollDraft, event: Event) {
  const raw = (event.target as HTMLInputElement).value
  draft.audit.sundayHours = raw.trim() ? parseDecimal(raw) : null
}

/** Note del cedolino: esito della verifica, eseguita anche se il bottone non è stato premuto. */
async function notesForSave(draft: PayrollDraft): Promise<string> {
  if (!draft.audit.loaded) await loadPrevious(draft)
  const audit = auditNotes(auditChecks(draft)) || 'Verifica: nessuna anomalia'
  const extra = draft.unrecognized.length ? `
ℹ️ Voci senza colonna dedicata: ${draft.unrecognized.join('; ')}` : ''
  return audit + extra
}

async function save(draft: PayrollDraft) {
  if (!isReady(draft.record)) {
    draft.error = 'Inserisci anno, mese e netto in busta prima di salvare.'
    return
  }
  draft.saving = true
  draft.error = ''
  draft.saved = null
  try {
    const notes = await notesForSave(draft)
    // 1. Database: è la copia che conta.
    const stored = payslips.save({ ...draft.record, notes })
    await saveNow()
    draft.saved = { inDb: isModuleSaved('payslips'), drive: null, driveError: '', id: stored.id }
    // 2. Copia su Drive (PDF e riga del foglio), solo se il database ha confermato.
    await copyDraftToDrive(draft)
  } catch (reason) {
    draft.error = reason instanceof Error ? reason.message : String(reason)
  } finally {
    draft.saving = false
  }
}

/** Copia su Drive di un cedolino appena salvato (il PDF è ancora in memoria). Si può ritentare. */
async function copyDraftToDrive(draft: PayrollDraft) {
  const outcome = draft.saved
  if (!outcome) return
  outcome.driveError = ''
  if (!outcome.inDb) outcome.inDb = isModuleSaved('payslips')
  if (!outcome.inDb) {
    outcome.driveError = 'Per ora è salvato solo su questo dispositivo: andrà nel database appena torna la connessione, poi potrai copiarlo su Drive.'
    return
  }
  if (!store.accessToken) {
    outcome.driveError = 'Accedi di nuovo per copiarlo su Drive.'
    return
  }
  const stored = payslips.state.payslips.find((p) => p.id === outcome.id)
  if (!stored) return
  draft.saving = true
  try {
    const result = await savePayrollRecord(stored, store.accessToken, draft.file)
    payslips.markOnDrive(stored.id, { pdfUrl: result.pdfUrl, driveFileId: result.pdfFileId })
    outcome.drive = result
    savedItems.value = [{ key: `${draft.record.sourceHash}-${Date.now()}`, label: draftTitle(draft), year: draft.record.year, result }, ...savedItems.value]
    // La conferma resta visibile un istante sulla card, poi la card esce.
    window.setTimeout(() => removeDraft(draft), 1100)
  } catch (reason) {
    outcome.driveError = reason instanceof Error ? reason.message : String(reason)
  } finally {
    draft.saving = false
  }
}

// ---- Buste paga salvate ma non ancora copiate su Drive ------------------------------

const pendingBusy = ref<string | null>(null)
const pendingError = ref('')
/** Quelle in revisione qui sotto si copiano dalla loro card. */
const pendingDrive = computed(() => payslips.pendingDrive.filter((p) => !drafts.value.some((d) => d.saved?.id === p.id)))

/** Copia su Drive di un cedolino salvato: con il PDF scelto ora, oppure solo la riga del foglio. */
async function copyPending(p: StoredPayslip, file: File | null) {
  if (!store.accessToken) {
    pendingError.value = 'Accedi di nuovo per copiare su Drive.'
    return
  }
  pendingBusy.value = p.id
  pendingError.value = ''
  try {
    const result = await savePayrollRecord(p, store.accessToken, file)
    payslips.markOnDrive(p.id, { pdfUrl: result.pdfUrl, driveFileId: result.pdfFileId })
  } catch (reason) {
    pendingError.value = `${existingLabel({ payslip: p, match: 'period' })}: ${reason instanceof Error ? reason.message : String(reason)}`
  } finally {
    pendingBusy.value = null
  }
}
function pickPendingPdf(p: StoredPayslip, event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0] ?? null
  input.value = ''
  if (file) void copyPending(p, file)
}

interface SavedItem {
  key: string
  label: string
  year: number | null
  result: PayrollSaveResult
}

/** Cedolini salvati in questa sessione (le card salvate vengono tolte dalla revisione). */
const savedItems = ref<SavedItem[]>([])

function removeDraft(draft: PayrollDraft) {
  const index = drafts.value.indexOf(draft)
  if (index === -1) return
  drafts.value.splice(index, 1)
}

function savedSummary(result: PayrollSaveResult) {
  const row = result.action === 'inserted' ? 'Riga aggiunta' : 'Riga aggiornata'
  const pdf = result.pdf === 'uploaded' ? 'PDF caricato' : result.pdf === 'existing' ? 'PDF già presente' : 'PDF non caricato'
  return `${row} · ${pdf}`
}

const prefersReducedMotion = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)

/** Uscita della card: si richiude in altezza mentre svanisce, le altre risalgono. */
function onCardLeave(el: Element, done: () => void) {
  const node = el as HTMLElement
  if (prefersReducedMotion()) return done()
  node.style.height = `${node.offsetHeight}px`
  node.style.overflow = 'hidden'
  void node.offsetHeight
  node.style.transition = 'height 360ms cubic-bezier(.4,0,.2,1), opacity 240ms ease, transform 240ms ease, padding 360ms ease, margin 360ms ease'
  node.style.height = '0px'
  node.style.opacity = '0'
  node.style.transform = 'scale(0.98)'
  node.style.paddingTop = '0px'
  node.style.paddingBottom = '0px'
  node.style.marginBottom = 'calc(-1 * var(--space-4))'
  window.setTimeout(done, 380)
}
</script>

<template>
  <div class="stack">
    <UiCard title="Importa i cedolini" subtitle="I dati vengono letti nel browser. Al salvataggio il cedolino va nel database e poi su Drive: la riga nel foglio «ANNO/busta_paga_ANNO» e il PDF nella cartella «ANNO/busta_paga».">
      <label
        class="upload"
        :class="{ 'upload--drag': dragging, 'upload--busy': reading }"
        :for="inputId"
        @dragenter.prevent="dragging = true"
        @dragover.prevent="dragging = true"
        @dragleave.prevent="dragging = false"
        @drop.prevent="onDrop"
      >
        <span class="upload__icon" aria-hidden="true"><UiIcon name="upload" :size="22" /></span>
        <span class="upload__text">
          <span class="upload__title">{{ dragging ? 'Rilascia qui i cedolini' : 'Seleziona o trascina uno o più PDF' }}</span>
          <span class="muted small">PDF digitali, massimo 20 MB ciascuno. I documenti scannerizzati richiedono OCR e non sono importati automaticamente.</span>
        </span>
      </label>
      <input :id="inputId" class="sr-only" type="file" accept=".pdf,application/pdf" multiple :disabled="reading" @change="loadFiles" />
      <Transition name="fade">
        <div v-if="progress" class="progress" role="status" aria-live="polite">
          <div class="progress__label small">
            <span>Lettura di <strong>{{ progress.name }}</strong></span>
            <span class="muted">{{ progress.done + 1 }} di {{ progress.total }}</span>
          </div>
          <div class="progress__track"><div class="progress__bar" :style="{ width: `${((progress.done + 0.5) / progress.total) * 100}%` }" /></div>
        </div>
      </Transition>
      <p v-if="readError" class="error" role="alert">{{ readError }}</p>
      <ul v-if="readWarnings.length" class="warnings">
        <li v-for="warning in readWarnings" :key="warning">{{ warning }}</li>
      </ul>
    </UiCard>

    <UiCard title="Impostazioni" subtitle="Usate nella verifica delle buste paga. Restano salvate in questo browser.">
      <div class="settings">
        <label>
          <span class="small secondary">Santo patrono: giorno</span>
          <input class="input settings__day" type="number" min="1" :max="settings.patron ? daysInMonth(settings.patron.month) : 31" :disabled="!settings.patron" :value="settings.patron?.day ?? ''" @change="setPatronDay" />
        </label>
        <label>
          <span class="small secondary">Mese</span>
          <select class="input" :value="settings.patron?.month ?? 0" @change="setPatronMonth">
            <option :value="0">Nessun patrono</option>
            <option v-for="month in 12" :key="month" :value="month">{{ monthName(month) }}</option>
          </select>
        </label>
      </div>
      <p class="muted small settings__hint">Il patrono del luogo di lavoro è una festività retribuita: la verifica lo conta insieme alle festività nazionali (anche quando cade di domenica).</p>
    </UiCard>

    <UiCard v-if="pendingDrive.length" title="Da copiare su Drive" subtitle="Salvate nel database, ma la copia su Drive (PDF e riga del foglio) manca o non è aggiornata.">
      <ul class="saved-list">
        <li v-for="p in pendingDrive" :key="p.id" class="saved-item">
          <span class="saved-item__label">{{ existingLabel({ payslip: p, match: 'period' }) }}</span>
          <span class="muted small">netto {{ formatMoney(p.netPay, 'EUR') }}</span>
          <span class="pending__actions">
            <UiButton size="sm" variant="primary" icon="upload" :loading="pendingBusy === p.id" :disabled="!!pendingBusy" @click="copyPending(p, null)">
              {{ p.pdfUrl ? 'Copia su Drive' : 'Copia senza PDF' }}
            </UiButton>
            <label v-if="!p.pdfUrl" class="pending__file small">
              <input type="file" accept=".pdf,application/pdf" class="sr-only" :disabled="!!pendingBusy" @change="pickPendingPdf(p, $event)" />
              <span>Scegli il PDF…</span>
            </label>
          </span>
        </li>
      </ul>
      <p v-if="pendingError" class="error" role="alert">{{ pendingError }}</p>
    </UiCard>

    <Transition name="fade">
      <UiCard v-if="savedItems.length" title="Salvati" :subtitle="`${savedItems.length} ${savedItems.length === 1 ? 'cedolino salvato' : 'cedolini salvati'} nel database e copiati su Drive in questa sessione.`">
        <TransitionGroup tag="ul" name="saved" class="saved-list">
          <li v-for="item in savedItems" :key="item.key" class="saved-item">
            <span class="saved-item__check" aria-hidden="true"><UiIcon name="check" :size="15" /></span>
            <span class="saved-item__label">{{ item.label }}</span>
            <UiBadge tone="good">{{ savedSummary(item.result) }}</UiBadge>
            <span class="saved-item__links small">
              <a v-if="safeUrl(item.result.sheetUrl)" :href="safeUrl(item.result.sheetUrl)!" target="_blank" rel="noopener noreferrer">busta_paga_{{ item.year }}</a>
              <template v-if="safeUrl(item.result.pdfUrl)"> · <a :href="safeUrl(item.result.pdfUrl)!" target="_blank" rel="noopener noreferrer">PDF in busta_paga/</a></template>
            </span>
          </li>
        </TransitionGroup>
      </UiCard>
    </Transition>

    <TransitionGroup name="draft" tag="div" class="stack drafts" @leave="onCardLeave">
    <UiCard
      v-for="draft in drafts"
      :key="draft.record.sourceHash"
      class="draft"
      :class="{ 'draft--saving': draft.saving, 'draft--saved': draft.saved }"
      :title="draftTitle(draft)"
      :subtitle="`${draft.file.name} · confronta i valori con il PDF e correggili prima di inviarli.`"
    >
      <div class="draft__busy" aria-hidden="true" />
      <Transition name="pop">
        <div v-if="draft.saved?.drive" class="draft__done" role="status">
          <span class="draft__done-icon"><UiIcon name="check" :size="26" /></span>
          <strong>Salvato nel database e su Drive</strong>
          <span class="small">{{ savedSummary(draft.saved.drive) }}</span>
        </div>
      </Transition>
      <div class="review">
      <div class="review__form">
      <div class="period">
        <label>
          <span class="small secondary">Anno</span>
          <input class="input" type="number" min="2000" max="2100" :value="draft.record.year ?? ''" @input="setPeriod(draft, 'year', $event)" />
        </label>
        <label>
          <span class="small secondary">Mese</span>
          <select class="input" :value="draft.record.month ?? ''" @change="setPeriod(draft, 'month', $event)">
            <option value="">Seleziona</option>
            <option v-for="month in 12" :key="month" :value="month">{{ new Intl.DateTimeFormat('it-IT', { month: 'long' }).format(new Date(2026, month - 1, 1)) }}</option>
          </select>
        </label>
        <label>
          <span class="small secondary">Tipo busta</span>
          <select class="input" :value="draft.record.type" @change="setType(draft, $event)">
            <option>Normale</option>
            <option>Tredicesima</option>
            <option>Quattordicesima</option>
          </select>
        </label>
      </div>
      <div class="payroll-grid">
        <label v-for="field in fields" :key="field.key">
          <span class="small secondary">{{ field.label }}<template v-if="field.unit === 'money'"> (€)</template></span>
          <input
            class="input num"
            type="text"
            inputmode="decimal"
            autocomplete="off"
            :value="euros(draft.record[field.key], field.unit)"
            @change="setValue(draft, field.key, field.unit, $event)"
          />
        </label>
      </div>
      <details v-if="detailColumns(draft.record).length" class="details">
        <summary class="small secondary">Altre voci lette dal cedolino ({{ detailColumns(draft.record).length }})</summary>
        <div class="payroll-grid">
          <label v-for="column in detailColumns(draft.record)" :key="column">
            <span class="small secondary">{{ detailLabel(column) }}</span>
            <input class="input num" type="text" inputmode="decimal" autocomplete="off" :value="formatDecimal(draft.record.details[column], 6)" @change="setDetail(draft, column, $event)" />
          </label>
        </div>
      </details>
      <section class="salary" :class="`salary--${salaryMatch(draft.record).status}`" aria-label="Confronto con lo stipendio registrato">
        <div class="salary__head">
          <strong>Netto in busta vs «{{ salaryTargetLabel(draft.record) }}» di {{ creditMonthLabel(draft.record) || 'accredito' }}</strong>
          <Transition name="pop" mode="out-in">
            <UiBadge :key="salaryMatch(draft.record).status" :tone="salaryTone(salaryMatch(draft.record))">{{ salaryLabel(salaryMatch(draft.record)) }}</UiBadge>
          </Transition>
        </div>
        <template v-if="salaryMatch(draft.record).status === 'unknown'">
          <p class="muted small">Indica mese, anno e netto in busta per confrontarlo con le entrate registrate.</p>
        </template>
        <template v-else-if="salaryMatch(draft.record).status === 'missing'">
          <p class="muted small">
            Nessuna entrata in «{{ salaryTargetLabel(draft.record) }}» a {{ creditMonthLabel(draft.record) }} ({{ formatDate(salaryMatch(draft.record).from!) }} – {{ formatDate(salaryMatch(draft.record).to!) }}){{ isExtraMonthPayroll(draft.record) ? '.' : ': lo stipendio di un mese viene accreditato in quello successivo.' }}
            <template v-if="!store.dataset.operations.length"> Le finanze non sono ancora caricate.</template>
          </p>
          <div class="salary__add">
            <UiButton size="sm" variant="primary" icon="plus" @click="addSalaryEntry(draft.record)">
              Aggiungi lo stipendio al bilancio ({{ formatMoney(draft.record.netPay, 'EUR') }})
            </UiButton>
          </div>
        </template>
        <template v-else>
          <dl class="salary__grid">
            <div><dt class="small secondary">Netto in busta</dt><dd>{{ formatMoney(draft.record.netPay, 'EUR') }}</dd></div>
            <div><dt class="small secondary">Stipendio registrato</dt><dd>{{ formatMoney(salaryMatch(draft.record).operation!.amount, salaryMatch(draft.record).operation!.currency) }}</dd></div>
            <div><dt class="small secondary">Differenza</dt><dd :class="{ 'salary__diff': salaryMatch(draft.record).difference !== 0 }">{{ formatMoney(salaryMatch(draft.record).difference, 'EUR', { sign: true }) }}</dd></div>
          </dl>
          <p class="muted small">
            Accredito del {{ formatDate(salaryMatch(draft.record).operation!.date.slice(0, 10)) }} su {{ salaryMatch(draft.record).operation!.account }}<template v-if="salaryMatch(draft.record).operation!.description"> · «{{ salaryMatch(draft.record).operation!.description }}»</template>
          </p>
          <ul v-if="salaryMatch(draft.record).candidates.length > 1" class="salary__others small muted">
            <li v-for="op in salaryMatch(draft.record).candidates.filter((c) => c !== salaryMatch(draft.record).operation)" :key="op.id">
              Altra entrata {{ salaryTargetLabel(draft.record) }}: {{ formatDate(op.date.slice(0, 10)) }} · {{ formatMoney(op.amount, op.currency) }}<template v-if="op.description"> · {{ op.description }}</template>
            </li>
          </ul>
          <div v-if="salaryMatch(draft.record).status === 'mismatch'" class="salary__add">
            <span class="muted small">L'entrata di {{ creditMonthLabel(draft.record) }} è per un'altra voce?</span>
            <UiButton size="sm" icon="plus" @click="addSalaryEntry(draft.record)">Aggiungi come nuova entrata</UiButton>
          </div>
        </template>
      </section>
      <section class="audit" aria-label="Verifica della busta paga">
        <div class="audit__head">
          <strong>Verifica della busta paga</strong>
          <Transition name="pop" mode="out-in">
            <UiBadge v-if="draft.audit.open && draft.audit.loaded" :key="auditSummary(auditChecks(draft)).label" :tone="auditSummary(auditChecks(draft)).tone">{{ auditSummary(auditChecks(draft)).label }}</UiBadge>
          </Transition>
          <UiButton size="sm" :variant="draft.audit.open ? 'secondary' : 'primary'" :icon="draft.audit.open ? 'refresh' : 'checkCircle'" :loading="draft.audit.loading" @click="verify(draft)">
            {{ draft.audit.open ? 'Ripeti verifica' : 'Verifica busta paga' }}
          </UiButton>
        </div>
        <p v-if="!draft.audit.open" class="muted small">Controlla le ore rispetto al cedolino precedente, le festività (anche di domenica), il lavoro domenicale, ferie/permessi e i totali.</p>
        <template v-else-if="draft.audit.loaded">
          <p class="muted small">{{ previousLabel(draft) }}</p>
          <label class="audit__sunday small">
            <span class="secondary">Ore lavorate di domenica nel mese</span>
            <input class="input" type="number" min="0" step="0.5" placeholder="—" :value="draft.audit.sundayHours ?? ''" @input="setSundayHours(draft, $event)" />
          </label>
          <ul class="audit__list">
            <li v-for="item in auditChecks(draft)" :key="item.id" class="audit__item" :class="`audit__item--${item.status}`">
              <UiIcon :name="AUDIT_ICONS[item.status]" :size="17" class="audit__icon" />
              <div class="audit__body">
                <strong class="small">{{ item.title }}</strong>
                <p class="small">{{ item.message }}</p>
                <details v-if="item.notes.length" class="audit__notes">
                  <summary class="small muted">Dettagli del calcolo</summary>
                  <ul class="small muted"><li v-for="note in item.notes" :key="note">{{ note }}</li></ul>
                </details>
              </div>
            </li>
          </ul>
          <p class="muted small">Al salvataggio le anomalie finiscono nelle note del cedolino (anche nella colonna «Note» del foglio su Drive).</p>
        </template>
      </section>
      <ul v-if="draft.warnings.length" class="warnings">
        <li v-for="warning in draft.warnings" :key="warning">{{ warning }}</li>
      </ul>
      <p v-if="draft.error" class="error" role="alert">{{ draft.error }}</p>
      <div v-if="draft.saved && !draft.saved.drive" class="sheet-check sheet-check--exists" role="alert">
        <div class="sheet-check__head">
          <UiIcon name="alert" :size="17" />
          <strong>{{ draft.saved.inDb ? 'Salvato nel database, ma non ancora su Drive' : 'Salvato su questo dispositivo' }}</strong>
        </div>
        <p v-if="draft.saved.driveError" class="small">{{ draft.saved.driveError }}</p>
        <div class="row">
          <UiButton size="sm" variant="primary" icon="refresh" :loading="draft.saving" @click="copyDraftToDrive(draft)">Riprova la copia su Drive</UiButton>
        </div>
      </div>
      <Transition name="fade" mode="out-in">
        <p v-if="!draft.saved && draft.sheetCheck.state === 'new'" key="new" class="sheet-check sheet-check--new small" role="status">
          <UiIcon name="checkCircle" :size="15" /> Nuovo: non è ancora tra le buste paga salvate.
        </p>
        <div v-else-if="!draft.saved && draft.sheetCheck.state === 'exists'" key="exists" class="sheet-check sheet-check--exists" role="alert">
          <div class="sheet-check__head">
            <UiIcon name="alert" :size="17" />
            <strong v-if="draft.sheetCheck.existing.match === 'period'">Questo cedolino è già salvato</strong>
            <strong v-else>Questo PDF è già salvato come {{ existingLabel(draft.sheetCheck.existing) }}</strong>
          </div>
          <p class="small">
            {{ existingLabel(draft.sheetCheck.existing) }}
            <template v-if="draft.sheetCheck.existing.payslip.netPay !== null"> · netto {{ formatMoney(draft.sheetCheck.existing.payslip.netPay, 'EUR') }}</template>
            · {{ driveLabel(draft.sheetCheck.existing.payslip) }}
            <template v-if="safeUrl(draft.sheetCheck.existing.payslip.pdfUrl)"> · <a :href="safeUrl(draft.sheetCheck.existing.payslip.pdfUrl)!" target="_blank" rel="noopener noreferrer">apri il PDF</a></template>
          </p>
          <label class="sheet-check__confirm small">
            <input v-model="draft.overwrite" type="checkbox" />
            Sostituisci il cedolino salvato con questi dati (anche su Drive)<template v-if="draft.sheetCheck.existing.match === 'pdf'"> e spostalo nel periodo indicato sopra</template>
          </label>
        </div>
      </Transition>
      <div class="row payroll__actions">
        <UiButton variant="primary" icon="lock" :loading="draft.saving" :disabled="!canSave(draft)" @click="save(draft)">
          {{ draft.saving ? 'Salvataggio in corso…' : draft.sheetCheck.state === 'exists' ? 'Sostituisci e salva' : 'Salva' }}
        </UiButton>
        <span v-if="!isReady(draft.record)" class="muted small">Per salvare servono periodo e netto in busta.</span>
      </div>
      </div>
      <div class="review__pdf">
        <UiButton
          v-if="compact"
          size="sm"
          :icon="draft.previewOpen ? 'arrowUp' : 'arrowDown'"
          :aria-expanded="draft.previewOpen"
          @click="draft.previewOpen = !draft.previewOpen"
        >
          {{ draft.previewOpen ? 'Nascondi anteprima PDF' : 'Mostra anteprima PDF' }}
        </UiButton>
        <PdfPreview v-if="!compact || draft.previewOpen" :file="draft.file" :title="`Anteprima di ${draft.file.name}`" class="review__preview" />
      </div>
      </div>
    </UiCard>
    </TransitionGroup>

    <!-- Scheletri dei cedolini ancora da leggere -->
    <div v-if="progress && progress.total > drafts.length" class="stack" aria-hidden="true">
      <div v-for="n in progress.total - drafts.length" :key="n" class="skeleton-card">
        <div class="sk sk--title" />
        <div class="sk-grid">
          <div class="sk-col">
            <div v-for="i in 6" :key="i" class="sk sk--field" />
          </div>
          <div class="sk sk--pdf" />
        </div>
      </div>
    </div>

    <p v-if="drafts.length" class="muted small">
      {{ readyCount }} di {{ drafts.length }} cedolini pronti. Il PDF viene inviato solo al tuo Google Drive al momento del salvataggio.
    </p>

    <EntryDialog :open="entryDialog.open" :prefill="entryDialog.prefill" @close="entryDialog.open = false" />
  </div>
</template>

<style scoped>
.upload { display: flex; align-items: center; gap: 14px; padding: 18px; border: 1.5px dashed var(--border-strong); border-radius: var(--radius); background: var(--surface-2); cursor: pointer; transition: border-color 160ms ease, background 160ms ease, transform 160ms ease, box-shadow 160ms ease; }
.upload:hover { border-color: var(--accent); }
.upload--drag { border-color: var(--accent); background: var(--accent-soft); transform: scale(1.01); box-shadow: 0 0 0 4px var(--accent-soft); }
.upload--busy { cursor: progress; opacity: 0.75; }
.upload__icon { display: grid; place-items: center; flex: none; width: 44px; height: 44px; border-radius: 50%; background: var(--accent-soft); color: var(--accent); transition: transform 200ms ease; }
.upload:hover .upload__icon { transform: translateY(-2px); }
.upload--drag .upload__icon { animation: bob 900ms ease-in-out infinite; }
.upload--busy .upload__icon { animation: pulse 1.2s ease-in-out infinite; }
.upload__text { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.upload__title { font-weight: 650; }

.progress { margin-top: var(--space-3); }
.progress__label { display: flex; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
.progress__label span:first-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.progress__track { height: 6px; border-radius: 999px; background: var(--surface-2); overflow: hidden; }
.progress__bar { position: relative; height: 100%; overflow: hidden; border-radius: inherit; background: var(--accent); transition: width 400ms cubic-bezier(.4, 0, .2, 1); }
.progress__bar::after { content: ''; position: absolute; inset: 0; background: linear-gradient(90deg, transparent, rgba(255, 255, 255, .45), transparent); animation: sweep 1.1s linear infinite; }

/* Scheletri durante la lettura */
.skeleton-card { background: var(--surface); border-radius: var(--radius-lg); padding: 22px 24px 24px; animation: fade-down 260ms ease; }
.sk-grid { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-4); margin-top: var(--space-4); }
.sk-col { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-3); align-content: start; }
.sk { border-radius: 8px; background: linear-gradient(90deg, var(--surface-2) 25%, var(--border) 50%, var(--surface-2) 75%); background-size: 200% 100%; animation: sk-shimmer 1.3s linear infinite; }
.sk--title { width: 40%; height: 20px; }
.sk--field { height: 54px; }
.sk--pdf { height: 320px; }

/* Card del cedolino */
.drafts:empty { display: none; }
.draft { position: relative; overflow: clip; transition: box-shadow 240ms ease; }
.draft__busy { position: absolute; top: 0; left: 0; right: 0; height: 3px; opacity: 0; transition: opacity 200ms ease; background: linear-gradient(90deg, transparent, var(--accent), transparent); background-size: 50% 100%; background-repeat: no-repeat; }
.draft--saving .draft__busy { opacity: 1; animation: busy 1.1s ease-in-out infinite; }
.review { transition: opacity 200ms ease, filter 200ms ease; }
.draft--saving .review { opacity: 0.55; pointer-events: none; filter: saturate(0.7); }
.draft--saved { box-shadow: 0 0 0 2px var(--positive); }
.draft__done { position: absolute; inset: 0; z-index: 2; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; text-align: center; background: color-mix(in srgb, var(--surface) 88%, transparent); backdrop-filter: blur(2px); color: var(--positive); }
.draft__done-icon { display: grid; place-items: center; width: 52px; height: 52px; border-radius: 50%; background: var(--positive-soft); animation: check-pop 420ms cubic-bezier(.2, 1.4, .4, 1); }

.saved-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.saved-item { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 10px 12px; border-radius: var(--radius); background: var(--surface-2); }
.saved-item__check { display: grid; place-items: center; flex: none; width: 24px; height: 24px; border-radius: 50%; background: var(--positive-soft); color: var(--positive); }
.saved-item__label { font-weight: 650; }
.saved-item__links { margin-left: auto; }

/* Transizioni */
.draft-enter-active { transition: opacity 320ms ease, transform 320ms cubic-bezier(.2, .8, .2, 1); }
.draft-enter-from { opacity: 0; transform: translateY(12px); }
.draft-move { transition: transform 360ms cubic-bezier(.4, 0, .2, 1); }
.saved-enter-active { transition: opacity 300ms ease, transform 300ms cubic-bezier(.2, .8, .2, 1), background 1.2s ease; }
.saved-enter-from { opacity: 0; transform: translateY(-8px); background: var(--positive-soft); }
.saved-move { transition: transform 300ms ease; }
.fade-enter-active, .fade-leave-active { transition: opacity 220ms ease, transform 220ms ease; }
.fade-enter-from, .fade-leave-to { opacity: 0; transform: translateY(-4px); }
.pop-enter-active { transition: opacity 200ms ease, transform 260ms cubic-bezier(.2, 1.4, .4, 1); }
.pop-leave-active { transition: opacity 120ms ease, transform 120ms ease; }
.pop-enter-from, .pop-leave-to { opacity: 0; transform: scale(0.9); }
.details[open] .payroll-grid { animation: fade-down 220ms ease; }
.salary { transition: border-color 240ms ease, background 240ms ease; }

@keyframes sk-shimmer { from { background-position: 100% 0; } to { background-position: -100% 0; } }
@keyframes sweep { from { transform: translateX(-100%); } to { transform: translateX(100%); } }
@keyframes busy { from { background-position: -50% 0; } to { background-position: 150% 0; } }
@keyframes pulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.08); } }
@keyframes bob { 0%, 100% { transform: translateY(-2px); } 50% { transform: translateY(-6px); } }
@keyframes check-pop { from { transform: scale(0.4); opacity: 0; } to { transform: scale(1); opacity: 1; } }
@keyframes fade-down { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) {
  .draft-enter-active, .draft-move, .saved-enter-active, .saved-move, .fade-enter-active, .fade-leave-active, .pop-enter-active, .pop-leave-active,
  .upload, .upload__icon, .progress__bar, .progress__bar::after, .sk, .skeleton-card, .draft, .draft__busy, .review, .draft__done-icon, .salary, .details[open] .payroll-grid { animation: none !important; transition: none !important; }
}
.settings { display: flex; gap: var(--space-3); flex-wrap: wrap; align-items: end; }
.settings label { display: flex; flex-direction: column; gap: 4px; }
.settings__day { width: 90px; }
.settings__hint { margin: var(--space-3) 0 0; }
.period { display: flex; gap: var(--space-3); flex-wrap: wrap; }
.period label, .payroll-grid label { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.period .input { min-width: 160px; }
.payroll-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--space-3); margin-top: var(--space-4); }
.payroll-grid .input { width: 100%; }
.review { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: var(--space-4); align-items: start; }
.review__form { min-width: 0; }
.review__form .payroll-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.review__pdf { position: sticky; top: var(--space-4); display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.salary { margin-top: var(--space-4); padding: var(--space-3); border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface-2); }
.salary--match { border-color: var(--positive); }
.salary--mismatch, .salary--missing { border-color: var(--status-warning); }
.salary__head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.salary__grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-3); margin: var(--space-3) 0 6px; }
.salary__grid dd { margin: 2px 0 0; font-weight: 650; font-variant-numeric: tabular-nums; }
.salary__diff { color: var(--negative); }
.salary__others { margin: 6px 0 0; padding-left: 18px; }
.salary__add { display: flex; align-items: center; justify-content: flex-end; gap: 10px; flex-wrap: wrap; margin-top: var(--space-3); }
.audit { margin-top: var(--space-4); padding: var(--space-3); border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface-2); }
.audit__head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.audit__head strong { margin-right: auto; }
.audit > p { margin: 8px 0 0; }
.audit__sunday { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: var(--space-3); }
.audit__sunday .input { width: 110px; }
.audit__list { list-style: none; margin: var(--space-3) 0 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.audit__item { display: flex; gap: 10px; align-items: flex-start; padding: 8px 10px; border-radius: var(--radius); background: var(--surface); border-left: 3px solid var(--border); animation: fade-down 220ms ease; }
.audit__item p { margin: 2px 0 0; color: var(--text-secondary); }
.audit__item--ok { border-left-color: var(--positive); }
.audit__item--ok .audit__icon { color: var(--positive); }
.audit__item--warning { border-left-color: var(--status-warning); }
.audit__item--warning .audit__icon { color: var(--status-warning); }
.audit__item--error { border-left-color: var(--negative); }
.audit__item--error .audit__icon { color: var(--negative); }
.audit__item--info .audit__icon { color: var(--text-secondary); }
.audit__icon { margin-top: 1px; }
.audit__body { min-width: 0; }
.audit__notes { margin-top: 4px; }
.audit__notes summary { cursor: pointer; }
.audit__notes ul { margin: 4px 0 0; padding-left: 18px; }
.details { margin-top: var(--space-4); }
.details summary { cursor: pointer; }
.warnings { margin: var(--space-3) 0 0; padding-left: 20px; color: var(--text-secondary); font-size: 0.85rem; }
.warnings li + li { margin-top: 4px; }
.error { margin-top: var(--space-3); color: var(--negative); }
.payroll__actions { margin-top: var(--space-3); }
.sheet-check { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-top: var(--space-4); }
.sheet-check--checking { color: var(--text-secondary); }
.sheet-check--new { color: var(--positive); }
.sheet-check--error { color: var(--text-secondary); }
.sheet-check--exists { display: block; padding: var(--space-3); border-radius: var(--radius); background: var(--warning-soft); border: 1px solid var(--status-warning); animation: fade-down 220ms ease; }
.sheet-check__head { display: flex; align-items: center; gap: 8px; color: var(--status-warning); }
.sheet-check--exists p { margin: 6px 0 0; color: var(--text-secondary); }
.sheet-check__confirm { display: flex; align-items: center; gap: 8px; margin-top: var(--space-3); cursor: pointer; font-weight: 600; }
.link-button { border: 0; padding: 0; background: none; color: var(--accent); font: inherit; text-decoration: underline; cursor: pointer; }
.spinner { width: 13px; height: 13px; border-radius: 50%; border: 2px solid var(--border); border-top-color: var(--accent); animation: spin 0.8s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (max-width: 1100px) { .sk-grid { grid-template-columns: 1fr; } .sk--pdf { height: 44px; } .review { grid-template-columns: minmax(0, 1fr); } .review__pdf { position: static; align-items: flex-start; } .review__preview { align-self: stretch; } }
@media (max-width: 760px) { .payroll-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 420px) { .payroll-grid { grid-template-columns: minmax(0, 1fr); } .period label { flex: 1; } .period .input { min-width: 0; width: 100%; } }
/* Buste paga da copiare su Drive */
.pending__actions { display: flex; align-items: center; gap: 10px; margin-left: auto; flex-wrap: wrap; }
.pending__file { cursor: pointer; color: var(--accent); text-decoration: underline; text-underline-offset: 2px; }
.pending__file:focus-within { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 4px; }
</style>
