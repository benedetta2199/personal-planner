/**
 * Portafoglio a confronto con il mercato (un indice di riferimento).
 *
 * Due misure diverse:
 * 1. `compareWithBenchmark` – il portafoglio ATTUALE (pesi di oggi) nel periodo scelto:
 *    ogni giorno il rendimento è la media dei rendimenti dei titoli pesata con i pesi
 *    attuali (ribilanciamento giornaliero). Risponde a «la composizione che ho oggi
 *    come si è comportata rispetto al mercato?». I titoli quotati da meno tempo
 *    entrano quando hanno un prezzo, e i pesi si riproporzionano sugli altri.
 * 2. `replayInBenchmark` – gli STESSI VERSAMENTI (date e importi reali di acquisti e
 *    vendite) investiti nell'indice. Risponde a «se avessi comprato sempre l'indice
 *    avrei guadagnato di più o di meno?».
 */
import { pearson, weekEnds } from './correlation.js'
import { valueAt, type PositionGroup } from './investments.js'
import type { Cents, IsoDate } from './types.js'

/** Indici di riferimento proposti: ETF ad accumulazione quotati in euro (dividendi inclusi). */
export const BENCHMARKS: { symbol: string; label: string; description: string }[] = [
  { symbol: 'SWDA.MI', label: 'MSCI World', description: 'Azioni dei paesi sviluppati (iShares Core MSCI World)' },
  { symbol: 'VWCE.DE', label: 'FTSE All-World', description: 'Azioni di tutto il mondo, emergenti inclusi (Vanguard FTSE All-World)' },
  { symbol: 'SXR8.DE', label: 'S&P 500', description: 'Azioni USA (iShares Core S&P 500)' },
  { symbol: 'EIMI.MI', label: 'Mercati emergenti', description: 'Azioni dei paesi emergenti (iShares Core MSCI EM IMI)' },
]
export const DEFAULT_BENCHMARK = BENCHMARKS[0].symbol

export interface BenchmarkHolding {
  key: string
  label?: string
  /** Chiusure [data, prezzo in valuta base], in ordine crescente. */
  history: readonly [string, number][]
  /** Peso attuale (es. valore in centesimi). */
  weight: number
}

export interface IndexPoint {
  date: IsoDate
  /** Valore indicizzato (100 all'inizio del periodo). */
  portfolio: number
  market: number
}

export interface PerformanceStats {
  /** Rendimento nel periodo (0,12 = +12%). */
  totalReturn: number
  /** Rendimento annuo composto; null per periodi sotto l'anno (non si annualizza). */
  annualized: number | null
  /** Volatilità annua dai rendimenti settimanali; null con meno di 8 settimane. */
  volatility: number | null
  /** Massimo ribasso dal picco (negativo, es. −0,08). */
  maxDrawdown: number
}

export interface BenchmarkComparison {
  points: IndexPoint[]
  portfolio: PerformanceStats
  market: PerformanceStats
  /** Sensibilità del portafoglio ai movimenti del mercato (1 = si muove come il mercato). */
  beta: number | null
  /** Correlazione dei rendimenti settimanali con il mercato. */
  correlation: number | null
  /** Titoli entrati dopo l'inizio del periodo (quotati da meno tempo), con la data di ingresso. */
  lateStarts: { key: string; label?: string; from: IsoDate }[]
  from: IsoDate
  to: IsoDate
}

const DAY_MS = 86400000
const dayNum = (d: IsoDate) => Date.parse(`${d}T00:00:00Z`) / DAY_MS
const MIN_WEEKS = 8

function stdev(values: readonly number[]): number | null {
  if (values.length < 2) return null
  const mean = values.reduce((a, v) => a + v, 0) / values.length
  return Math.sqrt(values.reduce((a, v) => a + (v - mean) ** 2, 0) / (values.length - 1))
}

/** Rendimenti logaritmici settimanali di una serie indicizzata [data, valore]. */
function weeklyLogReturns(series: readonly [string, number][], from: IsoDate, to: IsoDate): number[] {
  const values = weekEnds(from, to).map((d) => valueAt(series as [string, number][], d))
  const out: number[] = []
  for (let i = 1; i < values.length; i++) {
    const a = values[i - 1]
    const b = values[i]
    if (a && b && a > 0 && b > 0) out.push(Math.log(b / a))
  }
  return out
}

function maxDrawdown(values: readonly number[]): number {
  let peak = -Infinity
  let worst = 0
  for (const v of values) {
    peak = Math.max(peak, v)
    if (peak > 0) worst = Math.min(worst, v / peak - 1)
  }
  return worst
}

function stats(series: readonly [string, number][], from: IsoDate, to: IsoDate): PerformanceStats {
  const first = series[0][1]
  const last = series[series.length - 1][1]
  const totalReturn = last / first - 1
  const years = (dayNum(to) - dayNum(from)) / 365.25
  const weekly = weeklyLogReturns(series, series[0][0], to)
  const sd = weekly.length >= MIN_WEEKS ? stdev(weekly) : null
  return {
    totalReturn,
    annualized: years >= 0.999 ? (1 + totalReturn) ** (1 / years) - 1 : null,
    volatility: sd === null ? null : sd * Math.sqrt(52),
    maxDrawdown: maxDrawdown(series.map(([, v]) => v)),
  }
}

/**
 * Portafoglio attuale (pesi di oggi) contro il mercato nel periodo.
 * La griglia dei giorni è quella del mercato; null se mancano i dati.
 */
export function compareWithBenchmark(
  holdings: readonly BenchmarkHolding[],
  market: readonly [string, number][],
  options: { from: IsoDate; to: IsoDate },
): BenchmarkComparison | null {
  const usable = holdings.filter((h) => h.history.length >= 2 && h.weight > 0)
  const grid = market.filter(([d]) => d >= options.from && d <= options.to)
  if (!usable.length || grid.length < 2) return null
  const from = grid[0][0]
  const to = grid[grid.length - 1][0]

  const lateStarts = usable
    .filter((h) => h.history[0][0] > from)
    .map((h) => ({ key: h.key, label: h.label, from: h.history[0][0] }))

  const portfolio: [string, number][] = [[from, 100]]
  let level = 100
  for (let i = 1; i < grid.length; i++) {
    const prev = grid[i - 1][0]
    const day = grid[i][0]
    let sum = 0
    let weights = 0
    for (const h of usable) {
      // Il titolo entra quando ha già un prezzo al giorno precedente.
      if (h.history[0][0] > prev) continue
      const p0 = valueAt(h.history as [string, number][], prev)
      const p1 = valueAt(h.history as [string, number][], day)
      if (!p0 || !p1 || p0 <= 0) continue
      sum += h.weight * (p1 / p0 - 1)
      weights += h.weight
    }
    level *= 1 + (weights > 0 ? sum / weights : 0)
    portfolio.push([day, level])
  }
  const marketIndex: [string, number][] = grid.map(([d, p]) => [d, (p / grid[0][1]) * 100])

  const rp = weeklyLogReturns(portfolio, from, to)
  const rm = weeklyLogReturns(marketIndex, from, to)
  const n = Math.min(rp.length, rm.length)
  let beta: number | null = null
  let correlation: number | null = null
  if (n >= MIN_WEEKS) {
    const x = rp.slice(0, n)
    const y = rm.slice(0, n)
    const my = y.reduce((a, v) => a + v, 0) / n
    const mx = x.reduce((a, v) => a + v, 0) / n
    let cov = 0
    let varM = 0
    for (let i = 0; i < n; i++) {
      cov += (x[i] - mx) * (y[i] - my)
      varM += (y[i] - my) ** 2
    }
    beta = varM > 0 ? cov / varM : null
    correlation = pearson(x, y)
  }

  return {
    points: portfolio.map(([date, value], i) => ({ date, portfolio: value, market: marketIndex[i][1] })),
    portfolio: stats(portfolio, from, to),
    market: stats(marketIndex, from, to),
    beta,
    correlation,
    lateStarts,
    from,
    to,
  }
}

export interface ReplayComparison {
  /** Totale versato con gli acquisti (centesimi). */
  invested: Cents
  /** Totale incassato con le vendite. */
  withdrawn: Cents
  /** Valore oggi degli stessi versamenti investiti nell'indice. */
  marketValue: Cents
  /** Guadagno con l'indice: valore + incassato − versato. */
  marketGain: Cents
  /** Guadagno reale del portafoglio: valore attuale + incassato − versato. */
  actualGain: Cents
  /** Guadagni in % sul versato. */
  marketGainPct: number | null
  actualGainPct: number | null
  firstDate: IsoDate
}

/**
 * Rigioca acquisti e vendite reali nell'indice: ogni acquisto compra quote dell'indice
 * al prezzo di quel giorno, ogni vendita ne vende per lo stesso importo.
 * null se lo storico dell'indice non copre il primo acquisto.
 */
export function replayInBenchmark(groups: readonly PositionGroup[], market: readonly [string, number][], currentValue: Cents, today: IsoDate): ReplayComparison | null {
  const events = groups.flatMap((g) => g.events).filter((e) => e.date <= today).sort((a, b) => a.date.localeCompare(b.date) || (a.kind === 'buy' ? -1 : 1))
  if (!events.length || market.length < 2) return null
  // Tolleranza di una settimana: il primo acquisto può cadere in un giorno senza quotazione.
  if (dayNum(market[0][0]) - dayNum(events[0].date) > 7) return null
  let units = 0
  let invested = 0
  let withdrawn = 0
  for (const e of events) {
    const price = valueAt(market as [string, number][], e.date)
    if (!price || price <= 0) continue
    if (e.kind === 'buy') {
      units += e.amount / price
      invested += e.amount
    } else {
      units = Math.max(0, units - e.amount / price)
      withdrawn += e.amount
    }
  }
  const last = valueAt(market as [string, number][], today) ?? market[market.length - 1][1]
  const marketValue = Math.round(units * last)
  const marketGain = marketValue + withdrawn - invested
  const actualGain = currentValue + withdrawn - invested
  return {
    invested,
    withdrawn,
    marketValue,
    marketGain,
    actualGain,
    marketGainPct: invested > 0 ? marketGain / invested : null,
    actualGainPct: invested > 0 ? actualGain / invested : null,
    firstDate: events[0].date,
  }
}
