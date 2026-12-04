import { describe, expect, it } from 'vitest'
import { compareWithBenchmark, replayInBenchmark } from '../benchmark.js'
import type { PositionGroup } from '../investments.js'

/** Giorni feriali dal `start`, con prezzo dato dall'indice del giorno. */
function weekdays(start: string, count: number, price: (i: number) => number): [string, number][] {
  const out: [string, number][] = []
  const d = new Date(`${start}T00:00:00Z`)
  while (out.length < count) {
    const dow = d.getUTCDay()
    if (dow !== 0 && dow !== 6) out.push([d.toISOString().slice(0, 10), price(out.length)])
    d.setUTCDate(d.getUTCDate() + 1)
  }
  return out
}

const wave = (seed: number, amp = 0.01) => (i: number) => 100 * Math.exp(0.0004 * i + amp * Math.sin(i * 0.7 + seed) + amp * Math.sin(i * 0.23 + seed * 2))
const market = weekdays('2025-01-06', 500, wave(1))
const range = { from: '2025-01-01', to: '2026-12-31' }

describe('compareWithBenchmark', () => {
  it('matches the market exactly when the portfolio is the market', () => {
    const c = compareWithBenchmark([{ key: 'M', history: market, weight: 1 }], market, range)!
    expect(c.portfolio.totalReturn).toBeCloseTo(c.market.totalReturn, 10)
    expect(c.beta).toBeCloseTo(1, 8)
    expect(c.correlation).toBeCloseTo(1, 8)
    expect(c.points[0]).toMatchObject({ portfolio: 100, market: 100 })
    expect(c.portfolio.annualized).not.toBeNull()
  })

  it('weights the daily returns with the current weights', () => {
    // Un titolo raddoppia in un giorno, l'altro resta fermo: con pesi 1:3 il portafoglio fa +25%.
    const days = weekdays('2026-03-02', 3, () => 0).map(([d]) => d)
    const a: [string, number][] = [[days[0], 10], [days[1], 20], [days[2], 20]]
    const b: [string, number][] = [[days[0], 50], [days[1], 50], [days[2], 50]]
    const flat: [string, number][] = days.map((d) => [d, 100])
    const c = compareWithBenchmark([{ key: 'A', history: a, weight: 1 }, { key: 'B', history: b, weight: 3 }], flat, { from: days[0], to: days[2] })!
    expect(c.portfolio.totalReturn).toBeCloseTo(0.25, 10)
    expect(c.market.totalReturn).toBe(0)
    expect(c.portfolio.annualized).toBeNull()
  })

  it('lets a recently listed title join from its first quote', () => {
    const late = weekdays('2026-02-02', 120, wave(3))
    const c = compareWithBenchmark([{ key: 'M', history: market, weight: 1 }, { key: 'L', label: 'Nuovo', history: late, weight: 1 }], market, range)!
    expect(c.lateStarts).toEqual([{ key: 'L', label: 'Nuovo', from: '2026-02-02' }])
    // Prima dell'ingresso il portafoglio coincide con il mercato.
    const before = c.points.filter((p) => p.date <= '2026-02-02')
    expect(before.every((p) => Math.abs(p.portfolio - p.market) < 1e-9)).toBe(true)
  })

  it('measures the drawdown from the peak and doubles the beta of a leveraged copy', () => {
    const levered = market.map(([d], i) => [d, i === 0 ? 100 : 0] as [string, number])
    for (let i = 1; i < market.length; i++) levered[i][1] = levered[i - 1][1] * (1 + 2 * (market[i][1] / market[i - 1][1] - 1))
    const c = compareWithBenchmark([{ key: 'X2', history: levered, weight: 1 }], market, range)!
    expect(c.beta!).toBeGreaterThan(1.8)
    expect(c.beta!).toBeLessThan(2.2)
    expect(c.portfolio.maxDrawdown).toBeLessThan(c.market.maxDrawdown)
    expect(c.portfolio.volatility!).toBeGreaterThan(c.market.volatility!)
  })

  it('returns null without data in the period', () => {
    expect(compareWithBenchmark([], market, range)).toBeNull()
    expect(compareWithBenchmark([{ key: 'M', history: market, weight: 1 }], market, { from: '2030-01-01', to: '2030-12-31' })).toBeNull()
  })
})

describe('replayInBenchmark', () => {
  const prices: [string, number][] = [['2026-01-05', 100], ['2026-03-02', 120], ['2026-06-01', 150], ['2026-12-01', 160]]
  const group = (events: PositionGroup['events']): PositionGroup => ({ key: 'k', category: 'ETF', name: 'ETF', events })

  it('buys and sells the index with the same amounts on the same dates', () => {
    const groups = [
      group([
        { date: '2026-01-05', kind: 'buy', amount: 100000 },
        { date: '2026-03-02', kind: 'buy', amount: 60000 },
        { date: '2026-06-01', kind: 'sell', amount: 30000 },
      ]),
    ]
    // Quote: 1000 + 500 − 200 = 1300 × 160 € = 208.000 centesimi.
    const r = replayInBenchmark(groups, prices, 150000, '2026-12-04')!
    expect(r).toMatchObject({ invested: 160000, withdrawn: 30000, marketValue: 208000, marketGain: 78000, actualGain: 20000, firstDate: '2026-01-05' })
    expect(r.marketGainPct).toBeCloseTo(78000 / 160000, 10)
  })

  it('needs index prices from the first purchase', () => {
    expect(replayInBenchmark([group([{ date: '2025-06-01', kind: 'buy', amount: 1000 }])], prices, 1000, '2026-12-04')).toBeNull()
  })
})
