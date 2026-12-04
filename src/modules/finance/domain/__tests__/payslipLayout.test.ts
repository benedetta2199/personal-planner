import { describe, expect, it } from 'vitest'
import { extractPayrollRecord } from '../payroll.js'
import { buildPdfLines, parseItNumber, type PdfTextItem, type PdfTextLine } from '../payslipLayout.js'
import { auditPayroll } from '../payrollAudit.js'

/**
 * Riga posizionata come la produce pdf.js: ogni cella è "x-right|testo".
 * Le coordinate vengono da un cedolino Zucchetti reale (aprile 2026).
 */
let nextY = 800
const L = (...cells: string[]): PdfTextLine => ({
  page: 1,
  y: (nextY -= 10),
  cells: cells.map((cell) => {
    const [range, ...text] = cell.split('|')
    const [x, right] = range.split('-').map(Number)
    return { x, right, text: text.join('|') }
  }),
})

const HEADER = [
  L('28-185|Specializ : JUNIOR TECHNOLOGY EXPERT', '430-476|Aprile 2026'),
  L('75-117|PAGA BASE', '155-194|CONTING.', '240-282|3\'ELEMEN.'),
  L('27-29|I', '34-35|I', '107-152|1.257,46000', '196-234|524,22000', '289-318|2,07000'),
  L('39-71|PROSSIMO SCATTO', '520-544|TOTALE'),
  L('39-64|4-2029', '525-569|1.783,75000'),
  L('86-163|VOCIsVARIABILIsDELsMESE', '251-297|IMPORTOsBASE', '352-393|RIFERIMENTO', '448-484|TRATTENUTE', '518-555|COMPETENZE'),
]

const BASE_VOICES = [
  L('25-114|* * Z00001 Retribuzione', '281-315|10,61756', '364-420|168,00000 ORE', '537-569|1.783,75'),
  L('25-65|* * 000777', '71-155|- Retribuzione Variabile', '544-569|216,25'),
  L('39-133|ZP0100 - Festivita\' godute', '373-420|8,00000 ORE'),
  L('39-127|Z20006 Quota iscrizione', '133-160|FONTE', '478-493|3,62'),
  L('25-29|*', '39-127|Z20006 Quota iscrizione', '133-160|FONTE', '270-295|C/Ditta', '502-504|(', '549-569|11,88', '571-574|)'),
  L('39-126|Z20008 T.F.R. trasferito', '130-157|FONTE', '290-315|148,15', '364-402|100,00000', '404-411|%', '433-435|(', '469-493|148,15', '495-498|)'),
  L('25-29|*', '39-149|Z31000 Contributo Fondo EST', '478-493|2,00'),
  L('25-29|*', '39-122|Z00000 Contributo IVS', '284-315|2.000,00', '373-402|5,84000', '404-411|%', '469-493|116,80'),
  L('25-29|*', '39-128|Z00071 Contributo CIGS', '284-315|2.000,00', '373-402|0,30000', '404-411|%', '478-493|6,01'),
  L('39-110|Z20000 Contr. base', '114-190|FONTE su retr.TFR', '284-315|2.000,00', '373-402|0,55000', '404-411|%', '473-493|11,00'),
  L('25-29|*', '39-110|Z20000 Contr. base', '114-190|FONTE su retr.TFR', '270-295|C/Ditta', '372-402|1,05000', '404-411|%', '502-504|(', '549-569|21,00', '571-574|)'),
  L('39-150|004354 ENTE BILAT.COMMERCIO', '284-315|1.781,68', '373-402|0,05000', '404-411|%', '478-493|0,89'),
  L('25-29|*', '39-150|004354 ENTE BILAT.COMMERCIO', '270-295|C/Ditta', '372-402|0,10000', '404-411|%', '502-504|(', '553-569|1,78', '571-574|)'),
  L('25-29|*', '39-130|F01998 Ctr.prev.compl.deducib.', '295-315|47,50'),
  L('39-110|F02000 Imponibile IRPEF', '284-315|1.735,64'),
  L('39-100|F02010 IRPEF lorda', '290-315|399,20'),
  L('39-110|F02500 Detrazioni lav.dip.', '290-315|221,46'),
  L('39-105|F03020 Ritenute IRPEF', '469-493|177,74'),
  L('39-160|F03320 Imponibile rinnovi L.199/25 c.7', '290-315|126,71'),
  L('39-160|F03325 Imposta sostitutiva L.199/25 c.7', '478-493|6,34'),
]

const footer = (ratei: PdfTextLine[], totals = ['2.000,00', '324,40', '1.675,60'], rounding?: string) => [
  L('22-500|sModellospersprocedure sdellasZUCCHETTIsdisLodi'),
  L('28-80|PROGRESSIVI'),
  L('92-129|Imp. INPS', '240-281|Imp. IRPEF', '308-357|IRPEF pagata'),
  L('99-130|3.048,00', '250-281|2.651,52', '332-357|302,69'),
  L('28-43|RATEI', '423-480|TOTALEsCOMPETENZE', `547-578|${totals[0]}`),
  L('122-163|Residuo AP', '188-221|Maturato', '252-278|Goduto', '317-336|Saldo'),
  L('424-478|TOTALEsTRATTENUTE', `553-578|${totals[1]}`),
  ...ratei,
  L('425-477|ARROTONDAMENTO', ...(rounding ? [`553-578|${rounding}`] : [])),
  L('487-534|NETTOsDELsMESE'),
  L(`510-563|${totals[2]} €`),
]

const APRIL_RATEI = [
  L('30-49|Ferie', '188-221|28,83333', '317-350|28,83333', '374-390|ORE'),
  L('30-71|Perm.Ex-Fs', '188-217|5,33333', '317-346|5,33333', '374-390|ORE'),
]

const read = (lines: PdfTextLine[], name = 'busta.pdf') => extractPayrollRecord(name, lines, 'a'.repeat(64))

describe('positioned payslip layout', () => {
  it('reads every column of the real April layout and checks the totals', () => {
    const { record, warnings, unrecognized } = read([...HEADER, ...BASE_VOICES, ...footer(APRIL_RATEI)])
    expect(warnings).toEqual([])
    expect(unrecognized).toEqual([])
    expect(record).toMatchObject({ recordKey: '2026-04-normale', netPay: 167560, grossPay: 200000, totalDeductions: 32440, hoursWorked: 168 })
    expect(record.details).toMatchObject({
      Paga_Base: 1257.46, Contingenza: 524.22, Terzo_Elemento: 2.07, Totale_Retribuzione_Base: 1783.75,
      Paga_Oraria: 10.61756, Ore_Lavorate: 168, Compenso: 1783.75, Ore_Festivita_Godute: 8,
      Quota_Iscrizione_FONTE: 3.62, Quota_Iscrizione_FONTE_Azienda: 11.88, TFR_trasferito_FONTE: 148.15,
      Contr_aggiuntivi_FONTE_Azienda_Percentuale: 1.05, Contr_aggiuntivi_FONTE_Azienda: 21,
      IRPEF_Imponibile_Base: 1735.64, IRPEF_Pagata: 177.74,
      Ferie_Maturate: 28.83333, Ferie_Godute: 0, Ferie_Restanti: 28.83333,
      Permessi_Maturati: 5.33333, Permessi_Goduti: 0, Permessi_Restanti: 5.33333,
      Progressivo_Imp_INPS: 3048, Progressivo_Imp_IRPEF: 2651.52, Progressivo_IRPEF_Pagata: 302.69,
    })
    expect(record.details.Arrotondamento).toBeUndefined()
  })

  it('places leave balances by column when "Residuo AP" appears at the start of a new year', () => {
    const ratei = [
      // Residuo dell'anno precedente + maturato, nessun goduto.
      L('30-49|Ferie', '122-155|19,33333', '188-221|14,41666', '317-350|33,75000', '374-390|ORE'),
      // Residuo e goduto, nessun maturato nel mese.
      L('30-71|Perm.Ex-Fs', '122-155|20,33333', '252-278|4,00000', '317-346|16,33333', '374-390|ORE'),
      L('30-45|ROL', '188-217|2,00000', '317-346|2,00000', '374-390|ORE'),
    ]
    const { record, warnings } = read([...HEADER, ...BASE_VOICES, ...footer(ratei)])
    expect(warnings).toEqual([])
    expect(record.details).toMatchObject({
      Ferie_Residuo_AP: 19.33333, Ferie_Maturate: 14.41666, Ferie_Godute: 0, Ferie_Restanti: 33.75,
      Permessi_Residuo_AP: 20.33333, Permessi_Maturati: 0, Permessi_Goduti: 4, Permessi_Restanti: 16.33333,
      ROL_Maturati: 2, ROL_Goduti: 0, ROL_Restanti: 2,
    })
    expect(record.vacationRemaining).toBe(33.75)
  })

  it('recognises voices by description even if the payroll codes change', () => {
    const recoded = BASE_VOICES.map((line) => ({
      ...line,
      cells: line.cells.map((cell) => ({ ...cell, text: cell.text.replace(/\b(Z0000[01]|Z00071|ZP0100|Z20008)\b/, 'X99999') })),
    }))
    const { record, warnings } = read([...HEADER, ...recoded, ...footer(APRIL_RATEI)])
    expect(warnings).toEqual([])
    expect(record.details).toMatchObject({ Ore_Lavorate: 168, Compenso: 1783.75, Contributo_IVS_Trattenuta: 116.8, Contributo_CIGS_Trattenuta: 6.01, Ore_Festivita_Godute: 8, TFR_trasferito_FONTE: 148.15 })
  })

  it('reports new, unknown voices and keeps the totals consistent', () => {
    const voices = [...BASE_VOICES, L('25-29|*', '39-160|Z09999 Premio di risultato', '537-569|300,00'), L('39-160|Z08888 Trattenuta mensa', '478-493|25,00')]
    const { record, warnings, unrecognized } = read([...HEADER, ...voices, ...footer(APRIL_RATEI, ['2.300,00', '349,40', '1.950,60'])])
    expect(record.netPay).toBe(195060)
    expect(unrecognized).toEqual(['Z09999 Premio di risultato: competenza 300,00 €', 'Z08888 Trattenuta mensa: trattenuta 25,00 €'])
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('Voci non riconosciute')
  })

  it('warns when the voices read do not add up to the payslip totals', () => {
    const voices = BASE_VOICES.filter((line) => !line.cells.some((cell) => cell.text.includes('Contributo IVS')))
    const { warnings } = read([...HEADER, ...voices, ...footer(APRIL_RATEI)])
    expect(warnings.join(' ')).toContain('sommano 207,60 € di trattenute, ma il totale del cedolino è 324,40 €')
  })

  it('keeps a December payslip "Normale" when the 13th month is paid with the salary', () => {
    const december = [L('28-185|Specializ : JUNIOR TECHNOLOGY EXPERT', '430-476|Dicembre 2026'), ...HEADER.slice(1)]
    const voices = [...BASE_VOICES, L('25-114|* * Z50021 13ma Mensilita\'', '281-315|10,61756', '364-420|168,00000 ORE', '537-569|1.783,75')]
    const { record } = read([...december, ...voices, ...footer(APRIL_RATEI, ['3.783,75', '324,40', '3.459,35'])])
    expect(record).toMatchObject({ recordKey: '2026-12-normale', type: 'Normale' })
    expect(record.details).toMatchObject({ Ore_Mensilita_Aggiuntiva: 168, Importo_Mensilita_Aggiuntiva: 1783.75, Compenso: 1783.75 })
  })

  it('marks a separate "AGG." payslip as the additional month', () => {
    const lines = [
      L('28-185|Specializ : JUNIOR TECHNOLOGY EXPERT', '430-490|Dicembre 2026 AGG.'),
      ...HEADER.slice(5),
      L('25-114|* * Z50021 13ma Mensilita\'', '281-315|10,61756', '364-420|168,00000 ORE', '537-569|1.783,75'),
      ...footer(APRIL_RATEI, ['1.783,75', '0,00', '1.783,75']),
    ]
    expect(read(lines).record).toMatchObject({ recordKey: '2026-12-tredicesima', type: 'Tredicesima' })
  })

  it('reads the rounding and includes it in the net pay check', () => {
    const { record } = read([...HEADER, ...BASE_VOICES, ...footer(APRIL_RATEI, ['2.000,00', '324,40', '1.676,00'], '0,40')])
    expect(record.details.Arrotondamento).toBe(0.4)
    const totals = auditPayroll(record).find((check) => check.id === 'totals')
    expect(totals?.status).toBe('ok')
  })
})

describe('november 2026 layout', () => {
  it('adds up several "Festivita\' non godute" voices (November 2026)', () => {
    const voices = [
      L('25-114|* * Z00001 Retribuzione', '281-315|10,82589', '364-420|168,00000 ORE', '537-569|1.818,75'),
      L("25-150|* * Z01138 Festivita' non godute", '281-315|69,95192', '373-420|1,00000 GG', '549-569|69,95'),
      L("25-150|* * Z01250 Festivita' non godute", '281-315|69,95192', '373-420|1,00000 GG', '549-569|69,95'),
    ]
    const { record } = read([...HEADER, ...voices, ...footer(APRIL_RATEI, ['1.958,65', '0,00', '1.958,65'])])
    expect(record.details).toMatchObject({ Giorni_Festivita_Non_Godute: 2, Compenso_Festivita_Non_Godute: 139.9, Paga_Giornaliera_Festivita_Non_Godute: 69.95192 })
  })
})

describe('pdf text lines', () => {
  const item = (str: string, x: number, y: number, width = 20): PdfTextItem => ({ str, transform: [7, 0, 0, 7, x, y], width })

  it('groups fragments by line regardless of the order they appear in the PDF', () => {
    const items = [
      item('ARROTONDAMENTO', 425, 113.3, 52),
      item('5,33333', 188, 110.9),
      item('Perm.Ex-Fs', 30, 110.33),
      item('TOTALEsTRATTENUTE', 424, 125.3, 54),
      item('324,40', 553, 123.6),
      item('28,83333', 188, 121.3),
      item('Ferie', 30, 120.73),
    ]
    const text = (lines: PdfTextLine[]) => lines.map((line) => line.cells.map((cell) => cell.text).join(' '))
    const expected = ['TOTALEsTRATTENUTE 324,40', 'Ferie 28,83333', 'ARROTONDAMENTO', 'Perm.Ex-Fs 5,33333']
    expect(text(buildPdfLines([items]))).toEqual(expected)
    expect(text(buildPdfLines([[...items].reverse()]))).toEqual(expected)
  })

  it('keeps pages in sequence and drops fake-bold duplicates', () => {
    const lines = buildPdfLines([[item('Prima', 30, 100), item('Prima', 30.4, 100)], [item('Seconda', 30, 700)]])
    expect(lines.map((line) => [line.page, line.cells.map((cell) => cell.text).join(' ')])).toEqual([[1, 'Prima'], [2, 'Seconda']])
  })

  it('parses Italian numbers with a trailing minus sign', () => {
    expect(parseItNumber('1.257,46000')).toBe(1257.46)
    expect(parseItNumber('12,34-')).toBe(-12.34)
    expect(parseItNumber('(148,15)')).toBe(148.15)
    expect(parseItNumber('abc')).toBeNull()
  })
})
