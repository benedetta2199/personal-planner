import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { Row, Rows } from '@/core/db/tableSync'
import { resetTableSyncForTests } from '@/core/db/tableSync'
import type { PayrollRecord } from '../domain'
import { payslipKey, payslipsFromRows, payslipsToRows, type PayslipsData } from './payslipsDb'
import { usePayslipsStore } from './payslipsStore'

function record(year: number, month: number, over: Partial<PayrollRecord> = {}): PayrollRecord {
  return {
    recordKey: '',
    year,
    month,
    type: 'Normale',
    basePay: 180_000,
    grossPay: 210_050,
    totalDeductions: 50_025,
    netPay: 160_025,
    hoursWorked: 168,
    inpsTaxable: 205_000,
    irpefTaxable: 185_000,
    irpefPaid: 30_012,
    vacationRemaining: 12.5,
    permitsRemaining: 30.25,
    details: { Ore_Lavorate: 168, Ferie_Maturate: 14.41666, Netto_Busta: 1600.25 },
    sourceHash: `${year}${month}`.padEnd(64, 'a'),
    ...over,
  }
}

/** Come tornano dal database: numeric come numeri, chiavi JSON riordinate, istanti con «+00:00». */
function asFromDb(rows: Rows): Rows {
  return {
    payslips: rows.payslips.map((r): Row => ({
      ...r,
      details: Object.fromEntries(Object.entries(r.details as object).reverse()),
      drive_synced_at: typeof r.drive_synced_at === 'string' ? r.drive_synced_at.replace('Z', '+00:00') : r.drive_synced_at,
      user_id: 'u1',
      created_at: '2026-12-12T08:00:00+00:00',
      updated_at: '2026-12-12T08:00:00+00:00',
    })),
  }
}

describe('buste paga ↔ tabella', () => {
  const data: PayslipsData = {
    version: 1,
    payslips: [
      { ...record(2026, 3), id: '2026-03-normale', pdfUrl: 'https://drive/p.pdf', driveFileId: 'f1', driveSyncedAt: '2026-04-02T10:00:00.000Z' },
      { ...record(2026, 12, { type: 'Tredicesima', notes: 'Verifica: nessuna anomalia' }), id: '2026-12-tredicesima', pdfUrl: null, driveFileId: null, driveSyncedAt: null },
    ],
  }

  it('importi in euro nel database, in centesimi nell\'app, senza errori di arrotondamento', () => {
    const rows = payslipsToRows(data)
    expect(rows.payslips[0]).toMatchObject({ id: '2026-03-normale', net_pay: 1600.25, irpef_paid: 300.12, hours_worked: 168, vacation_remaining: 12.5 })
    const back = payslipsFromRows(asFromDb(rows)).payslips.find((p) => p.id === '2026-03-normale')!
    expect(back).toMatchObject({ netPay: 160_025, irpefPaid: 30_012, hoursWorked: 168, details: { Ferie_Maturate: 14.41666 } })
  })

  it('salvare e rileggere non produce differenze', () => {
    const rows = payslipsToRows(data)
    const byId = (r: Rows) => Object.fromEntries(r.payslips.map((x) => [x.id, x]))
    const again = payslipsToRows(payslipsFromRows(asFromDb(rows)))
    // L'istante torna con «+00:00»: stesso momento, testo diverso (il motore lo assorbe alla prima lettura).
    const same = (r: Rows) => byId({ payslips: r.payslips.map((x) => ({ ...x, drive_synced_at: x.drive_synced_at ? Date.parse(String(x.drive_synced_at)) : null })) })
    expect(same(again)).toEqual(same(rows))
  })

  it('una riga per periodo e la stessa impronta del PDF una volta sola', () => {
    const doubled: PayslipsData = { version: 1, payslips: [...data.payslips, { ...data.payslips[0] }, { ...data.payslips[1], ...record(2026, 4), id: 'x', sourceHash: data.payslips[0].sourceHash, pdfUrl: null, driveFileId: null, driveSyncedAt: null }] }
    const rows = payslipsToRows(doubled).payslips
    expect(rows.map((r) => r.id)).toEqual(['2026-03-normale', '2026-12-tredicesima', '2026-04-normale'])
    expect(rows.filter((r) => r.source_hash === data.payslips[0].sourceHash)).toHaveLength(1)
  })
})

describe('archivio delle buste paga', () => {
  beforeEach(() => {
    resetTableSyncForTests()
    setActivePinia(createPinia())
  })

  it('salvare lo stesso periodo sostituisce il cedolino e la copia su Drive va rifatta', () => {
    const store = usePayslipsStore()
    const first = store.save(record(2026, 3))
    store.markOnDrive(first.id, { pdfUrl: 'https://drive/p.pdf', driveFileId: 'f1' })
    expect(store.pendingDrive).toHaveLength(0)
    store.save(record(2026, 3, { netPay: 170_000 }))
    expect(store.state.payslips).toHaveLength(1)
    expect(store.state.payslips[0]).toMatchObject({ id: payslipKey(record(2026, 3)), netPay: 170_000, pdfUrl: 'https://drive/p.pdf', driveSyncedAt: null })
    expect(store.pendingDrive).toHaveLength(1)
  })

  it('riconosce un doppione per periodo o per PDF, e sposta il PDF nel nuovo periodo', () => {
    const store = usePayslipsStore()
    store.save(record(2026, 2))
    expect(store.findExisting(record(2026, 2, { sourceHash: 'b'.repeat(64) }))?.match).toBe('period')
    const samePdf = record(2026, 5, { sourceHash: record(2026, 2).sourceHash })
    expect(store.findExisting(samePdf)?.match).toBe('pdf')
    store.save(samePdf)
    expect(store.state.payslips.map((p) => p.id)).toEqual(['2026-05-normale'])
    expect(store.findExisting(record(2026, 7, { sourceHash: 'c'.repeat(64) }))).toBeNull()
  })

  it('cedolino precedente: il mese prima, ordinario; per gennaio il dicembre dell\'anno prima', () => {
    const store = usePayslipsStore()
    store.save(record(2025, 12))
    store.save(record(2026, 1, { type: 'Quattordicesima' }))
    store.save(record(2026, 1))
    expect(store.previousOf({ year: 2026, month: 1 })?.id).toBe('2025-12-normale')
    expect(store.previousOf({ year: 2026, month: 2 })?.id).toBe('2026-01-normale')
    expect(store.previousOf({ year: 2026, month: 4 })).toBeNull()
  })
})
