/**
 * Buste paga ↔ tabella `payslips` del database. Il database è la fonte dei dati; ogni cedolino
 * viene poi copiato su Google Drive (PDF e riga del foglio busta_paga_<anno>), e `driveSyncedAt`
 * dice se quella copia è aggiornata. Importi: centesimi nell'app, euro nel database (come lo storico).
 */
import type { Row, Rows, SyncedModuleDef } from '@/core/db/tableSync'
import { isObj, str } from '@/core/db/rowHelpers'
import type { PayrollRecord } from '../domain/payroll.js'

export interface StoredPayslip extends PayrollRecord {
  /** Uguale a `recordKey` (anno-mese-tipo): un cedolino per periodo. */
  id: string
  pdfUrl: string | null
  driveFileId: string | null
  /** Quando PDF e riga del foglio sono stati copiati su Drive; null = copia da fare o da rifare. */
  driveSyncedAt: string | null
}

export interface PayslipsData {
  version: 1
  payslips: StoredPayslip[]
}

/** Chiave del periodo, la stessa del server: «2026-03-normale». */
export const payslipKey = (r: Pick<PayrollRecord, 'year' | 'month' | 'type'>) => `${r.year}-${String(r.month).padStart(2, '0')}-${r.type.toLowerCase().replace(/[^a-z0-9]/g, '')}`

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null)
const euros = (c: number | null | undefined) => (typeof c === 'number' ? c / 100 : null)
const cents = (v: unknown) => {
  const n = num(v)
  return n === null ? null : Math.round(n * 100)
}
const sortedNumbers = (o: unknown) =>
  isObj(o) ? Object.fromEntries(Object.keys(o).sort().flatMap((k) => (num(o[k]) === null ? [] : [[k, num(o[k])!]]))) : {}
const instant = (v: unknown) => {
  const t = typeof v === 'string' ? Date.parse(v) : NaN
  return Number.isNaN(t) ? null : str(v)
}

export const emptyPayslips = (): PayslipsData => ({ version: 1, payslips: [] })

export function normalizePayslips(raw: unknown): PayslipsData | null {
  return isObj(raw) && Array.isArray(raw.payslips) ? { version: 1, payslips: raw.payslips as StoredPayslip[] } : null
}

/** Una riga per periodo; la stessa impronta del PDF una volta sola (il database lo richiede). */
export function payslipsToRows(s: PayslipsData): Rows {
  const ids = new Set<string>()
  const hashes = new Set<string>()
  const rows: Row[] = []
  for (const p of s.payslips) {
    if (!p.year || !p.month) continue
    const id = payslipKey(p)
    if (ids.has(id)) continue
    ids.add(id)
    const hash = p.sourceHash ? p.sourceHash.toLowerCase() : ''
    const sourceHash = hash && !hashes.has(hash) ? hash : null
    if (sourceHash) hashes.add(sourceHash)
    rows.push({
      id,
      year: p.year,
      month: p.month,
      type: p.type || 'Normale',
      base_pay: euros(p.basePay),
      gross_pay: euros(p.grossPay),
      total_deductions: euros(p.totalDeductions),
      net_pay: euros(p.netPay),
      hours_worked: num(p.hoursWorked),
      inps_taxable: euros(p.inpsTaxable),
      irpef_taxable: euros(p.irpefTaxable),
      irpef_paid: euros(p.irpefPaid),
      vacation_remaining: num(p.vacationRemaining),
      permits_remaining: num(p.permitsRemaining),
      details: sortedNumbers(p.details),
      notes: p.notes || null,
      source_hash: sourceHash,
      pdf_url: p.pdfUrl || null,
      drive_file_id: p.driveFileId || null,
      drive_synced_at: instant(p.driveSyncedAt),
    })
  }
  return { payslips: rows }
}

export function payslipsFromRows(rows: Rows): PayslipsData {
  const payslips: StoredPayslip[] = [...(rows.payslips ?? [])]
    .sort((a, b) => Number(b.year) - Number(a.year) || Number(b.month) - Number(a.month) || str(a.type).localeCompare(str(b.type)))
    .map((r) => ({
      id: str(r.id),
      recordKey: str(r.id),
      year: num(r.year),
      month: num(r.month),
      type: str(r.type) || 'Normale',
      basePay: cents(r.base_pay),
      grossPay: cents(r.gross_pay),
      totalDeductions: cents(r.total_deductions),
      netPay: cents(r.net_pay),
      hoursWorked: num(r.hours_worked),
      inpsTaxable: cents(r.inps_taxable),
      irpefTaxable: cents(r.irpef_taxable),
      irpefPaid: cents(r.irpef_paid),
      vacationRemaining: num(r.vacation_remaining),
      permitsRemaining: num(r.permits_remaining),
      details: sortedNumbers(r.details) as Record<string, number>,
      sourceHash: str(r.source_hash),
      ...(r.notes ? { notes: str(r.notes) } : {}),
      pdfUrl: r.pdf_url ? str(r.pdf_url) : null,
      driveFileId: r.drive_file_id ? str(r.drive_file_id) : null,
      driveSyncedAt: r.drive_synced_at ? str(r.drive_synced_at) : null,
    }))
  return { version: 1, payslips }
}

/** Aggiunge i cedolini che mancano, senza toccare quelli già presenti. */
export function mergePayslips(base: PayslipsData, extra: PayslipsData): PayslipsData {
  const ids = new Set(base.payslips.map((p) => p.id))
  return { version: 1, payslips: [...base.payslips, ...extra.payslips.filter((p) => !ids.has(p.id))] }
}

export const payslipsSync: SyncedModuleDef<PayslipsData> = {
  id: 'payslips',
  tables: [{ name: 'payslips', key: ['id'] }],
  empty: emptyPayslips,
  toRows: payslipsToRows,
  fromRows: payslipsFromRows,
  normalize: normalizePayslips,
  merge: mergePayslips,
}
