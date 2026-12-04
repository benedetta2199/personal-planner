import { describe, expect, it } from 'vitest'
import { computeCorrelationMatrix, correlationOf, correlationStrength, pearson } from '../correlation.js'

/** Giorni feriali (lun–ven) a partire da una data, con prezzi da una funzione. */
function series(start: string, days: number, price: (i: number) => number, skip: (date: string) => boolean = () => false): [string, number][] {
  const out: [string, number][] = []
  const d = new Date(`${start}T00:00:00Z`)
  let i = 0
  while (out.length < days) {
    const dow = d.getUTCDay()
    const iso = d.toISOString().slice(0, 10)
    if (dow !== 0 && dow !== 6 && !skip(iso)) out.push([iso, price(i)])
    if (dow !== 0 && dow !== 6) i++
    d.setUTCDate(d.getUTCDate() + 1)
  }
  return out
}

/** Rendimenti pseudo-casuali ma deterministici. */
const noise = (seed: number) => (i: number) => Math.sin(i * 12.9898 + seed * 78.233) * 0.02
const walk = (seed: number, scale = 1) => {
  const n = noise(seed)
  const cache: number[] = [100]
  return (i: number) => {
    while (cache.length <= i) cache.push(cache[cache.length - 1] * Math.exp(n(cache.length) * scale))
    return cache[i]
  }
}

const OPTS = { from: '2026-01-01', to: '2026-12-31' }

describe('pearson', () => {
  it('is +1 for proportional series, −1 for opposite ones, null for a constant one', () => {
    expect(pearson([1, 2, 3, 4], [2, 4, 6, 8])).toBeCloseTo(1, 10)
    expect(pearson([1, 2, 3, 4], [8, 6, 4, 2])).toBeCloseTo(-1, 10)
    expect(pearson([1, 2, 3], [5, 5, 5])).toBeNull()
  })
})

describe('correlationOf', () => {
  const a = series('2026-01-05', 200, walk(1))

  it('finds a perfect correlation for a series and its scaled copy', () => {
    const b = a.map(([d, p]) => [d, p * 3.7] as [string, number])
    expect(correlationOf(a, b, { ...OPTS, frequency: 'daily' }).r).toBeCloseTo(1, 10)
    expect(correlationOf(a, b, { ...OPTS, frequency: 'weekly' }).r).toBeCloseTo(1, 10)
  })

  it('finds −1 when one series moves exactly opposite to the other', () => {
    const b = a.map(([d, p]) => [d, 10000 / p] as [string, number])
    expect(correlationOf(a, b, { ...OPTS, frequency: 'daily' }).r).toBeCloseTo(-1, 10)
  })

  it('uses only the days both series are quoted (holidays of one exchange)', () => {
    // Stesso titolo, ma la seconda borsa è chiusa il 1° maggio e il 2 giugno.
    const b = a.filter(([d]) => d !== '2026-05-01' && d !== '2026-06-02')
    const cell = correlationOf(a, b, { ...OPTS, frequency: 'daily' })
    expect(cell.r).toBeCloseTo(1, 10)
    expect(cell.n).toBe(b.length - 1)
  })

  it('starts when both series have prices and respects the period', () => {
    const late = series('2026-09-01', 60, walk(2))
    const cell = correlationOf(a, late, { ...OPTS, frequency: 'weekly' })
    // Dal 1° settembre (martedì) fino alla fine di `a` (metà ottobre): solo le settimane comuni.
    expect(cell.n).toBeGreaterThanOrEqual(5)
    expect(cell.n).toBeLessThanOrEqual(8)
    expect(correlationOf(a, late, { from: '2026-01-01', to: '2026-03-31', frequency: 'daily' })).toEqual({ r: null, n: 0 })
  })

  it('returns null with too few common returns', () => {
    const short = a.slice(0, 4)
    expect(correlationOf(short, short, { ...OPTS, frequency: 'daily' })).toMatchObject({ r: null, n: 3 })
  })

  it('stays low for independent series', () => {
    const b = series('2026-01-05', 200, walk(7))
    const r = correlationOf(a, b, { ...OPTS, frequency: 'daily' }).r!
    expect(Math.abs(r)).toBeLessThan(0.3)
  })
})

describe('computeCorrelationMatrix', () => {
  const a = series('2026-01-05', 200, walk(1))
  const twin = a.map(([d, p]) => [d, p * 2] as [string, number])
  const other = series('2026-01-05', 200, walk(7))

  it('builds a symmetric matrix with 1 on the diagonal and sorted pairs', () => {
    const m = computeCorrelationMatrix(
      [
        { key: 'A', history: a, weight: 1 },
        { key: 'B', history: twin, weight: 1 },
        { key: 'C', history: other, weight: 1 },
      ],
      { ...OPTS, frequency: 'daily' },
    )
    expect(m.keys).toEqual(['A', 'B', 'C'])
    expect(m.cells[0][0].r).toBe(1)
    expect(m.cells[0][2]).toBe(m.cells[2][0])
    expect(m.pairs.map((p) => `${p.a}${p.b}`)[0]).toBe('AB')
    expect(m.pairs).toHaveLength(3)
  })

  it('weights the average correlation by position size', () => {
    const inputs = (wC: number) => [
      { key: 'A', history: a, weight: 1 },
      { key: 'B', history: twin, weight: 1 },
      { key: 'C', history: other, weight: wC },
    ]
    const small = computeCorrelationMatrix(inputs(0.01), { ...OPTS, frequency: 'daily' }).weightedAverage!
    const big = computeCorrelationMatrix(inputs(100), { ...OPTS, frequency: 'daily' }).weightedAverage!
    // Con C quasi assente pesa soprattutto la coppia A–B (correlazione 1).
    expect(small).toBeGreaterThan(0.95)
    expect(big).toBeLessThan(small)
  })

  it('has no average with a single title', () => {
    expect(computeCorrelationMatrix([{ key: 'A', history: a }], { ...OPTS, frequency: 'daily' })).toMatchObject({ pairs: [], weightedAverage: null })
  })
})

describe('correlationStrength', () => {
  it('describes the coefficient in words', () => {
    expect(correlationStrength(0.92)).toBe('molto forte positiva')
    expect(correlationStrength(-0.45)).toBe('moderata negativa')
    expect(correlationStrength(0.1)).toBe('quasi nulla')
  })
})
