import { describe, expect, it } from 'vitest'
import { ASSET_CLASSES } from '../ledger.js'
import { classifyAsset, protectiveClasses, SCENARIO_RETURNS, SCENARIOS, simulateScenarios } from '../scenarios.js'

describe('classifyAsset', () => {
  const etf = (...names: string[]) => classifyAsset({ type: 'etf', names })

  it('recognises common ETF names', () => {
    expect(etf('MSCI World', 'iShares Core MSCI World UCITS ETF')).toBe('equity')
    expect(etf('Emergenti', 'iShares Core MSCI EM IMI UCITS ETF')).toBe('equity_em')
    expect(etf('Oro', 'iShares Physical Gold ETC')).toBe('gold')
    expect(etf('Bond', 'iShares Core Euro Government Bond UCITS ETF')).toBe('gov_bond')
    expect(etf('Breve', 'Xtrackers II Eurozone Government Bond 1-3 UCITS ETF')).toBe('short_bond')
    expect(etf('Corporate', 'iShares Core € Corp Bond UCITS ETF')).toBe('corp_bond')
    expect(etf('Linker', 'iShares € Inflation Linked Govt Bond UCITS ETF')).toBe('linker')
    expect(etf('Monetario', 'Xtrackers II EUR Overnight Rate Swap UCITS ETF')).toBe('cash')
    expect(etf('REIT', 'iShares Developed Markets Property Yield UCITS ETF')).toBe('real_estate')
    expect(etf('Commodities', 'iShares Diversified Commodity Swap UCITS ETF')).toBe('commodities')
  })

  it('uses the instrument type and the time to maturity', () => {
    expect(classifyAsset({ type: 'crypto', names: ['Bitcoin'] })).toBe('crypto')
    expect(classifyAsset({ type: 'stock', names: ['Apple'] })).toBe('equity')
    expect(classifyAsset({ type: 'bond', names: ['Austria 2027'], maturity: '2027-04-20' }, '2026-12-04')).toBe('short_bond')
    expect(classifyAsset({ type: 'bond', names: ['BTP 2040'], maturity: '2040-09-01' }, '2026-12-04')).toBe('gov_bond')
    expect(classifyAsset({ type: 'bond', names: ['BTP Italia 2032'], maturity: '2032-06-01' }, '2026-12-04')).toBe('linker')
  })

  it('does not mistake words that only contain the keywords', () => {
    // «Golden» non è oro, «Cashflow» non è liquidità.
    expect(etf('Golden Dragon China')).toBe('equity')
    expect(etf('Cashflow Kings')).toBe('equity')
  })
})

describe('simulateScenarios', () => {
  it('has an assumption for every class in every scenario', () => {
    for (const s of SCENARIOS) for (const c of ASSET_CLASSES) expect(Number.isFinite(SCENARIO_RETURNS[s.id][c])).toBe(true)
  })

  it('weights the class returns by value', () => {
    const sim = simulateScenarios([
      { key: 'a', label: 'MSCI World', assetClass: 'equity', value: 750000 },
      { key: 'b', label: 'Oro', assetClass: 'gold', value: 250000 },
    ])
    const recession = sim.results.find((r) => r.scenario.id === 'recession')!
    const expected = 0.75 * SCENARIO_RETURNS.recession.equity + 0.25 * SCENARIO_RETURNS.recession.gold
    expect(recession.ret).toBeCloseTo(expected, 10)
    expect(recession.gain).toBe(Math.round(1000000 * expected))
    expect(sim.exposures.map((e) => [e.assetClass, e.weight])).toEqual([['equity', 0.75], ['gold', 0.25]])
    // Il contributo più negativo viene prima.
    expect(recession.contributions[0].assetClass).toBe('equity')
    expect(sim.worst!.scenario.id).toBe('recession')
    expect(sim.best!.scenario.id).toBe('growth')
  })

  it('merges positions of the same class', () => {
    const sim = simulateScenarios([
      { key: 'a', label: 'World', assetClass: 'equity', value: 100 },
      { key: 'b', label: 'S&P 500', assetClass: 'equity', value: 300 },
    ])
    expect(sim.exposures).toEqual([{ assetClass: 'equity', value: 400, weight: 1 }])
  })

  it('handles an empty portfolio', () => {
    expect(simulateScenarios([])).toMatchObject({ total: 0, exposures: [], worst: null, best: null })
  })

  it('lists the classes that protect in a scenario', () => {
    expect(protectiveClasses('inflation')).toEqual(['commodities', 'gold'])
    expect(protectiveClasses('recession')).toContain('gov_bond')
  })
})
