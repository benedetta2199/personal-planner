import type { Cents } from '@/modules/finance/domain'

const LOCALE = 'it-IT'
/**
 * Punto delle migliaia sempre presente (1.203,56). In italiano `Intl` di default
 * non raggruppa i numeri di 4 cifre («1203,56»): per questo si forza «always».
 */
// Il cast serve solo ai tipi: le lib TS del progetto non conoscono ancora i valori stringa
// di `useGrouping` (ES2023); i motori più vecchi trattano comunque la stringa come `true`.
const GROUPING = { useGrouping: 'always' as unknown as boolean }

/** `Intl.NumberFormat` italiano con il punto delle migliaia sempre attivo. */
export function numberFormat(options: Intl.NumberFormatOptions = {}): Intl.NumberFormat {
  return new Intl.NumberFormat(LOCALE, { ...GROUPING, ...options })
}
const moneyFormatters = new Map<string, Intl.NumberFormat>()
const compactFormatters = new Map<string, Intl.NumberFormat>()

function moneyFormatter(currency: string): Intl.NumberFormat {
  let f = moneyFormatters.get(currency)
  if (!f) {
    try {
      f = numberFormat({ style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 })
    } catch {
      f = numberFormat({ minimumFractionDigits: 2, maximumFractionDigits: 2 })
    }
    moneyFormatters.set(currency, f)
  }
  return f
}

export function formatMoney(cents: Cents | null | undefined, currency: string, opts: { sign?: boolean } = {}): string {
  if (cents === null || cents === undefined) return '—'
  const s = moneyFormatter(currency).format(cents / 100)
  return opts.sign && cents > 0 ? `+${s}` : s
}

/** Formato compatto per assi dei grafici: 1,2k € */
export function formatMoneyCompact(units: number, currency: string): string {
  let f = compactFormatters.get(currency)
  if (!f) {
    try {
      f = numberFormat({ style: 'currency', currency, notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: 1 })
    } catch {
      f = numberFormat({ notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: 1 })
    }
    compactFormatters.set(currency, f)
  }
  return f.format(units)
}

export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  return numberFormat({ style: 'percent', maximumFractionDigits: digits }).format(value)
}

const integerFormatter = numberFormat({ maximumFractionDigits: 0 })
const amountFormatter = numberFormat({ minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Numero intero o conteggio: 1.203. Non usarlo per anni o numeri di riga. */
export function formatInteger(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  return integerFormatter.format(value)
}

/** Numero decimale senza valuta, con al massimo `maxDigits` decimali: 1.203,5 */
export function formatDecimal(value: number | null | undefined, maxDigits = 2, minDigits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  return numberFormat({ minimumFractionDigits: minDigits, maximumFractionDigits: maxDigits }).format(value)
}

/** Importo in centesimi come testo senza valuta, con due decimali: 1.203,56 (anche per precompilare i campi). */
export function formatAmount(cents: number): string {
  return amountFormatter.format(cents / 100)
}

export function formatDate(iso: string): string {
  if (!iso) return '—'
  const [y, m, d] = iso.split('-').map(Number)
  return new Intl.DateTimeFormat(LOCALE, { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)))
}

export function formatMonth(month: string, style: 'short' | 'long' = 'short'): string {
  const [y, m] = month.split('-').map(Number)
  return new Intl.DateTimeFormat(LOCALE, { month: style, year: '2-digit', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, 1)))
}

export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat(LOCALE, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))
}

export function todayIso(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
