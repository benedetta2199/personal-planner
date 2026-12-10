import type { PayrollRecord } from './payroll.js'

/**
 * Verifica di un cedolino (layout Zucchetti, CCNL Terziario/Commercio):
 * ore rispetto al cedolino precedente, festività, lavoro domenicale, ferie/permessi,
 * importi delle voci e totali. Tutto in euro/ore come in `record.details`.
 */

export type AuditStatus = 'ok' | 'warning' | 'error' | 'info'

export interface AuditCheck {
  id: string
  title: string
  status: AuditStatus
  message: string
  notes: string[]
}

/** Cedolino del mese precedente (dal foglio o tra quelli caricati). */
export interface PreviousPayroll {
  year: number
  month: number
  details: Record<string, number>
}

export interface AuditOptions {
  previous?: PreviousPayroll | null
  /** Ore lavorate di domenica dichiarate dall'utente (null = non indicate). */
  sundayHoursWorked?: number | null
  /** Santo patrono del luogo di lavoro: festività retribuita come quelle nazionali (null = non considerato). */
  patron?: PatronDay | null
}

/** Giorno del santo patrono (es. 24 giugno, San Giovanni). */
export interface PatronDay {
  month: number
  day: number
}

/** Parametri contrattuali usati nei controlli. */
export const CCNL_RULES = {
  /** Maggiorazione per il lavoro domenicale (CCNL Terziario: 30% della quota oraria). */
  sundayPremium: 0.3,
  /** Quota giornaliera per le festività cadute di domenica: 1/26 della retribuzione mensile. */
  dailyDivisor: 26,
  /** Ore di una giornata (40 ore su 5 giorni). */
  dailyHours: 8,
} as const

const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre']
const WEEKDAYS = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato']

// ---- Calendario festività -----------------------------------------------------------

export interface Holiday {
  month: number
  day: number
  name: string
  /** 0 = domenica … 6 = sabato. */
  weekday: number
}

/** Domenica di Pasqua (algoritmo gregoriano anonimo). */
export function easterSunday(year: number): { month: number; day: number } {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return { month, day }
}

/** Festività nazionali retribuite (Pasqua esclusa: cade sempre di domenica e non dà diritto al pagamento aggiuntivo). */
export function italianHolidays(year: number): Holiday[] {
  const easter = easterSunday(year)
  const easterMonday = new Date(Date.UTC(year, easter.month - 1, easter.day + 1))
  const list: [number, number, string][] = [
    [1, 1, 'Capodanno'],
    [1, 6, 'Epifania'],
    [easterMonday.getUTCMonth() + 1, easterMonday.getUTCDate(), "Lunedì dell'Angelo"],
    [4, 25, 'Festa della Liberazione'],
    [5, 1, 'Festa del Lavoro'],
    [6, 2, 'Festa della Repubblica'],
    [8, 15, 'Ferragosto'],
    [11, 1, 'Ognissanti'],
    [12, 8, 'Immacolata'],
    [12, 25, 'Natale'],
    [12, 26, 'Santo Stefano'],
  ]
  // San Francesco d'Assisi è festa nazionale dal 2026 (L. 151/2025).
  if (year >= 2026) list.push([10, 4, "San Francesco d'Assisi"])
  return list
    .map(([month, day, name]) => ({ month, day, name, weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay() }))
    .sort((x, y) => x.month - y.month || x.day - y.day)
}

/** Festività nazionali più il santo patrono, se indicato e non già festa nazionale. */
export function paidHolidays(year: number, patron: PatronDay | null = null): Holiday[] {
  const list = italianHolidays(year)
  if (!patron || list.some((h) => h.month === patron.month && h.day === patron.day)) return list
  const date = new Date(Date.UTC(year, patron.month - 1, patron.day))
  // 29 febbraio in un anno non bisestile: nessuna festa patronale.
  if (date.getUTCMonth() !== patron.month - 1) return list
  return [...list, { month: patron.month, day: patron.day, name: 'Santo patrono', weekday: date.getUTCDay() }].sort((x, y) => x.month - y.month || x.day - y.day)
}

export function holidaysInMonth(year: number, month: number, patron: PatronDay | null = null): Holiday[] {
  return paidHolidays(year, patron).filter((holiday) => holiday.month === month)
}

// ---- Utilità ------------------------------------------------------------------------

/** Punto delle migliaia sempre presente (1.203,56): vedi `numberFormat` in core/utils/format. */
const GROUPING = { useGrouping: 'always' as unknown as boolean }
const eur = (value: number) => new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', ...GROUPING }).format(value)
/** Paga oraria/giornaliera: con i decimali del cedolino. */
const rateEur = (value: number) => new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 5, ...GROUPING }).format(value)
const hrs = (value: number) => `${new Intl.NumberFormat('it-IT', { maximumFractionDigits: 2, ...GROUPING }).format(value)} h`
const round2 = (value: number) => Math.round(value * 100) / 100
const near = (a: number, b: number, tolerance = 0.011) => Math.abs(a - b) <= tolerance
const holidayLabel = (h: Holiday) => `${WEEKDAYS[h.weekday]} ${h.day} ${MONTHS[h.month - 1]} (${h.name})`

function value(details: Record<string, number>, column: string): number {
  const v = details[column]
  return typeof v === 'number' && Number.isFinite(v) ? v : 0
}

function has(details: Record<string, number>, column: string): boolean {
  return typeof details[column] === 'number' && Number.isFinite(details[column])
}

/** Ore "a divisore" del mese: retribuzione ordinaria + ferie + permessi goduti. */
function accountedHours(details: Record<string, number>): number {
  return round2(value(details, 'Ore_Lavorate') + value(details, 'Ore_Ferie_Godute') + value(details, 'Ore_Permessi_Goduti'))
}

const check = (id: string, title: string, status: AuditStatus, message: string, notes: string[] = []): AuditCheck => ({ id, title, status, message, notes })

/** Il cedolino precedente è proprio quello del mese prima? */
function isPreviousMonth(record: Pick<PayrollRecord, 'year' | 'month'>, previous: PreviousPayroll): boolean {
  if (!record.year || !record.month) return false
  const year = record.month === 1 ? record.year - 1 : record.year
  const month = record.month === 1 ? 12 : record.month - 1
  return previous.year === year && previous.month === month
}

// ---- Controlli ----------------------------------------------------------------------

function checkHours(record: PayrollRecord, previous: PreviousPayroll | null): AuditCheck {
  const d = record.details
  const title = 'Ore conteggiate'
  if (!has(d, 'Ore_Lavorate')) return check('hours', title, 'warning', 'Ore di retribuzione ordinaria (Z00001) non lette dal cedolino.')
  const current = accountedHours(d)
  const breakdown = `${hrs(value(d, 'Ore_Lavorate'))} retribuzione + ${hrs(value(d, 'Ore_Ferie_Godute'))} ferie + ${hrs(value(d, 'Ore_Permessi_Goduti'))} permessi = ${hrs(current)}`
  const notes = [breakdown]
  const rate = value(d, 'Paga_Oraria')
  const base = value(d, 'Totale_Retribuzione_Base')
  const divisor = rate > 0 && base > 0 ? round2(base / rate) : null
  if (divisor !== null) notes.push(`Divisore orario: ${eur(base)} / ${rateEur(rate)} = ${hrs(divisor)}`)
  if (has(d, 'Ore_Sottratte')) notes.push(`Ore sottratte per assunzione/cessazione: ${hrs(value(d, 'Ore_Sottratte'))}`)

  const previousHours = previous && has(previous.details, 'Ore_Lavorate') ? accountedHours(previous.details) : null
  if (previousHours !== null) notes.push(`Mese precedente: ${hrs(previousHours)}`)
  const expected = previousHours ?? divisor
  if (expected === null) return check('hours', title, 'info', `Ore del mese: ${hrs(current)}. Manca il cedolino precedente per il confronto.`, notes)
  if (near(current, expected, 0.01)) {
    return check('hours', title, 'ok', `Le ore tornano: ${hrs(current)}${previousHours !== null ? ', come nel cedolino precedente' : ''}.`, notes)
  }
  const diff = round2(current - expected)
  return check(
    'hours',
    title,
    'error',
    `Ore del mese ${hrs(current)} invece di ${hrs(expected)} (${diff > 0 ? '+' : ''}${hrs(diff)}): controlla assenze, ferie o permessi non registrati.`,
    notes,
  )
}

function checkPayRate(record: PayrollRecord, previous: PreviousPayroll | null): AuditCheck {
  const d = record.details
  const title = 'Paga oraria e retribuzione base'
  if (!previous) return check('pay-rate', title, 'info', 'Nessun cedolino precedente con cui confrontare la paga.')
  const p = previous.details
  const changes: string[] = []
  for (const [column, label] of [['Paga_Oraria', 'Paga oraria'], ['Paga_Base', 'Paga base'], ['Contingenza', 'Contingenza'], ['Totale_Retribuzione_Base', 'Retribuzione base']] as const) {
    if (!has(d, column) || !has(p, column)) continue
    if (!near(d[column], p[column], 0.00001)) changes.push(`${label}: ${rateEur(p[column])} → ${rateEur(d[column])}`)
  }
  if (!changes.length) return check('pay-rate', title, 'ok', 'Paga oraria e retribuzione invariate rispetto al mese precedente.')
  return check('pay-rate', title, 'warning', 'Paga cambiata rispetto al mese precedente: verifica se è dovuto a uno scatto di anzianità o a un rinnovo del CCNL.', changes)
}

function checkAmounts(record: PayrollRecord): AuditCheck {
  const d = record.details
  const title = 'Importi delle voci a ore'
  const rate = value(d, 'Paga_Oraria')
  if (!rate) return check('amounts', title, 'info', 'Paga oraria non letta: importi non verificabili.')
  const rows: [string, string, string][] = [
    ['Retribuzione', 'Ore_Lavorate', 'Compenso'],
    ['Ferie godute', 'Ore_Ferie_Godute', 'Compenso_Ferie_Godute'],
    ['Permessi goduti', 'Ore_Permessi_Goduti', 'Compenso_Permessi_Goduti'],
    ['Assenza assunti/dimessi', 'Ore_Sottratte', 'Compenso_Sottratto'],
  ]
  const wrong: string[] = []
  const notes: string[] = []
  for (const [label, hoursColumn, amountColumn] of rows) {
    if (!has(d, hoursColumn) || !has(d, amountColumn)) continue
    const expected = round2(d[hoursColumn] * rate)
    const line = `${label}: ${hrs(d[hoursColumn])} × ${rateEur(rate)} = ${eur(expected)} (in busta ${eur(d[amountColumn])})`
    if (near(expected, d[amountColumn], 0.02)) notes.push(line)
    else wrong.push(line)
  }
  if (wrong.length) return check('amounts', title, 'error', 'Alcune voci non corrispondono a ore × paga oraria.', [...wrong, ...notes])
  return check('amounts', title, 'ok', 'Ogni voce a ore corrisponde a ore × paga oraria.', notes)
}

function checkSundayHolidays(record: PayrollRecord, previous: PreviousPayroll | null, patron: PatronDay | null): AuditCheck {
  const d = record.details
  const title = 'Festività cadute di domenica'
  const year = record.year!
  const month = record.month!
  const sundays = holidaysInMonth(year, month, patron).filter((h) => h.weekday === 0)
  const paidDays = value(d, 'Giorni_Festivita_Non_Godute')
  const paidAmount = value(d, 'Compenso_Festivita_Non_Godute')
  const base = value(d, 'Totale_Retribuzione_Base')
  const daily = base ? round2(base / CCNL_RULES.dailyDivisor) : null

  // Festività di domenica del mese prima non pagate allora: possono arrivare in questo cedolino.
  let carried: Holiday[] = []
  if (previous && isPreviousMonth(record, previous) && !value(previous.details, 'Giorni_Festivita_Non_Godute')) {
    carried = holidaysInMonth(previous.year, previous.month, patron).filter((h) => h.weekday === 0)
  }

  const notes = sundays.map((h) => `Festiva di domenica: ${holidayLabel(h)}`)
  if (daily !== null) notes.push(`Quota giornaliera spettante: ${eur(base)} / ${CCNL_RULES.dailyDivisor} = ${eur(daily)}`)
  if (paidDays) notes.push(`In busta: ${paidDays} gg × ${rateEur(value(d, 'Paga_Giornaliera_Festivita_Non_Godute'))} = ${eur(paidAmount)}`)

  if (!sundays.length && !paidDays) {
    return check('sunday-holidays', title, 'ok', `Nessuna festività cade di domenica a ${MONTHS[month - 1]} ${year}.`, carried.length ? [`Attenzione: ${carried.map(holidayLabel).join(', ')} del mese scorso non risulta pagata.`] : [])
  }
  if (sundays.length && !paidDays) {
    return check(
      'sunday-holidays',
      title,
      'error',
      `${sundays.map(holidayLabel).join(', ')} cade di domenica: spetta 1/${CCNL_RULES.dailyDivisor} della retribuzione${daily !== null ? ` (${eur(daily)})` : ''} in più, ma la voce "Festività non godute" non c'è. Se l'azienda la paga il mese dopo, controlla il prossimo cedolino.`,
      notes,
    )
  }
  const expectedDays = sundays.length + carried.length
  if (carried.length) notes.push(`Recupero dal mese precedente: ${carried.map(holidayLabel).join(', ')}`)
  const amountOk = daily === null || near(paidAmount, paidDays * daily, 0.02 * paidDays)
  if (paidDays === expectedDays && amountOk) {
    return check('sunday-holidays', title, 'ok', `Pagat${paidDays === 1 ? 'a' : 'e'} ${paidDays} festività di domenica a ${eur(paidAmount)}, importo corretto.`, notes)
  }
  if (!amountOk) {
    return check('sunday-holidays', title, 'error', `Importo della festività non goduta ${eur(paidAmount)} invece di ${eur(round2(paidDays * daily!))}.`, notes)
  }
  return check('sunday-holidays', title, 'warning', `In busta ${paidDays} gg di festività non godute, attesi ${expectedDays}.`, notes)
}

function checkWeekdayHolidays(record: PayrollRecord, patron: PatronDay | null): AuditCheck {
  const d = record.details
  const title = 'Festività infrasettimanali'
  const holidays = holidaysInMonth(record.year!, record.month!, patron)
  const weekdays = holidays.filter((h) => h.weekday >= 1 && h.weekday <= 5)
  const saturdays = holidays.filter((h) => h.weekday === 6)
  const expected = weekdays.length * CCNL_RULES.dailyHours
  const found = value(d, 'Ore_Festivita_Godute')
  const notes = weekdays.map((h) => `Festiva: ${holidayLabel(h)}`)
  if (saturdays.length) notes.push(`Di sabato (nessun pagamento aggiuntivo con orario lun–ven): ${saturdays.map(holidayLabel).join(', ')}`)
  if (near(found, expected)) {
    return check('weekday-holidays', title, 'ok', expected ? `${hrs(found)} di festività godute, come previsto.` : 'Nessuna festività infrasettimanale nel mese.', notes)
  }
  const extra = found > expected && !patron ? ' Se è il santo patrono del luogo di lavoro, è corretto: impostalo nelle impostazioni delle buste paga.' : ''
  const source = patron ? 'dal calendario nazionale e dal santo patrono' : 'dal calendario nazionale'
  return check('weekday-holidays', title, 'warning', `Festività godute in busta: ${hrs(found)}, attese ${hrs(expected)} ${source}.${extra}`, notes)
}

function checkSundayWork(record: PayrollRecord, declared: number | null): AuditCheck {
  const d = record.details
  const title = 'Lavoro domenicale'
  const rate = value(d, 'Paga_Oraria')
  const premiumPct = `${Math.round(CCNL_RULES.sundayPremium * 100)}%`
  const premiumHours = value(d, 'Ore_Maggiorazione_Domenicale')
  const workHours = value(d, 'Ore_Lavoro_Domenicale')
  const hours = premiumHours || workHours
  const notes: string[] = []

  if (!hours && !has(d, 'Importo_Maggiorazione_Domenicale') && !has(d, 'Compenso_Lavoro_Domenicale')) {
    if (declared && declared > 0) {
      const due = round2(declared * rate * (1 + CCNL_RULES.sundayPremium))
      return check('sunday-work', title, 'error', `Hai indicato ${hrs(declared)} lavorate di domenica, ma nel cedolino non c'è nessuna voce domenicale. Spetterebbero circa ${eur(due)} (paga oraria + ${premiumPct}).`)
    }
    if (declared === 0) return check('sunday-work', title, 'ok', 'Nessuna domenica lavorata e nessuna voce domenicale in busta.')
    return check('sunday-work', title, 'info', 'Nessuna voce di lavoro domenicale nel cedolino. Se hai lavorato di domenica, indica le ore per verificarle.')
  }

  const issues: string[] = []
  if (declared !== null && declared !== undefined && !near(declared, hours, 0.01)) {
    issues.push(`Ore domenicali in busta ${hrs(hours)}, dichiarate ${hrs(declared)}.`)
  }
  if (rate && hours) {
    const premium = round2(hours * rate * CCNL_RULES.sundayPremium)
    if (has(d, 'Importo_Maggiorazione_Domenicale')) {
      const paid = d.Importo_Maggiorazione_Domenicale
      notes.push(`Maggiorazione attesa: ${hrs(hours)} × ${rateEur(rate)} × ${premiumPct} = ${eur(premium)} (in busta ${eur(paid)})`)
      if (paid + 0.02 < premium) issues.push(`Maggiorazione domenicale ${eur(paid)} inferiore al ${premiumPct} previsto (${eur(premium)}).`)
    } else if (has(d, 'Compenso_Lavoro_Domenicale')) {
      const paid = d.Compenso_Lavoro_Domenicale
      const full = round2(hours * rate * (1 + CCNL_RULES.sundayPremium))
      notes.push(`Atteso con maggiorazione: ${hrs(hours)} × ${rateEur(rate)} × ${1 + CCNL_RULES.sundayPremium} = ${eur(full)} (in busta ${eur(paid)})`)
      if (near(paid, premium, 0.02)) notes.push('La voce corrisponde alla sola maggiorazione.')
      else if (paid + 0.02 < full) issues.push(`Compenso domenicale ${eur(paid)}: manca la maggiorazione del ${premiumPct} (atteso ${eur(full)}).`)
    }
  }
  if (issues.length) return check('sunday-work', title, 'error', issues[0], [...issues.slice(1), ...notes])
  return check('sunday-work', title, 'ok', `${hrs(hours)} domenicali pagate con la maggiorazione del ${premiumPct}.`, notes)
}

function checkLeave(record: PayrollRecord, previous: PreviousPayroll | null): AuditCheck {
  const d = record.details
  const title = 'Ferie e permessi'
  if (!previous || !isPreviousMonth(record, previous) || previous.year !== record.year) {
    return check('leave', title, 'info', previous && previous.year !== record.year ? 'Nuovo anno: i ratei ripartono, confronto non applicabile.' : 'Serve il cedolino del mese precedente per verificare i ratei.')
  }
  const p = previous.details
  const issues: string[] = []
  const notes: string[] = []
  const kinds = [
    { label: 'Ferie', accrued: 'Ferie_Maturate', used: 'Ferie_Godute', balance: 'Ferie_Restanti', month: 'Ore_Ferie_Godute' },
    { label: 'Permessi', accrued: 'Permessi_Maturati', used: 'Permessi_Goduti', balance: 'Permessi_Restanti', month: 'Ore_Permessi_Goduti' },
  ]
  for (const k of kinds) {
    if (!has(d, k.accrued) || !has(p, k.accrued)) continue
    const accrued = round2(d[k.accrued] - p[k.accrued])
    const used = round2(value(d, k.used) - value(p, k.used))
    const usedInMonth = value(d, k.month)
    notes.push(`${k.label}: maturate ${hrs(accrued)}, godute ${hrs(used)}, saldo ${hrs(value(d, k.balance))}`)
    if (accrued <= 0) issues.push(`${k.label}: nessuna maturazione rispetto al mese precedente.`)
    if (!near(used, usedInMonth, 0.01)) issues.push(`${k.label}: godute ${hrs(used)} nei ratei ma ${hrs(usedInMonth)} nelle voci del mese.`)
    const balance = round2(value(p, k.balance) + accrued - used)
    if (has(d, k.balance) && !near(balance, d[k.balance], 0.01)) {
      issues.push(`${k.label}: saldo ${hrs(d[k.balance])}, atteso ${hrs(balance)} (precedente + maturate − godute).`)
    }
  }
  if (!notes.length) return check('leave', title, 'info', 'Ratei di ferie e permessi non letti.')
  if (issues.length) return check('leave', title, 'warning', issues[0], [...issues.slice(1), ...notes])
  return check('leave', title, 'ok', 'Maturazione, godimento e saldo di ferie e permessi coerenti con il mese precedente.', notes)
}

function checkTotals(record: PayrollRecord): AuditCheck {
  const d = record.details
  const title = 'Totali'
  if (!has(d, 'Totale_Competenze') || !has(d, 'Totale_Trattenute') || !has(d, 'Netto_Busta')) {
    return check('totals', title, 'warning', 'Totale competenze, trattenute o netto non letti.')
  }
  // L'arrotondamento in busta (se presente) si somma: competenze − trattenute + arrotondamento = netto.
  const rounding = value(d, 'Arrotondamento')
  const expected = round2(d.Totale_Competenze - d.Totale_Trattenute + rounding)
  const line = `${eur(d.Totale_Competenze)} − ${eur(d.Totale_Trattenute)}${rounding ? ` ${rounding < 0 ? '−' : '+'} ${eur(Math.abs(rounding))} (arrotondamento)` : ''} = ${eur(expected)}`
  // Il netto può differire di qualche centesimo per l'arrotondamento in busta.
  if (Math.abs(expected - d.Netto_Busta) <= 1) return check('totals', title, 'ok', `Competenze − trattenute = netto (${eur(d.Netto_Busta)}).`, [line])
  return check('totals', title, 'error', `Netto in busta ${eur(d.Netto_Busta)}, ma competenze − trattenute fa ${eur(expected)}.`, [line])
}

/** Esegue tutti i controlli applicabili al cedolino. */
export function auditPayroll(record: PayrollRecord, options: AuditOptions = {}): AuditCheck[] {
  const previous = options.previous ?? null
  const declared = options.sundayHoursWorked ?? null
  const patron = options.patron ?? null
  if (!record.year || !record.month) {
    return [check('period', 'Periodo', 'error', 'Indica mese e anno del cedolino per poterlo verificare.')]
  }
  const checks: AuditCheck[] = []
  if (record.type === 'Normale') {
    checks.push(checkHours(record, previous), checkPayRate(record, previous), checkAmounts(record))
    checks.push(checkSundayHolidays(record, previous, patron), checkWeekdayHolidays(record, patron), checkSundayWork(record, declared), checkLeave(record, previous))
  } else {
    checks.push(check('extra', 'Mensilità aggiuntiva', 'info', `${record.type}: i controlli su ore, festività e ratei valgono solo per il cedolino ordinario.`))
  }
  checks.push(checkTotals(record))
  return checks
}

/** Testo per la colonna "Note" del foglio: solo le anomalie (errori e avvisi). */
export function auditNotes(checks: readonly AuditCheck[]): string {
  return checks
    .filter((c) => c.status === 'error' || c.status === 'warning')
    .map((c) => `${c.status === 'error' ? '❌' : '⚠️'} ${c.title}: ${c.message}`)
    .join('\n')
}
