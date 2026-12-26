/**
 * Obiettivi «automatici» sulle finanze: una regola mensile verificata sui movimenti, senza tappe da spuntare.
 *
 * Regole:
 *  - category-cap     → spendere meno di X al mese in una categoria
 *  - category-count   → al massimo N acquisti al mese in una categoria (obiettivo di comportamento)
 *  - spending-cap     → spese di consumo (necessarie + aggiuntive) sotto X al mese
 *  - save-rate        → risparmiare almeno il P% delle entrate (0% = chiudere il mese in pari)
 *  - save-min         → risparmiare almeno X al mese (entrate − spese di consumo)
 *  - liquidity-target → traguardo: arrivare a X di liquidità (fondo di emergenza)
 *  - category-less    → spendere in una categoria meno del mese precedente (non più proposta)
 *  - save-more        → risparmiare più del mese precedente (non più proposta)
 *  - habit            → benessere: almeno `min` (acqua, passi, sonno…) in `amount` giorni a settimana (vedi wellbeing.ts)
 *
 * `amount` è in centesimi della valuta base, tranne save-rate (punti percentuali) e category-count (numero di acquisti).
 * Ogni regola conserva le soglie dei mesi passati (`revisions`): cambiare l'importo non riscrive lo storico.
 */
import { computeBalanceSeries, computeFlowSummary, monthEnd, monthOf, monthRange, toBase, type MonthKey } from '../finance/domain/calculations.js'
import { daysInMonth, shiftMonth } from '../finance/domain/periods.js'
import type { Cents, FinanceDataset, IsoDate, Operation } from '../finance/domain/types.js'
// Import reciproco con wellbeing.ts: si usano a vicenda solo dentro le funzioni.
import { METRICS, type WellMetric } from './wellbeing.js'
import { catKey, detectRecurring, detectRecurringIncome, isConsumption, isIncome, median, recurringKey } from './insights.js'

export interface RuleRevision {
  /** Primo mese («AAAA-MM») o, per il benessere, prima settimana («AAAA-MM-GG», lunedì) in cui vale la soglia. */
  from: MonthKey
  amount: number
}

export interface RuleMeta {
  /** `suggested`: proposto dall'app a partire dallo storico. */
  origin?: 'suggested' | 'manual'
  /** Valore abituale (mediana) quando l'obiettivo è stato creato: riferimento per stringere o allentare. */
  baseline?: number
  /** Soglie nel tempo, dalla più vecchia; l'ultima coincide con `amount`. */
  revisions?: RuleRevision[]
  /** Abitudine consolidata: resta come budget silenzioso e non occupa un posto tra gli obiettivi attivi. */
  graduated?: boolean
}

export type AutoRule = (
  | { kind: 'category-cap'; category: string; amount: Cents }
  | { kind: 'category-count'; category: string; amount: number }
  | { kind: 'spending-cap'; amount: Cents }
  | { kind: 'save-rate'; amount: number }
  | { kind: 'save-min'; amount: Cents }
  | { kind: 'liquidity-target'; amount: Cents }
  | { kind: 'category-less'; category: string }
  | { kind: 'save-more' }
  | { kind: 'habit'; metric: WellMetric; min: number; amount: number }
) & RuleMeta

export type AutoRuleKind = AutoRule['kind']
export type RuleUnit = 'money' | 'percent' | 'count' | 'days'

export interface AutoRuleMeta {
  kind: AutoRuleKind
  label: string
  needsCategory: boolean
  needsAmount: boolean
  unit: RuleUnit
  /** true: «almeno» (risparmio, liquidità); false: «al massimo». */
  atLeast: boolean
  /** Regola superata: resta valida per gli obiettivi esistenti ma non si propone più. */
  legacy?: boolean
}

export const AUTO_RULES: AutoRuleMeta[] = [
  { kind: 'category-cap', label: 'Spendere meno di un importo in una categoria', needsCategory: true, needsAmount: true, unit: 'money', atLeast: false },
  { kind: 'category-count', label: 'Limitare il numero di acquisti in una categoria', needsCategory: true, needsAmount: true, unit: 'count', atLeast: false },
  { kind: 'save-rate', label: 'Risparmiare una quota delle entrate', needsCategory: false, needsAmount: true, unit: 'percent', atLeast: true },
  { kind: 'save-min', label: 'Risparmiare almeno un importo', needsCategory: false, needsAmount: true, unit: 'money', atLeast: true },
  { kind: 'spending-cap', label: 'Tenere le spese totali sotto un importo', needsCategory: false, needsAmount: true, unit: 'money', atLeast: false },
  { kind: 'liquidity-target', label: 'Fondo di emergenza: arrivare a una liquidità', needsCategory: false, needsAmount: true, unit: 'money', atLeast: true },
  { kind: 'category-less', label: 'Spendere in una categoria meno del mese prima', needsCategory: true, needsAmount: false, unit: 'money', atLeast: false, legacy: true },
  { kind: 'save-more', label: 'Risparmiare più del mese prima', needsCategory: false, needsAmount: false, unit: 'money', atLeast: true, legacy: true },
  { kind: 'habit', label: 'Abitudine di benessere (giorni a settimana)', needsCategory: false, needsAmount: true, unit: 'days', atLeast: true },
]
export const ruleMeta = (kind: AutoRuleKind) => AUTO_RULES.find((r) => r.kind === kind)

/** Regole sulla spesa: il mese «riesce» se si resta sotto la soglia. */
export const isSpendingRule = (r: AutoRule) => r.kind === 'category-cap' || r.kind === 'spending-cap' || r.kind === 'category-less' || r.kind === 'category-count'
export const isSavingRule = (r: AutoRule) => r.kind === 'save-min' || r.kind === 'save-more' || r.kind === 'save-rate'
export const ruleCategory = (r: AutoRule): string | null => ('category' in r ? r.category : null)
export const ruleAmount = (r: AutoRule): number | null => ('amount' in r ? r.amount : null)

const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?$/

function normalizeMeta(r: Record<string, unknown>): RuleMeta {
  const out: RuleMeta = {}
  if (r.origin === 'suggested' || r.origin === 'manual') out.origin = r.origin
  if (typeof r.baseline === 'number' && Number.isFinite(r.baseline) && r.baseline >= 0) out.baseline = Math.round(r.baseline)
  if (Array.isArray(r.revisions)) {
    const revs = r.revisions
      .filter((x): x is { from: string; amount: number } => !!x && typeof x === 'object' && PERIOD_RE.test(String((x as RuleRevision).from)) && Number.isFinite((x as RuleRevision).amount) && (x as RuleRevision).amount >= 0)
      .map((x) => ({ from: x.from, amount: Math.round(x.amount) }))
      .sort((a, b) => a.from.localeCompare(b.from))
    if (revs.length) out.revisions = revs
  }
  if (r.graduated === true) out.graduated = true
  return out
}

/** Regola valida a partire da dati salvati; null se mancano dati necessari. */
export function normalizeRule(raw: unknown): AutoRule | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const category = typeof r.category === 'string' ? r.category.trim() : ''
  const num = typeof r.amount === 'number' && Number.isFinite(r.amount) ? Math.round(r.amount) : null
  const amount = num !== null && num > 0 ? num : null
  const meta = normalizeMeta(r)
  switch (r.kind) {
    case 'category-cap': return category && amount ? { kind: 'category-cap', category, amount, ...meta } : null
    case 'category-count': return category && amount ? { kind: 'category-count', category, amount, ...meta } : null
    case 'spending-cap': return amount ? { kind: 'spending-cap', amount, ...meta } : null
    // 0% è valido: «chiudere il mese in pari».
    case 'save-rate': return num !== null && num >= 0 && num <= 100 ? { kind: 'save-rate', amount: num, ...meta } : null
    case 'save-min': return amount ? { kind: 'save-min', amount, ...meta } : null
    case 'liquidity-target': return amount ? { kind: 'liquidity-target', amount, ...meta } : null
    case 'category-less': return category ? { kind: 'category-less', category, ...meta } : null
    case 'save-more': return { kind: 'save-more', ...meta }
    case 'habit': {
      const min = typeof r.min === 'number' && Number.isFinite(r.min) && r.min > 0 ? Math.round(r.min) : null
      const metric = typeof r.metric === 'string' && r.metric in METRICS ? (r.metric as WellMetric) : null
      return metric && min && amount && amount <= 7 ? { kind: 'habit', metric, min, amount, ...meta } : null
    }
    default: return null
  }
}

/**
 * Nuova versione di una regola modificata dall'utente o da una revisione.
 * Se cambia solo la soglia, la nuova vale da `month` in poi e quelle precedenti restano nello storico;
 * se cambia tipo o categoria è un obiettivo diverso e lo storico riparte.
 */
export function reviseRule(old: AutoRule | null | undefined, next: AutoRule, month: MonthKey, since: MonthKey): AutoRule {
  const { revisions: _r, origin: _o, baseline: _b, graduated: _g, ...plain } = next
  const sameMeasure = old?.kind === 'habit' && next.kind === 'habit' ? old.metric === next.metric && old.min === next.min : true
  if (!old || old.kind !== next.kind || !sameMeasure || catKey(ruleCategory(old) ?? '') !== catKey(ruleCategory(next) ?? '')) return { ...next }
  const meta: RuleMeta = { ...(old.origin ? { origin: old.origin } : {}), ...(old.baseline !== undefined ? { baseline: old.baseline } : {}), ...(next.graduated ?? old.graduated ? { graduated: true } : {}) }
  const oldAmount = ruleAmount(old)
  const newAmount = ruleAmount(next)
  if (oldAmount === null || newAmount === null || oldAmount === newAmount) return { ...plain, ...meta, ...(old.revisions ? { revisions: old.revisions } : {}) } as AutoRule
  const revisions = old.revisions?.length ? [...old.revisions] : [{ from: since, amount: oldAmount }]
  const kept = revisions.filter((r) => r.from < month)
  if (!kept.length) return { ...plain, ...meta } as AutoRule
  return { ...plain, ...meta, revisions: [...kept, { from: month, amount: newAmount }] } as AutoRule
}

/** Soglia in vigore nel mese `month`. */
export function amountIn(rule: AutoRule, month: MonthKey): number | null {
  const base = ruleAmount(rule)
  if (base === null || !rule.revisions?.length) return base
  let out: number | null = null
  for (const r of rule.revisions) if (r.from <= month) out = r.amount
  return out ?? rule.revisions[0].amount
}

/** Titolo proposto per un obiettivo con questa regola. */
export function ruleTitle(rule: AutoRule, money: (c: Cents) => string): string {
  switch (rule.kind) {
    case 'category-cap': return `Meno di ${money(rule.amount)} al mese in ${rule.category}`
    case 'category-count': return `Al massimo ${rule.amount} ${rule.amount === 1 ? 'acquisto' : 'acquisti'} al mese in ${rule.category}`
    case 'spending-cap': return `Spese sotto ${money(rule.amount)} al mese`
    case 'save-rate': return rule.amount > 0 ? `Risparmiare almeno il ${rule.amount}% delle entrate` : 'Chiudere ogni mese in pari'
    case 'save-min': return `Risparmiare almeno ${money(rule.amount)} al mese`
    case 'liquidity-target': return `Fondo di emergenza: ${money(rule.amount)} di liquidità`
    case 'category-less': return `Ogni mese meno spese in ${rule.category}`
    case 'save-more': return 'Risparmiare più del mese precedente'
    case 'habit': return METRICS[rule.metric].title(rule.min, rule.amount)
  }
}

/** Valore leggibile nell'unità della regola (`value` di MonthCheck: centesimi, punti base o numero di acquisti). */
export function formatRuleValue(rule: AutoRule, value: number, money: (c: Cents) => string): string {
  const unit = ruleMeta(rule.kind)?.unit ?? 'money'
  if (unit === 'percent') return `${Math.round(value / 100)}%`
  if (unit === 'count') return `${Math.round(value)} ${Math.round(value) === 1 ? 'acquisto' : 'acquisti'}`
  if (unit === 'days') return `${Math.round(value)} ${Math.round(value) === 1 ? 'giorno' : 'giorni'}`
  return money(value)
}

// ---- Dati mensili ---------------------------------------------------------------

export interface MonthStats {
  /** Almeno un movimento nel mese. */
  hasData: boolean
  /**
   * Mese chiuso con dati aggiornati fino all'ultima settimana: senza movimenti recenti
   * un mese non ancora registrato sembrerebbe virtuoso.
   */
  complete: boolean
  income: Cents
  necessary: Cents
  /** Spese di consumo (necessarie + aggiuntive). */
  expenses: Cents
  /** Entrate − spese di consumo. */
  savings: Cents
  /** Liquidità a fine mese (per il mese in corso: con i movimenti fino a oggi). */
  liquidity: Cents
  /** Spese di consumo per categoria (chiave in minuscolo). */
  byCategory: Map<string, Cents>
  /** Parte aggiuntiva delle spese per categoria. */
  additionalByCategory: Map<string, Cents>
  /** Numero di acquisti di consumo per categoria. */
  countByCategory: Map<string, number>
  /** Spese ricorrenti già uscite nel mese: totale, per categoria e numero per categoria. */
  fixed: Cents
  fixedByCategory: Map<string, Cents>
  fixedCountByCategory: Map<string, number>
  /** Solo mese in corso: previsioni per il resto del mese. */
  outlook?: MonthOutlook
}

export interface MonthOutlook {
  day: number
  days: number
  /** Spese ricorrenti attese ma non ancora uscite. */
  pendingFixed: Cents
  pendingFixedByCategory: Map<string, Cents>
  pendingFixedCountByCategory: Map<string, number>
  /** Entrate ricorrenti (stipendio…) attese ma non ancora arrivate. Bonus e una tantum non si contano. */
  pendingIncome: Cents
  /** Spese variabili tipiche di un mese (mediana dei mesi completi); null con meno di 3 mesi. */
  expectedVariable: Cents | null
}

const add = <K>(m: Map<K, number>, k: K, v: number) => m.set(k, (m.get(k) ?? 0) + v)

/** Dati mensili dei mesi `months`. Con `today` riconosce le spese ricorrenti e aggiunge le previsioni del mese in corso. */
export function monthStats(ds: FinanceDataset, months: MonthKey[], today?: IsoDate): Map<MonthKey, MonthStats> {
  const cur = today ? monthOf(today) : null
  const ops = today ? ds.operations.filter((o) => o.date <= today) : ds.operations
  const lastDate = ops.reduce((d, o) => (o.date > d ? o.date : d), '')
  const groups = new Map<MonthKey, Operation[]>(months.map((m) => [m, []]))
  for (const op of ops) groups.get(monthOf(op.date))?.push(op)

  // Spese ricorrenti: dagli ultimi 6 mesi chiusi.
  const closedForRecurring = cur ? monthRange(shiftMonth(cur, -6), shiftMonth(cur, -1)) : []
  const recurring = cur ? detectRecurring({ ...ds, operations: ops }, closedForRecurring) : []
  const recurringIncome = cur ? detectRecurringIncome({ ...ds, operations: ops }, closedForRecurring) : []
  const recurringKeys = new Set(recurring.map((r) => r.key))

  const liquidity = new Map(computeBalanceSeries({ ...ds, operations: ops }, months).map((p) => [p.month, p.liquidity]))

  const out = new Map<MonthKey, MonthStats>()
  for (const [m, list] of groups) {
    const s = computeFlowSummary(ds, list)
    const st: MonthStats = {
      hasData: list.length > 0,
      complete: cur !== null ? m < cur && lastDate >= shiftDay(monthEnd(m), -6) : true,
      income: s.income,
      necessary: s.necessary,
      expenses: s.expenses,
      savings: s.savings,
      liquidity: liquidity.get(m) ?? 0,
      byCategory: new Map(),
      additionalByCategory: new Map(),
      countByCategory: new Map(),
      fixed: 0,
      fixedByCategory: new Map(),
      fixedCountByCategory: new Map(),
    }
    for (const op of list) {
      if (!isConsumption(op)) continue
      const v = toBase(ds, op.amount, op.currency)
      if (v === null) continue
      const k = catKey(op.category)
      add(st.byCategory, k, v)
      add(st.countByCategory, k, 1)
      if (op.expenseType === 'additional') add(st.additionalByCategory, k, v)
      if (recurringKeys.has(recurringKey(op))) {
        st.fixed += v
        add(st.fixedByCategory, k, v)
        add(st.fixedCountByCategory, k, 1)
      }
    }
    out.set(m, st)
  }

  const now = cur ? out.get(cur) : undefined
  if (cur && now && today) {
    const seen = new Set(groups.get(cur)!.filter(isConsumption).map(recurringKey))
    const seenIncome = new Set(groups.get(cur)!.filter(isIncome).map(recurringKey))
    const pendingFixedByCategory = new Map<string, Cents>()
    const pendingFixedCountByCategory = new Map<string, number>()
    let pendingFixed = 0
    for (const r of recurring) {
      if (seen.has(r.key)) continue
      pendingFixed += r.amount
      add(pendingFixedByCategory, r.category, r.amount)
      add(pendingFixedCountByCategory, r.category, 1)
    }
    const closed = [...out.entries()].filter(([m, s]) => m < cur && m >= shiftMonth(cur, -6) && s.complete && s.hasData).map(([, s]) => s)
    now.outlook = {
      day: Number(today.slice(8, 10)),
      days: daysInMonth(cur),
      pendingFixed,
      pendingFixedByCategory,
      pendingFixedCountByCategory,
      pendingIncome: recurringIncome.filter((r) => !seenIncome.has(r.key)).reduce((n, r) => n + r.amount, 0),
      expectedVariable: closed.length >= 3 ? Math.round(median(closed.map((s) => s.expenses - s.fixed))) : null,
    }
  }
  return out
}

function shiftDay(d: IsoDate, n: number): IsoDate {
  const t = new Date(`${d}T00:00:00Z`)
  t.setUTCDate(t.getUTCDate() + n)
  return t.toISOString().slice(0, 10)
}

// ---- Verifica ---------------------------------------------------------------------

/**
 * Esito di un mese:
 *  - met / missed   → mese chiuso, regola rispettata o no
 *  - on-track       → mese in corso, per ora va bene
 *  - at-risk        → mese in corso, di questo passo non si rispetta
 *  - no-data        → nessun movimento, mese non ancora registrato fino in fondo o manca il confronto
 */
export type MonthStatus = 'met' | 'missed' | 'on-track' | 'at-risk' | 'no-data'

export interface MonthCheck {
  month: MonthKey
  status: MonthStatus
  /** Valore misurato: speso, risparmiato, liquidità (centesimi), tasso di risparmio (punti base) o acquisti. */
  value: number
  /** Soglia da rispettare, nella stessa unità di `value`; null se non disponibile. */
  target: number | null
  /** Solo mese in corso: stima a fine mese (spese ricorrenti attese + ritmo delle spese variabili). */
  projected: number | null
  /** Solo mese in corso, regole sulla spesa: margine per settimana fino a fine mese (0 se già esaurito). */
  weekly: number | null
  /** Solo settimana in corso (benessere): giorni ancora utili, oggi compreso se non ancora fatto. */
  remaining?: number
}

export interface RuleEvaluation {
  current: MonthCheck
  /** Mesi chiusi, dal più vecchio (solo da quando esiste l'obiettivo). */
  history: MonthCheck[]
  met: number
  /** Mesi chiusi valutabili (con dati). */
  evaluated: number
  /** Mesi consecutivi rispettati, fino all'ultimo chiuso. */
  streak: number
  /** 0–1: quota di mesi rispettati (liquidità: quota del traguardo); senza storico, l'andamento del mese in corso. */
  progress: number
}

/** Valore misurato nel mese; null se non misurabile (tasso di risparmio senza entrate). */
function measure(rule: AutoRule, s: MonthStats | undefined): number | null {
  if (!s) return 0
  switch (rule.kind) {
    case 'category-cap':
    case 'category-less': return s.byCategory.get(catKey(rule.category)) ?? 0
    case 'category-count': return s.countByCategory.get(catKey(rule.category)) ?? 0
    case 'spending-cap': return s.expenses
    case 'save-min':
    case 'save-more': return s.savings
    case 'save-rate': return s.income > 0 ? Math.round((s.savings / s.income) * 10000) : null
    case 'liquidity-target': return s.liquidity
    case 'habit': return null
  }
}

function threshold(rule: AutoRule, month: MonthKey, prev: MonthStats | undefined): number | null {
  switch (rule.kind) {
    case 'category-less':
    case 'save-more': return prev?.hasData && prev.complete ? measure(rule, prev) : null
    case 'save-rate': return amountIn(rule, month)! * 100
    default: return amountIn(rule, month)
  }
}

/** Il valore rispetta la soglia? Spese: sotto (o pari, per i tetti fissi); risparmio e liquidità: sopra. */
function satisfies(rule: AutoRule, value: number, target: number): boolean {
  switch (rule.kind) {
    case 'category-cap':
    case 'category-count':
    case 'spending-cap': return value <= target
    case 'category-less': return value < target || (value === 0 && target === 0)
    case 'save-min':
    case 'save-rate':
    case 'liquidity-target': return value >= target
    case 'save-more': return value > target
    case 'habit': return value >= target
  }
}

/** Quota di spesa già uscita, attesa (ricorrenti) e variabile, nell'ambito della regola. */
function spendingScope(rule: AutoRule, s: MonthStats, o: MonthOutlook): { fixedSoFar: number; pending: number } {
  if (rule.kind === 'spending-cap') return { fixedSoFar: s.fixed, pending: o.pendingFixed }
  const k = catKey(ruleCategory(rule) ?? '')
  if (rule.kind === 'category-count') return { fixedSoFar: s.fixedCountByCategory.get(k) ?? 0, pending: o.pendingFixedCountByCategory.get(k) ?? 0 }
  return { fixedSoFar: s.fixedByCategory.get(k) ?? 0, pending: o.pendingFixedByCategory.get(k) ?? 0 }
}

/** Esito del mese `month`; `today` solo per il mese in corso. */
function check(rule: AutoRule, month: MonthKey, stats: Map<MonthKey, MonthStats>, current: boolean): MonthCheck {
  const s = stats.get(month)
  const prev = stats.get(shiftMonth(month, -1))
  const target = threshold(rule, month, prev)
  const measured = measure(rule, s)
  const base: Omit<MonthCheck, 'status'> = { month, value: measured ?? 0, target, projected: null, weekly: null }
  if (target === null) return { ...base, status: 'no-data' }

  if (!current) {
    if (!s?.hasData || !s.complete || measured === null) return { ...base, status: 'no-data' }
    // Fondo di emergenza: il mese «riesce» se la liquidità cresce (o il traguardo è raggiunto).
    if (rule.kind === 'liquidity-target') return { ...base, status: measured >= target || (prev !== undefined && measured > prev.liquidity) ? 'met' : 'missed' }
    return { ...base, status: satisfies(rule, measured, target) ? 'met' : 'missed' }
  }

  // ---- Mese in corso ----
  const o = s?.outlook
  if (rule.kind === 'liquidity-target') {
    const grew = !prev || base.value >= prev.liquidity
    return { ...base, status: base.value >= target || grew ? 'on-track' : 'at-risk' }
  }
  if (!s || !o) {
    // Senza previsioni (nessuna data di riferimento): solo il confronto con il valore attuale.
    if (measured === null) return { ...base, status: 'no-data' }
    return { ...base, status: satisfies(rule, measured, target) ? 'on-track' : isSpendingRule(rule) ? 'missed' : 'at-risk' }
  }
  const { day, days } = o
  const left = Math.max(0, days - day)
  const weeksLeft = Math.max(1, (left + 1) / 7)

  if (isSpendingRule(rule)) {
    const value = base.value
    if (!satisfies(rule, value, target)) return { ...base, status: 'missed', weekly: 0 }
    const { fixedSoFar, pending } = spendingScope(rule, s, o)
    const variable = Math.max(0, value - fixedSoFar)
    // Dopo la prima settimana: spese ricorrenti attese + ritmo delle sole spese variabili.
    const projected = day >= 7 ? Math.round(value + pending + (variable / day) * left) : null
    const room = target - value - pending
    const weekly = rule.kind === 'category-less' ? null : rule.kind === 'category-count' ? Math.max(0, Math.floor(room / weeksLeft)) : Math.max(0, Math.round(room / weeksLeft))
    const risky = room < 0 || (projected !== null && !satisfies(rule, projected, target))
    return { ...base, projected, weekly, status: risky ? 'at-risk' : 'on-track' }
  }

  // Risparmio: le entrate ricorrenti contano anche se lo stipendio non è ancora arrivato.
  const income = s.income + o.pendingIncome
  const variable = Math.max(0, s.expenses - s.fixed)
  const variableLeft = day >= 7 ? (variable / day) * left : Math.max(0, (o.expectedVariable ?? 0) - variable)
  const projectedSavings = Math.round(income - (s.expenses + o.pendingFixed + variableLeft))
  if (rule.kind === 'save-rate') {
    if (income <= 0) return { ...base, status: 'no-data' }
    const rate = Math.round((projectedSavings / income) * 10000)
    return { ...base, value: rate, projected: rate, status: satisfies(rule, rate, target) ? 'on-track' : 'at-risk' }
  }
  return { ...base, projected: projectedSavings, status: satisfies(rule, projectedSavings, target) ? 'on-track' : 'at-risk' }
}

/** Mesi di dati necessari per valutare `months` mesi chiusi più quello in corso (compreso il precedente per i confronti). */
export function monthsNeeded(today: string, months = 6): MonthKey[] {
  const cur = monthOf(today)
  return monthRange(shiftMonth(cur, -(months + 1)), cur)
}

export interface EvaluateOptions {
  /** Mesi chiusi da mostrare (al massimo). */
  months?: number
  /** Primo mese da valutare: quello in cui è stato creato l'obiettivo. */
  since?: MonthKey
}

export function evaluateRule(rule: AutoRule, stats: Map<MonthKey, MonthStats>, today: string, opts: EvaluateOptions = {}): RuleEvaluation {
  const { months = 6, since } = opts
  const cur = monthOf(today)
  const current = check(rule, cur, stats, true)
  const history = monthRange(shiftMonth(cur, -months), shiftMonth(cur, -1))
    .filter((m) => !since || m >= since)
    .map((m) => check(rule, m, stats, false))
  const evaluatedList = history.filter((h) => h.status !== 'no-data')
  const met = evaluatedList.filter((h) => h.status === 'met').length
  let streak = 0
  for (let i = history.length - 1; i >= 0 && history[i].status === 'met'; i--) streak++
  let progress = evaluatedList.length
    ? met / evaluatedList.length
    : current.status === 'on-track' ? 1 : current.status === 'at-risk' ? 0.5 : 0
  if (rule.kind === 'liquidity-target' && current.target) progress = Math.min(1, Math.max(0, current.value / current.target))
  return { current, history, met, evaluated: evaluatedList.length, streak, progress }
}
