/**
 * Correlazione tra i titoli del portafoglio.
 *
 * Si confrontano i rendimenti (logaritmici) dei prezzi di chiusura, già convertiti
 * nella valuta base: è la correlazione vista da chi investe in euro, cambio incluso.
 *
 * - Giornaliera: per ogni coppia si usano solo i giorni in cui entrambi i titoli
 *   hanno una chiusura; il rendimento va dal giorno comune precedente. Così le
 *   festività di una sola borsa (o i weekend delle crypto) non creano rendimenti nulli.
 * - Settimanale: chiusura dell'ultimo giorno disponibile di ogni settimana (venerdì).
 *   Attenua lo sfasamento di orario tra borse diverse (es. Milano e New York), che con
 *   i dati giornalieri fa sembrare i titoli meno correlati di quanto siano.
 */
import { valueAt } from './investments.js'
import type { IsoDate } from './types.js'

export type CorrelationFrequency = 'daily' | 'weekly'

export interface CorrelationInput {
  key: string
  /** Chiusure [data, prezzo] in ordine crescente. */
  history: readonly [string, number][]
  /** Peso nel portafoglio (es. valore attuale), per la media ponderata. */
  weight?: number
}

export interface CorrelationCell {
  /** Coefficiente di Pearson (−1…+1); null se i dati in comune sono troppo pochi. */
  r: number | null
  /** Numero di rendimenti in comune usati per il calcolo. */
  n: number
}

export interface CorrelationPair {
  a: string
  b: string
  r: number
  n: number
}

export interface CorrelationResult {
  keys: string[]
  /** Matrice simmetrica: cells[i][j] tra keys[i] e keys[j] (diagonale = 1). */
  cells: CorrelationCell[][]
  /** Coppie con un valore, dalla più correlata alla meno. */
  pairs: CorrelationPair[]
  /** Media delle correlazioni tra coppie, ponderata per peso_i × peso_j (null senza coppie). */
  weightedAverage: number | null
  from: IsoDate
  to: IsoDate
}

/** Sotto questo numero di rendimenti in comune il coefficiente non viene calcolato. */
export const MIN_OBSERVATIONS = 5
/** Sotto questo numero il valore è indicativo (pochi dati). */
export const RELIABLE_OBSERVATIONS = 20

const DAY_MS = 86400000
const dayNum = (d: IsoDate) => Date.parse(`${d}T00:00:00Z`) / DAY_MS
const isoOf = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10)

/** Coefficiente di Pearson; null se una delle due serie è costante. */
export function pearson(x: readonly number[], y: readonly number[]): number | null {
  const n = Math.min(x.length, y.length)
  if (n < 2) return null
  let mx = 0
  let my = 0
  for (let i = 0; i < n; i++) {
    mx += x[i]
    my += y[i]
  }
  mx /= n
  my /= n
  let sxy = 0
  let sxx = 0
  let syy = 0
  for (let i = 0; i < n; i++) {
    const dx = x[i] - mx
    const dy = y[i] - my
    sxy += dx * dy
    sxx += dx * dx
    syy += dy * dy
  }
  if (sxx <= 0 || syy <= 0) return null
  return Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy)))
}

const logReturn = (prev: number, next: number) => (prev > 0 && next > 0 ? Math.log(next / prev) : null)

/** Rendimenti giornalieri della coppia sui giorni di borsa comuni nel periodo. */
function dailyReturns(a: readonly [string, number][], b: readonly [string, number][], from: IsoDate, to: IsoDate): [number[], number[]] {
  const pricesB = new Map(b.filter(([d]) => d >= from && d <= to))
  const common = a.filter(([d]) => d >= from && d <= to && pricesB.has(d))
  const ra: number[] = []
  const rb: number[] = []
  for (let i = 1; i < common.length; i++) {
    const x = logReturn(common[i - 1][1], common[i][1])
    const y = logReturn(pricesB.get(common[i - 1][0])!, pricesB.get(common[i][0])!)
    if (x === null || y === null) continue
    ra.push(x)
    rb.push(y)
  }
  return [ra, rb]
}

/** Fine di ogni settimana (venerdì) dal periodo, più l'ultimo giorno. */
export function weekEnds(from: IsoDate, to: IsoDate): IsoDate[] {
  const start = dayNum(from)
  const end = dayNum(to)
  // 1970-01-01 era giovedì: (n + 3) % 7 = 0 il lunedì, 4 il venerdì.
  let friday = start + ((4 - ((start + 3) % 7) + 7) % 7)
  const dates: IsoDate[] = []
  for (; friday <= end; friday += 7) dates.push(isoOf(friday))
  if (!dates.length || dates[dates.length - 1] !== to) dates.push(to)
  return dates
}

/** Rendimenti settimanali della coppia, dalla settimana in cui entrambi hanno già un prezzo. */
function weeklyReturns(a: readonly [string, number][], b: readonly [string, number][], from: IsoDate, to: IsoDate): [number[], number[]] {
  if (!a.length || !b.length) return [[], []]
  const start = [from, a[0][0], b[0][0]].sort()[2]
  const last = [to, a[a.length - 1][0], b[b.length - 1][0]].sort()[0]
  if (start >= last) return [[], []]
  const grid = weekEnds(start, last)
  const pa = grid.map((d) => valueAt(a as [string, number][], d))
  const pb = grid.map((d) => valueAt(b as [string, number][], d))
  const ra: number[] = []
  const rb: number[] = []
  for (let i = 1; i < grid.length; i++) {
    const x = pa[i - 1] !== null && pa[i] !== null ? logReturn(pa[i - 1]!, pa[i]!) : null
    const y = pb[i - 1] !== null && pb[i] !== null ? logReturn(pb[i - 1]!, pb[i]!) : null
    if (x === null || y === null) continue
    ra.push(x)
    rb.push(y)
  }
  return [ra, rb]
}

/** Correlazione di una coppia di titoli nel periodo. */
export function correlationOf(
  a: readonly [string, number][],
  b: readonly [string, number][],
  options: { from: IsoDate; to: IsoDate; frequency: CorrelationFrequency },
): CorrelationCell {
  const [ra, rb] = options.frequency === 'weekly' ? weeklyReturns(a, b, options.from, options.to) : dailyReturns(a, b, options.from, options.to)
  const n = ra.length
  return { r: n >= MIN_OBSERVATIONS ? pearson(ra, rb) : null, n }
}

/** Matrice di correlazione tra tutti i titoli, con le coppie ordinate e la media ponderata. */
export function computeCorrelationMatrix(
  inputs: readonly CorrelationInput[],
  options: { from: IsoDate; to: IsoDate; frequency: CorrelationFrequency },
): CorrelationResult {
  const keys = inputs.map((i) => i.key)
  const cells: CorrelationCell[][] = inputs.map(() => inputs.map(() => ({ r: null, n: 0 })))
  const pairs: CorrelationPair[] = []
  let weighted = 0
  let weights = 0
  for (let i = 0; i < inputs.length; i++) {
    cells[i][i] = { r: 1, n: 0 }
    for (let j = i + 1; j < inputs.length; j++) {
      const cell = correlationOf(inputs[i].history, inputs[j].history, options)
      cells[i][j] = cell
      cells[j][i] = cell
      if (cell.r === null) continue
      pairs.push({ a: keys[i], b: keys[j], r: cell.r, n: cell.n })
      const w = (inputs[i].weight ?? 1) * (inputs[j].weight ?? 1)
      weighted += cell.r * w
      weights += w
    }
  }
  pairs.sort((x, y) => y.r - x.r)
  return { keys, cells, pairs, weightedAverage: weights > 0 ? weighted / weights : null, from: options.from, to: options.to }
}

/** Lettura in parole del coefficiente (soglie convenzionali). */
export function correlationStrength(r: number): string {
  const a = Math.abs(r)
  const level = a >= 0.8 ? 'molto forte' : a >= 0.6 ? 'forte' : a >= 0.4 ? 'moderata' : a >= 0.2 ? 'debole' : 'quasi nulla'
  if (a < 0.2) return level
  return `${level} ${r > 0 ? 'positiva' : 'negativa'}`
}
