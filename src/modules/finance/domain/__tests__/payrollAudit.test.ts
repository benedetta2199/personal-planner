import { describe, expect, it } from 'vitest'
import { extractPayrollRecord, type PayrollRecord } from '../payroll.js'
import { auditNotes, auditPayroll, easterSunday, holidaysInMonth } from '../payrollAudit.js'

/** Voci comuni di un cedolino Zucchetti (mese da 168 ore a 10,61756 €/h). */
const payslip = (period: string, voices: string[], ratei: string[], totals: [string, string, string]) =>
  `
Specializ : JUNIOR TECHNOLOGY EXPERT ${period}
PAGA BASE CONTING. 3'ELEMEN.
1.257,46000 524,22000 2,07000
PROSSIMO SCATTO TOTALE
4-2029 1.783,75000
${voices.join('\n')}
* * 000777 - Retribuzione Variabile 216,25
RATEI TOTALEsCOMPETENZE ${totals[0]}
TOTALEsTRATTENUTE ${totals[1]}
${ratei.join('\n')}
NETTOsDELsMESE
${totals[2]} €
`.trim().split('\n')

const SEPTEMBER = payslip('Settembre 2026', ['* * Z00001 Retribuzione 10,61756 168,00000 ORE 1.783,75'], ['Ferie 100,91666 56,00000 44,91666 ORE', 'Perm.Ex-Fs 18,66666 18,66666 ORE'], ['2.000,00', '315,33', '1.684,67'])

// Cedolino reale di ottobre 2026: il 4 ottobre (San Francesco) cade di domenica.
const OCTOBER = payslip(
  'Ottobre 2026',
  [
    '* * Z00001 Retribuzione 10,61756 127,00000 ORE 1.348,43',
    '* * Z00250 Ferie godute 10,61756 40,00000 ORE 424,70',
    '* * Z00260 Permessi Ex-Fs goduti 10,61756 1,00000 ORE 10,62',
    "* * Z01138 Festivita' non godute 68,60577 1,00000 GG 68,61",
  ],
  ['Ferie 115,33333 96,00000 19,33333 ORE', 'Perm.Ex-Fs 21,33333 1,00000 20,33333 ORE'],
  ['2.068,61', '375,95', '1.692,66'],
)

const read = (lines: string[]) => extractPayrollRecord('busta.pdf', lines, 'a'.repeat(64)).record
const previousOf = (record: PayrollRecord) => ({ year: record.year!, month: record.month!, details: record.details })
const byId = (checks: ReturnType<typeof auditPayroll>) => Object.fromEntries(checks.map((c) => [c.id, c]))

describe('holiday calendar', () => {
  it('computes Easter Monday and the new 4 October holiday', () => {
    expect(easterSunday(2026)).toEqual({ month: 4, day: 5 })
    expect(holidaysInMonth(2026, 4).map((h) => h.day)).toEqual([6, 25])
    expect(holidaysInMonth(2026, 10)).toEqual([{ month: 10, day: 4, name: "San Francesco d'Assisi", weekday: 0 }])
    expect(holidaysInMonth(2025, 10)).toEqual([])
    expect(holidaysInMonth(2026, 11)[0]).toMatchObject({ day: 1, weekday: 0 })
  })
})

describe('payroll audit', () => {
  it('reads permits and Sunday holiday voices', () => {
    expect(read(OCTOBER).details).toMatchObject({
      Ore_Permessi_Goduti: 1, Compenso_Permessi_Goduti: 10.62,
      Paga_Giornaliera_Festivita_Non_Godute: 68.60577, Giorni_Festivita_Non_Godute: 1, Compenso_Festivita_Non_Godute: 68.61,
    })
  })

  it('passes the real October payslip against September', () => {
    const checks = byId(auditPayroll(read(OCTOBER), { previous: previousOf(read(SEPTEMBER)) }))
    expect(checks.hours.status).toBe('ok')
    expect(checks['sunday-holidays'].status).toBe('ok')
    expect(checks.leave.status).toBe('ok')
    expect(checks.amounts.status).toBe('ok')
    expect(checks.totals.status).toBe('ok')
  })

  it('flags missing hours compared with the previous payslip', () => {
    const lines = OCTOBER.filter((line) => !line.includes('Z00260'))
    const checks = byId(auditPayroll(read(lines), { previous: previousOf(read(SEPTEMBER)) }))
    expect(checks.hours).toMatchObject({ status: 'error' })
    expect(checks.hours.message).toContain('167 h invece di 168 h')
  })

  it('flags a Sunday holiday that was not paid', () => {
    const november = payslip('Novembre 2026', ['* * Z00001 Retribuzione 10,61756 168,00000 ORE 1.783,75'], [], ['2.000,00', '307,74', '1.692,26'])
    const checks = byId(auditPayroll(read(november)))
    expect(checks['sunday-holidays'].status).toBe('error')
    expect(checks['sunday-holidays'].message).toContain('domenica 1 novembre')
  })

  it('checks Sunday work hours and the 30% premium', () => {
    const withSunday = payslip(
      'Settembre 2026',
      ['* * Z00001 Retribuzione 10,61756 168,00000 ORE 1.783,75', '* * Z00120 Lavoro domenicale 10,61756 8,00000 ORE 84,94'],
      [],
      ['2.084,94', '315,33', '1.769,61'],
    )
    const record = read(withSunday)
    expect(record.details).toMatchObject({ Ore_Lavoro_Domenicale: 8, Compenso_Lavoro_Domenicale: 84.94 })
    expect(byId(auditPayroll(record))['sunday-work']).toMatchObject({ status: 'error' })
    expect(byId(auditPayroll(read(SEPTEMBER), { sundayHoursWorked: 4 }))['sunday-work'].status).toBe('error')
    expect(byId(auditPayroll(read(SEPTEMBER), { sundayHoursWorked: 0 }))['sunday-work'].status).toBe('ok')
  })

  it('counts the patron saint day among weekday holidays', () => {
    const june = read(SEPTEMBER)
    june.month = 6
    june.details.Ore_Festivita_Godute = 16 // 2 giugno + 24 giugno, entrambi infrasettimanali nel 2026
    const without = byId(auditPayroll(june))['weekday-holidays']
    expect(without.status).toBe('warning')
    expect(without.message).toContain('santo patrono')
    const withPatron = byId(auditPayroll(june, { patron: { month: 6, day: 24 } }))['weekday-holidays']
    expect(withPatron.status).toBe('ok')
    expect(withPatron.notes).toContain('Festiva: mercoledì 24 giugno (Santo patrono)')
    // Un patrono che coincide con una festa nazionale non si conta due volte.
    expect(holidaysInMonth(2026, 6, { month: 6, day: 2 })).toHaveLength(1)
  })

  it('summarises only anomalies for the sheet notes', () => {
    const lines = OCTOBER.filter((line) => !line.includes('Z00260'))
    const notes = auditNotes(auditPayroll(read(lines), { previous: previousOf(read(SEPTEMBER)) }))
    expect(notes).toContain('❌ Ore conteggiate')
    expect(notes).not.toContain('Totali')
    expect(auditNotes(auditPayroll(read(OCTOBER), { previous: previousOf(read(SEPTEMBER)) }))).toBe('')
  })
})
