/**
 * Obiettivi «automatici» sulle finanze: una regola mensile verificata sui movimenti, senza tappe da spuntare.
 *
 * Regole:
 *  - category-cap  → spendere meno di X al mese in una categoria
 *  - spending-cap  → spese di consumo (necessarie + aggiuntive) sotto X al mese
 *  - category-less → spendere in una categoria meno del mese precedente
 *  - save-min      → risparmiare almeno X al mese (entrate − spese di consumo)
 *  - save-more     → risparmiare più del mese precedente
 *
 * Gli importi sono in centesimi della valuta base delle Finanze.
 */
import { computeCategoryBreakdown, computeFlowSummary, monthOf, monthRange, type MonthKey } from '../finance/domain/calculations.js'
import { daysInMonth, shiftMonth } from '../finance/domain/periods.js'
import type { Cents, FinanceDataset, Operation } from '../finance/domain/types.js'

export type AutoRule =
  | { kind: 'category-cap'; category: string; amount: Cents }
  | { kind: 'spending-cap'; amount: Cents }
  | { kind: 'category-less'; category: string }
  | { kind: 'save-min'; amount: Cents }
  | { kind: 'save-more' }

export type AutoRuleKind = AutoRule['kind']

export const AUTO_RULES: { kind: AutoRuleKind; label: string; needsCategory: boolean; needsAmount: boolean }[] = [
  { kind: 'category-cap', label: 'Spendere meno di un importo in una categoria', needsCategory: true, needsAmount: true },
  { kind: 'spending-cap', label: 'Tenere le spese totali sotto un importo', needsCategory: false, needsAmount: true },
  { kind: 'category-less', label: 'Spendere in una categoria meno del mese prima', needsCategory: true, needsAmount: false },
  { kind: 'save-min', label: 'Risparmiare almeno un importo', needsCategory: false, needsAmount: true },
  { kind: 'save-more', label: 'Risparmiare più del mese prima', needsCategory: false, needsAmount: false },
]
export const ruleMeta = (kind: AutoRuleKind) => AUTO_RULES.find((r) => r.kind === kind)

/** Regola valida a partire da dati salvati; null se mancano dati necessari. */
export function normalizeRule(raw: unknown): AutoRule | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const category = typeof r.category === 'string' ? r.category.trim() : ''
  const amount = typeof r.amount === 'number' && Number.isFinite(r.amount) && r.amount > 0 ? Math.round(r.amount) : null
  switch (r.kind) {
    case 'category-cap': return category && amount ? { kind: 'category-cap', category, amount } : null
    case 'spending-cap': return amount ? { kind: 'spending-cap', amount } : null
    case 'category-less': return category ? { kind: 'category-less', category } : null
    case 'save-min': return amount ? { kind: 'save-min', amount } : null
    case 'save-more': return { kind: 'save-more' }
    default: return null
  }
}

/** Titolo proposto per un obiettivo con questa regola. */
export function ruleTitle(rule: AutoRule, money: (c: Cents) => string): string {
  switch (rule.kind) {
    case 'category-cap': return `Meno di ${money(rule.amount)} al mese in ${rule.category}`
    case 'spending-cap': return `Spese sotto ${money(rule.amount)} al mese`
    case 'category-less': return `Ogni mese meno spese in ${rule.category}`
    case 'save-min': return `Risparmiare almeno ${money(rule.amount)} al mese`
    case 'save-more': return 'Risparmiare più del mese precedente'
  }
}

// ---- Dati mensili ---------------------------------------------------------------

export interface MonthStats {
  /** Almeno un movimento nel mese. */
  hasData: boolean
  /** Spese di consumo (necessarie + aggiuntive). */
  expenses: Cents
  /** Entrate − spese di consumo. */
  savings: Cents
  /** Spese di consumo per categoria (nome in minuscolo). */
  byCategory: Map<string, Cents>
}

const key = (category: string) => category.trim().toLowerCase()

export function monthStats(ds: FinanceDataset, months: MonthKey[]): Map<MonthKey, MonthStats> {
  const groups = new Map<MonthKey, Operation[]>(months.map((m) => [m, []]))
  for (const op of ds.operations) groups.get(monthOf(op.date))?.push(op)
  const out = new Map<MonthKey, MonthStats>()
  for (const [m, ops] of groups) {
    const s = computeFlowSummary(ds, ops)
    const byCategory = new Map<string, Cents>()
    for (const c of computeCategoryBreakdown(ds, ops, ['necessary', 'additional'])) byCategory.set(key(c.name), (byCategory.get(key(c.name)) ?? 0) + c.total)
    out.set(m, { hasData: ops.length > 0, expenses: s.expenses, savings: s.savings, byCategory })
  }
  return out
}

// ---- Verifica ---------------------------------------------------------------------

/**
 * Esito di un mese:
 *  - met / missed   → mese chiuso, regola rispettata o no
 *  - on-track       → mese in corso, per ora va bene
 *  - at-risk        → mese in corso, di questo passo non si rispetta
 *  - no-data        → nessun movimento (o manca il mese precedente per il confronto)
 */
export type MonthStatus = 'met' | 'missed' | 'on-track' | 'at-risk' | 'no-data'

export interface MonthCheck {
  month: MonthKey
  status: MonthStatus
  /** Valore misurato: speso (regole sulle spese) o risparmiato. */
  value: Cents
  /** Soglia da rispettare (importo fisso o valore del mese precedente); null se non disponibile. */
  target: Cents | null
  /** Solo mese in corso, regole sulle spese: proiezione a fine mese al ritmo attuale. */
  projected: Cents | null
}

export interface RuleEvaluation {
  current: MonthCheck
  /** Mesi chiusi, dal più vecchio. */
  history: MonthCheck[]
  met: number
  /** Mesi chiusi valutabili (con dati). */
  evaluated: number
  /** Mesi consecutivi rispettati, fino all'ultimo chiuso. */
  streak: number
  /** 0–1: quota di mesi rispettati; senza storico, l'andamento del mese in corso. */
  progress: number
}

const isSpending = (r: AutoRule) => r.kind === 'category-cap' || r.kind === 'spending-cap' || r.kind === 'category-less'

function measure(rule: AutoRule, s: MonthStats | undefined): Cents {
  if (!s) return 0
  switch (rule.kind) {
    case 'category-cap':
    case 'category-less': return s.byCategory.get(key(rule.category)) ?? 0
    case 'spending-cap': return s.expenses
    case 'save-min':
    case 'save-more': return s.savings
  }
}

function threshold(rule: AutoRule, prev: MonthStats | undefined): Cents | null {
  switch (rule.kind) {
    case 'category-cap':
    case 'spending-cap':
    case 'save-min': return rule.amount
    case 'category-less':
    case 'save-more': return prev?.hasData ? measure(rule, prev) : null
  }
}

/** Il valore rispetta la soglia? Spese: sotto (o pari, per i tetti fissi); risparmio: sopra. */
function satisfies(rule: AutoRule, value: Cents, target: Cents): boolean {
  switch (rule.kind) {
    case 'category-cap':
    case 'spending-cap': return value <= target
    case 'category-less': return value < target || (value === 0 && target === 0)
    case 'save-min': return value >= target
    case 'save-more': return value > target
  }
}

/** Esito del mese `month`; `dayOfMonth` (1–31) solo per il mese in corso. */
function check(rule: AutoRule, month: MonthKey, stats: Map<MonthKey, MonthStats>, dayOfMonth: number | null): MonthCheck {
  const s = stats.get(month)
  const value = measure(rule, s)
  const target = threshold(rule, stats.get(shiftMonth(month, -1)))
  const base = { month, value, target, projected: null }
  if (target === null) return { ...base, status: 'no-data' }
  if (dayOfMonth === null) {
    if (!s?.hasData) return { ...base, status: 'no-data' }
    return { ...base, status: satisfies(rule, value, target) ? 'met' : 'missed' }
  }
  // Mese in corso.
  if (isSpending(rule)) {
    if (!satisfies(rule, value, target)) return { ...base, status: 'missed' }
    const days = daysInMonth(month)
    // Proiezione solo dopo la prima settimana: prima il ritmo dice poco.
    const projected = dayOfMonth >= 7 ? Math.round((value / dayOfMonth) * days) : null
    return { ...base, projected, status: projected !== null && !satisfies(rule, projected, target) ? 'at-risk' : 'on-track' }
  }
  return { ...base, status: satisfies(rule, value, target) ? 'on-track' : 'at-risk' }
}

/** Mesi necessari per valutare `months` mesi chiusi più quello in corso (compreso il precedente per i confronti). */
export function monthsNeeded(today: string, months = 6): MonthKey[] {
  const cur = monthOf(today)
  return monthRange(shiftMonth(cur, -(months + 1)), cur)
}

export function evaluateRule(rule: AutoRule, stats: Map<MonthKey, MonthStats>, today: string, months = 6): RuleEvaluation {
  const cur = monthOf(today)
  const current = check(rule, cur, stats, Number(today.slice(8, 10)))
  const history = monthRange(shiftMonth(cur, -months), shiftMonth(cur, -1)).map((m) => check(rule, m, stats, null))
  const evaluatedList = history.filter((h) => h.status !== 'no-data')
  const met = evaluatedList.filter((h) => h.status === 'met').length
  let streak = 0
  for (let i = history.length - 1; i >= 0 && history[i].status === 'met'; i--) streak++
  const progress = evaluatedList.length
    ? met / evaluatedList.length
    : current.status === 'on-track' ? 1 : current.status === 'at-risk' ? 0.5 : 0
  return { current, history, met, evaluated: evaluatedList.length, streak, progress }
}
