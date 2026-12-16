import { defineStore } from 'pinia'
import { computed } from 'vue'
import { syncedState } from '@/core/db/tableSync'
import type { PayrollRecord } from '../domain/payroll.js'
import { payslipKey, payslipsSync, type StoredPayslip } from './payslipsDb'

/** Cedolino già salvato per lo stesso periodo, o con lo stesso PDF sotto un altro periodo. */
export interface ExistingPayslip {
  payslip: StoredPayslip
  match: 'period' | 'pdf'
}

/**
 * Buste paga salvate nel database (con una copia nel browser). Il salvataggio passa prima di qui;
 * la copia su Drive (PDF e foglio) segue, e `pendingDrive` elenca quelle ancora da fare.
 */
export const usePayslipsStore = defineStore('finance-payslips', () => {
  const { state, saveFailed } = syncedState(payslipsSync)

  const list = computed(() => [...state.value.payslips].sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || (b.month ?? 0) - (a.month ?? 0)))
  /** Cedolini nel database la cui copia su Drive manca o non è aggiornata. */
  const pendingDrive = computed(() => list.value.filter((p) => !p.driveSyncedAt))

  function findExisting(r: PayrollRecord): ExistingPayslip | null {
    if (r.year && r.month) {
      const same = state.value.payslips.find((p) => p.id === payslipKey(r))
      if (same) return { payslip: same, match: 'period' }
    }
    const hash = r.sourceHash?.toLowerCase()
    const pdf = hash ? state.value.payslips.find((p) => p.sourceHash?.toLowerCase() === hash) : undefined
    return pdf ? { payslip: pdf, match: 'pdf' } : null
  }

  /** Cedolino ordinario del mese prima (per gennaio, il dicembre dell'anno precedente). */
  function previousOf(r: Pick<PayrollRecord, 'year' | 'month'>): StoredPayslip | null {
    if (!r.year || !r.month) return null
    const year = r.month === 1 ? r.year - 1 : r.year
    const month = r.month === 1 ? 12 : r.month - 1
    return state.value.payslips.find((p) => p.year === year && p.month === month && p.type === 'Normale') ?? null
  }

  /**
   * Salva (o sostituisce) il cedolino. Un cedolino con lo stesso PDF salvato sotto un altro periodo
   * viene sostituito. La copia su Drive va rifatta: `driveSyncedAt` torna null.
   */
  function save(r: PayrollRecord): StoredPayslip {
    const id = payslipKey(r)
    const hash = r.sourceHash?.toLowerCase()
    const prev = state.value.payslips.find((p) => p.id === id)
    const samePdf = hash ? state.value.payslips.find((p) => p.id !== id && p.sourceHash?.toLowerCase() === hash) : undefined
    const next: StoredPayslip = {
      ...(JSON.parse(JSON.stringify(r)) as PayrollRecord),
      recordKey: id,
      id,
      pdfUrl: prev?.pdfUrl ?? samePdf?.pdfUrl ?? null,
      driveFileId: prev?.driveFileId ?? samePdf?.driveFileId ?? null,
      driveSyncedAt: null,
    }
    state.value.payslips = [...state.value.payslips.filter((p) => p.id !== id && p !== samePdf), next]
    return next
  }

  /** Copia su Drive riuscita: link al PDF e data della copia nel database. */
  function markOnDrive(id: string, info: { pdfUrl: string | null; driveFileId: string | null }) {
    const p = state.value.payslips.find((x) => x.id === id)
    if (!p) return
    if (info.pdfUrl) p.pdfUrl = info.pdfUrl
    if (info.driveFileId) p.driveFileId = info.driveFileId
    p.driveSyncedAt = new Date().toISOString()
  }

  return { state, saveFailed, list, pendingDrive, findExisting, previousOf, save, markOnDrive }
})
