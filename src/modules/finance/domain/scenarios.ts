/**
 * Simulazione del portafoglio nei quattro scenari economici classici
 * (crescita, inflazione, recessione, deflazione).
 *
 * Ogni posizione appartiene a una classe di attivo; per ogni scenario si usa un
 * rendimento annuo INDICATIVO per classe, ricavato dal comportamento storico tipico
 * di quel contesto (es. inflazione 2022 e anni '70, recessioni 2001-02, 2008-09, 2020,
 * deflazione giapponese, espansioni 2017, 2019, 2021, 2023-24). Non sono previsioni:
 * servono a vedere quali scenari pesano di più sul portafoglio e cosa lo protegge.
 * Il rendimento del portafoglio è la media dei rendimenti delle classi pesata per valore.
 */
import { ASSET_CLASSES, type AssetClass, type InstrumentType } from './ledger.js'
import type { Cents } from './types.js'

export type ScenarioId = 'growth' | 'inflation' | 'recession' | 'deflation'

export interface Scenario {
  id: ScenarioId
  label: string
  /** Cosa succede all'economia. */
  description: string
  /** Periodi storici simili. */
  examples: string
}

export const SCENARIOS: Scenario[] = [
  { id: 'growth', label: 'Crescita', description: 'Economia in espansione, utili in aumento, inflazione moderata e stabile.', examples: '2017, 2019, 2021, 2023-24' },
  { id: 'inflation', label: 'Inflazione', description: 'Prezzi in forte aumento, banche centrali che alzano i tassi.', examples: 'anni ’70, 2022' },
  { id: 'recession', label: 'Recessione', description: 'Economia in contrazione, utili e occupazione in calo, tassi tagliati.', examples: '2001-02, 2008-09, 2020' },
  { id: 'deflation', label: 'Deflazione', description: 'Prezzi in calo, domanda debole, tassi vicini a zero a lungo.', examples: 'Giappone anni ’90, Eurozona 2014-15' },
]

/**
 * Rendimento annuo indicativo (0,15 = +15%) per classe in ciascuno scenario, per un
 * investitore in euro. Ipotesi modificabili qui: valori arrotondati, non previsioni.
 */
export const SCENARIO_RETURNS: Record<ScenarioId, Record<AssetClass, number>> = {
  growth: { equity: 0.15, equity_em: 0.12, gov_bond: 0.01, short_bond: 0.02, corp_bond: 0.04, linker: 0.02, gold: 0.05, commodities: 0.08, real_estate: 0.1, crypto: 0.5, cash: 0.02 },
  inflation: { equity: -0.12, equity_em: -0.15, gov_bond: -0.15, short_bond: -0.03, corp_bond: -0.13, linker: -0.03, gold: 0.05, commodities: 0.2, real_estate: -0.2, crypto: -0.6, cash: 0.01 },
  recession: { equity: -0.25, equity_em: -0.3, gov_bond: 0.08, short_bond: 0.03, corp_bond: -0.05, linker: 0.01, gold: 0.1, commodities: -0.25, real_estate: -0.25, crypto: -0.5, cash: 0.01 },
  deflation: { equity: -0.12, equity_em: -0.18, gov_bond: 0.1, short_bond: 0.01, corp_bond: 0.03, linker: -0.03, gold: 0, commodities: -0.2, real_estate: -0.1, crypto: -0.4, cash: 0 },
}

// ---- Classificazione automatica ---------------------------------------------------------

export interface ClassifiableInstrument {
  type: InstrumentType
  /** Nome della posizione e/o dello strumento (es. «iShares Physical Gold»). */
  names: (string | null | undefined)[]
  ticker?: string | null
  /** Obbligazioni: scadenza (YYYY-MM-DD). */
  maturity?: string | null
}

const has = (text: string, re: RegExp) => re.test(text)

/**
 * Classe di attivo dedotta da tipo, nomi e ticker. Le parole chiave coprono i nomi
 * più comuni degli ETF (iShares, Vanguard, Xtrackers, Amundi…) in italiano e inglese.
 */
export function classifyAsset(item: ClassifiableInstrument, today: string = new Date().toISOString().slice(0, 10)): AssetClass {
  if (item.type === 'crypto') return 'crypto'
  const text = ` ${[...item.names, item.ticker].filter(Boolean).join(' ').toLowerCase()} `
  if (item.type === 'bond') {
    if (has(text, /inflation|infl\.|linker|indicizzat|btp italia|btp€i|€i\b|oat€i/)) return 'linker'
    if (item.maturity) {
      const years = (Date.parse(item.maturity) - Date.parse(today)) / (365.25 * 86400000)
      if (years <= 3) return 'short_bond'
    }
    if (has(text, /corporate|societar|\bcorp\b/)) return 'corp_bond'
    return 'gov_bond'
  }
  if (has(text, /\bgold\b|\boro\b|physical gold|\bxau\b|sgld|phau|4gld|\begln\b/)) return 'gold'
  if (has(text, /commodit|materie prime|\bbcom\b|\bcmod\b/)) return 'commodities'
  if (has(text, /money market|monetari|overnight|€str|\bester\b|\beonia\b|liquidit|\bcash\b|\bxeon\b|\bcsh2\b/)) return 'cash'
  if (has(text, /inflation|linker|indicizzat/)) return 'linker'
  if (has(text, /corporate|corp bond|societar|high yield|\bhy\b/)) return 'corp_bond'
  if (has(text, /bond|govt|government|treasury|\bbund|\bbtp|obblig|aggregate|tresor|\bgilt/)) {
    return has(text, /short|ultrashort|0-1|1-3|\bbreve\b/) ? 'short_bond' : 'gov_bond'
  }
  if (has(text, /real estate|\breit|property|immobil/)) return 'real_estate'
  if (has(text, /emerging|emergent|\beimi\b|\bem imi\b|\bmsci em\b/)) return 'equity_em'
  return 'equity'
}

// ---- Simulazione --------------------------------------------------------------------------

export interface ScenarioHolding {
  key: string
  label: string
  assetClass: AssetClass
  /** Valore attuale (centesimi). */
  value: Cents
}

export interface ClassExposure {
  assetClass: AssetClass
  value: Cents
  weight: number
}

export interface ScenarioContribution {
  assetClass: AssetClass
  weight: number
  /** Rendimento ipotizzato della classe nello scenario. */
  ret: number
  /** Contributo al rendimento del portafoglio (peso × rendimento). */
  contribution: number
}

export interface ScenarioResult {
  scenario: Scenario
  /** Rendimento stimato del portafoglio nello scenario (un anno). */
  ret: number
  /** Guadagno o perdita stimati sul valore attuale (centesimi). */
  gain: Cents
  /** Contributi per classe, dal più negativo al più positivo. */
  contributions: ScenarioContribution[]
}

export interface ScenarioSimulation {
  total: Cents
  exposures: ClassExposure[]
  results: ScenarioResult[]
  /** Scenario peggiore e migliore per il portafoglio. */
  worst: ScenarioResult | null
  best: ScenarioResult | null
}

export function simulateScenarios(holdings: readonly ScenarioHolding[], returns: Record<ScenarioId, Record<AssetClass, number>> = SCENARIO_RETURNS): ScenarioSimulation {
  const total = holdings.reduce((a, h) => a + Math.max(0, h.value), 0)
  const byClass = new Map<AssetClass, number>()
  for (const h of holdings) if (h.value > 0) byClass.set(h.assetClass, (byClass.get(h.assetClass) ?? 0) + h.value)
  const exposures: ClassExposure[] = ASSET_CLASSES.filter((c) => byClass.has(c))
    .map((c) => ({ assetClass: c, value: byClass.get(c)!, weight: total > 0 ? byClass.get(c)! / total : 0 }))
    .sort((a, b) => b.value - a.value)

  const results: ScenarioResult[] = SCENARIOS.map((scenario) => {
    const contributions = exposures
      .map((e) => {
        const ret = returns[scenario.id][e.assetClass]
        return { assetClass: e.assetClass, weight: e.weight, ret, contribution: e.weight * ret }
      })
      .sort((a, b) => a.contribution - b.contribution)
    const ret = contributions.reduce((a, c) => a + c.contribution, 0)
    return { scenario, ret, gain: Math.round(total * ret), contributions }
  })
  const sorted = total > 0 ? [...results].sort((a, b) => a.ret - b.ret) : []
  return { total, exposures, results, worst: sorted[0] ?? null, best: sorted[sorted.length - 1] ?? null }
}

/** Classi che nello scenario hanno un rendimento positivo (quelle che proteggono). */
export function protectiveClasses(scenario: ScenarioId, returns: Record<ScenarioId, Record<AssetClass, number>> = SCENARIO_RETURNS): AssetClass[] {
  return ASSET_CLASSES.filter((c) => returns[scenario][c] > 0.02).sort((a, b) => returns[scenario][b] - returns[scenario][a])
}
