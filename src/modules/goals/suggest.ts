/**
 * Obiettivi finanziari proposti dallo storico, e revisione di quelli attivi a fine mese.
 *
 * Principi (vedi l'analisi di progetto):
 *  - mese come unità; la settimana è solo il ritmo del mese (MonthCheck.weekly);
 *  - soglie dai propri mesi migliori: limite = 40° percentile della spesa mensile, tra il 5% e il 20% sotto la mediana;
 *  - al massimo 3 obiettivi automatici attivi: 1 di risparmio + 2 di categoria (di cui al massimo 1 di frequenza);
 *  - il risparmio proposto è coerente con i limiti di categoria (ne somma i risparmi attesi);
 *  - niente limiti su spese fisse o categorie protette, niente obiettivi «zero», niente soglie mai raggiunte;
 *  - le soglie si rivedono solo a mese chiuso: si stringono piano, si allentano dopo due mesi mancati,
 *    e un'abitudine consolidata diventa un budget silenzioso.
 */
import { monthOf, toBase, type MonthKey } from '../finance/domain/calculations.js'
import { shiftMonth } from '../finance/domain/periods.js'
import type { Cents, FinanceDataset } from '../finance/domain/types.js'
import { amountIn, evaluateRule, isSavingRule, monthStats, monthsNeeded, reviseRule, ruleAmount, ruleCategory, type AutoRule, type MonthStats } from './autoRules.js'
import type { Goal } from './domain.js'
import { catKey, detectRecurringIncome, isIncome, median, niceCeil, niceFloor, niceRound, niceStep, percentile, recurringKey, robustCv } from './insights.js'

/** Mesi chiusi su cui si calcolano le abitudini. */
export const WINDOW = 6
/** Mesi completi minimi per proporre qualcosa. */
export const MIN_MONTHS = 3
/** Obiettivi automatici attivi al massimo (il fondo di emergenza e quelli consolidati non contano). */
export const MAX_ACTIVE = 3
/** Mesi di pausa per un suggerimento scartato. */
export const SNOOZE_MONTHS = 3
/** Categorie che non si propone mai di tagliare. */
const PROTECTED = /salute|sanit|medic|farmac|dottor|terapi|istruzion|formazion|scuol|universit|libri/i

export interface Suggestion {
  /** Chiave stabile, per scartarlo. */
  id: string
  rule: AutoRule
  reasons: string[]
  /** Risparmio atteso al mese (centesimi). */
  saving: Cents
  /** Probabilità stimata di riuscita (0–1), dai mesi passati. */
  feasibility: number
  score: number
  /** Obiettivo attivo che questo sostituirebbe (da mettere in pausa). */
  replaces?: string
}

export type ReviewAction = 'tighten' | 'loosen' | 'graduate'

export interface Review {
  /** Chiave stabile (obiettivo + mese), per non riproporla dopo «Mantieni». */
  id: string
  goalId: string
  action: ReviewAction
  from: number
  /** Nuova soglia (uguale a `from` per «graduate»). */
  to: number
  reason: string
  /** Ultimo periodo in cui «Mantieni» la nasconde (default: il mese in corso). */
  until?: string
}

export interface SuggestionResult {
  /** false: troppo pochi mesi completi per proporre qualcosa (`reason` spiega). */
  ready: boolean
  reason?: string
  suggestions: Suggestion[]
  reviews: Review[]
  /** Osservazioni da mostrare (es. piani di accumulo oltre il risparmio tipico). */
  notes: string[]
}

export interface SuggestInput {
  ds: FinanceDataset
  today: string
  goals: Goal[]
  /** Suggerimenti e revisioni scartati: chiave → ultimo mese di pausa (compreso). */
  dismissed: Record<string, MonthKey>
  money: (c: Cents) => string
  /** Somma mensile dei piani di accumulo attivi. */
  plansMonthly?: Cents
}

const pctText = (r: number) => `${Math.round(r * 100)}%`
const months = (n: number) => `${n} ${n === 1 ? 'mese' : 'mesi'}`

interface CategoryProfile {
  key: string
  name: string
  xs: number[]
  counts: number[]
  B: number
  cv: number
  /** 1 spese aggiuntive, 0.5 necessarie variabili, 0 fisse o protette. */
  control: number
  /** Stesso mese dell'anno scorso molto sopra l'abitudine (regali, vacanze…). */
  seasonal: boolean
}

/** Spesa abituale per categoria sulla finestra di mesi `win`. */
function profiles(ds: FinanceDataset, stats: Map<MonthKey, MonthStats>, win: MonthKey[], cur: MonthKey): CategoryProfile[] {
  const names = new Map<string, Map<string, number>>()
  for (const op of ds.operations) {
    if (op.kind !== 'expense') continue
    const k = catKey(op.category)
    if (!k) continue
    const m = names.get(k) ?? new Map<string, number>()
    m.set(op.category.trim(), (m.get(op.category.trim()) ?? 0) + 1)
    names.set(k, m)
  }
  const keys = new Set(win.flatMap((m) => [...stats.get(m)!.byCategory.keys()]))
  const out: CategoryProfile[] = []
  for (const key of keys) {
    const xs = win.map((m) => stats.get(m)!.byCategory.get(key) ?? 0)
    const total = xs.reduce((a, b) => a + b, 0)
    if (total <= 0) continue
    const additional = win.reduce((n, m) => n + (stats.get(m)!.additionalByCategory.get(key) ?? 0), 0)
    const fixed = win.reduce((n, m) => n + (stats.get(m)!.fixedByCategory.get(key) ?? 0), 0)
    const name = [...(names.get(key) ?? new Map([[key, 1]])).entries()].sort((a, b) => b[1] - a[1])[0][0]
    const control = PROTECTED.test(name) ? 0 : additional / total >= 0.5 ? 1 : fixed / total >= 0.6 ? 0 : 0.5
    const B = median(xs)
    const lastYear = stats.get(shiftMonth(cur, -12))
    const seasonal = !!lastYear?.complete && (lastYear.byCategory.get(key) ?? 0) > B + 2 * 1.4826 * median(xs.map((x) => Math.abs(x - B)))
    out.push({ key, name, xs, counts: win.map((m) => stats.get(m)!.countByCategory.get(key) ?? 0), B, cv: robustCv(xs), control, seasonal })
  }
  return out
}

const smoothed = (k: number, n: number) => (k + 1) / (n + 2)
/** Risparmio minimo perché un obiettivo valga l'attenzione: 10 € o lo 0,5% delle entrate regolari. */
const minSaving = (incomeRef: number) => Math.max(1000, 0.005 * incomeRef)
const reliability = (n: number, cv: number) => Math.min(1, n / WINDOW) * (cv > 0.6 ? 0.6 / cv : 1)

/** Limite di spesa proposto per una categoria; null se non conviene o non è realistico. */
function capCandidate(p: CategoryProfile, incomeRef: number, money: (c: Cents) => string): Suggestion | null {
  const n = p.xs.length
  if (p.control === 0 || p.seasonal || p.B <= 0) return null
  if (p.xs.filter((x) => x > 0).length / n < 0.5) return null // spesa sporadica: meglio accantonare che limitare
  const raw = Math.min(0.95 * p.B, Math.max(0.8 * p.B, percentile(p.xs, 0.4)))
  let T = niceRound(raw)
  if (T > 0.95 * p.B) T = niceFloor(0.95 * p.B)
  if (T <= 0 || T >= p.B) return null
  const saving = Math.round(p.B - T)
  if (saving < minSaving(incomeRef)) return null
  const k = p.xs.filter((x) => x <= T).length
  const F = smoothed(k, n)
  if (F < 0.25) return null
  const score = (saving / incomeRef) * F * reliability(n, p.cv) * p.control
  return {
    id: `category-cap:${p.key}`,
    rule: { kind: 'category-cap', category: p.name, amount: T, origin: 'suggested', baseline: Math.round(p.B) },
    reasons: [
      `Negli ultimi ${months(n)} la spesa in ${p.name} è stata in mediana di ${money(Math.round(p.B))} al mese.`,
      `In ${k} ${k === 1 ? 'mese' : 'mesi'} su ${n} non ha superato ${money(T)}: è un livello già raggiunto.`,
      `Risparmio atteso: circa ${money(saving)} al mese (${money(saving * 12)} in un anno).`,
    ],
    saving,
    feasibility: F,
    score,
  }
}

/** Obiettivo di frequenza (numero di acquisti) per categorie aggiuntive con molti piccoli acquisti. */
function countCandidate(p: CategoryProfile, incomeRef: number, money: (c: Cents) => string): Suggestion | null {
  const n = p.counts.length
  const Bc = median(p.counts)
  if (p.control < 1 || p.seasonal || Bc < 4) return null
  const T = Math.max(Math.ceil(0.75 * Bc), Math.min(Math.floor(Bc) - 1, Math.round(percentile(p.counts, 0.4))))
  if (T >= Bc || T <= 0) return null
  const ticket = p.B / Bc
  const saving = Math.round((Bc - T) * ticket)
  if (saving < minSaving(incomeRef)) return null
  const k = p.counts.filter((c) => c <= T).length
  const F = smoothed(k, n)
  if (F < 0.25) return null
  const score = (saving / incomeRef) * F * reliability(n, robustCv(p.counts)) * p.control
  return {
    id: `category-count:${p.key}`,
    rule: { kind: 'category-count', category: p.name, amount: T, origin: 'suggested', baseline: Math.round(Bc) },
    reasons: [
      `In mediana ${Bc} acquisti al mese in ${p.name}, da circa ${money(Math.round(ticket))} l'uno.`,
      `In ${k} ${k === 1 ? 'mese' : 'mesi'} su ${n} sono stati al massimo ${T}. Contare gli acquisti è più facile che sommare gli importi.`,
      `Risparmio atteso: circa ${money(saving)} al mese.`,
    ],
    saving,
    feasibility: F,
    score,
  }
}

/** Punteggio di un obiettivo di categoria già attivo, con la sua soglia attuale (per decidere una sostituzione). */
function activeScore(rule: AutoRule, p: CategoryProfile | undefined, incomeRef: number, cur: MonthKey): number {
  const T = amountIn(rule, cur)
  if (!p || T === null) return 0
  const xs = rule.kind === 'category-count' ? p.counts : p.xs
  const B = median(xs)
  const saving = rule.kind === 'category-count' ? (B - T) * (p.B / (B || 1)) : B - T
  return (Math.max(0, saving) / incomeRef) * smoothed(xs.filter((x) => x <= T).length, xs.length) * reliability(xs.length, robustCv(xs)) * p.control
}

export function suggestGoals(input: SuggestInput): SuggestionResult {
  const { ds, today, goals, dismissed, money } = input
  const cur = monthOf(today)
  const stats = monthStats(ds, monthsNeeded(today, 12), today)
  const win = Array.from({ length: WINDOW }, (_, i) => shiftMonth(cur, i - WINDOW)).filter((m) => stats.get(m)?.complete && stats.get(m)?.hasData)
  const empty: SuggestionResult = { ready: false, suggestions: [], reviews: [], notes: [] }
  if (win.length < MIN_MONTHS) return { ...empty, reason: `Servono almeno ${MIN_MONTHS} mesi completi di movimenti (ora ${win.length}).` }

  const isDismissed = (id: string) => (dismissed[id] ?? '') >= cur
  const ms = win.map((m) => stats.get(m)!)
  // Entrate regolari: solo quelle ricorrenti (stipendio), così bonus e una tantum non gonfiano gli obiettivi.
  const incomeKeys = new Set(detectRecurringIncome(ds, win).map((r) => r.key))
  const baseByMonth = new Map<MonthKey, number>(win.map((m) => [m, 0]))
  for (const op of ds.operations) {
    const m = monthOf(op.date)
    if (!baseByMonth.has(m) || !isIncome(op) || !incomeKeys.has(recurringKey(op))) continue
    baseByMonth.set(m, baseByMonth.get(m)! + (toBase(ds, op.amount, op.currency) ?? 0))
  }
  const baseSeries = [...baseByMonth.values()]
  const baseIncome = incomeKeys.size ? median(baseSeries) : percentile(ms.map((s) => s.income), 0.25)
  const incomeRef = baseIncome > 0 ? baseIncome : Math.max(1, median(ms.map((s) => s.expenses)))
  const profs = profiles(ds, stats, win, cur)
  const byKey = new Map(profs.map((p) => [p.key, p]))

  const active = goals.filter((g) => g.status === 'active' && g.auto)
  // Il fondo di emergenza, gli obiettivi consolidati e quelli di benessere non occupano posti tra quelli finanziari.
  const counted = active.filter((g) => g.auto!.kind !== 'liquidity-target' && g.auto!.kind !== 'habit' && !g.auto!.graduated)
  const coveredCats = new Set(active.map((g) => ruleCategory(g.auto!)).filter((c): c is string => !!c).map(catKey))
  const hasSaving = active.some((g) => isSavingRule(g.auto!) || g.auto!.kind === 'spending-cap')
  const hasCount = active.some((g) => g.auto!.kind === 'category-count')
  const hasFund = goals.some((g) => g.status !== 'done' && g.auto?.kind === 'liquidity-target')

  // ---- Candidati di categoria ----
  const candidates: Suggestion[] = []
  for (const p of profs) {
    if (coveredCats.has(p.key)) continue
    for (const c of [capCandidate(p, incomeRef, money), countCandidate(p, incomeRef, money)]) if (c && !isDismissed(c.id)) candidates.push(c)
  }
  candidates.sort((a, b) => b.score - a.score)

  const slots = MAX_ACTIVE - counted.length
  const anchorPossible = !hasSaving && baseIncome > 0 && slots > 0 && !isDismissed('save-rate')
  const catSlots = Math.max(0, slots - (anchorPossible ? 1 : 0))
  const picked: Suggestion[] = []
  const usedCats = new Set<string>()
  let countUsed = hasCount
  for (const c of candidates) {
    if (picked.length >= catSlots) break
    const k = catKey(ruleCategory(c.rule)!)
    if (usedCats.has(k)) continue
    if (c.rule.kind === 'category-count' && countUsed) continue
    picked.push(c)
    usedCats.add(k)
    if (c.rule.kind === 'category-count') countUsed = true
  }

  // Nessun posto libero: un candidato nettamente migliore (+25%) può sostituire il più debole tra quelli proposti dall'app.
  if (slots <= 0 && candidates.length) {
    const weakest = counted
      .filter((g) => g.auto!.origin === 'suggested' && (g.auto!.kind === 'category-cap' || g.auto!.kind === 'category-count'))
      .map((g) => ({ g, score: activeScore(g.auto!, byKey.get(catKey(ruleCategory(g.auto!)!)), incomeRef, cur) }))
      .sort((a, b) => a.score - b.score)[0]
    const best = candidates.find((c) => c.rule.kind !== 'category-count' || !hasCount || weakest?.g.auto!.kind === 'category-count')
    if (weakest && best && best.score >= 1.25 * weakest.score) {
      picked.push({ ...best, replaces: weakest.g.id, reasons: [...best.reasons, `Libererebbe più risparmio di «${weakest.g.title}», che verrebbe messo in pausa.`] })
    }
  }

  // ---- Risparmio: coerente con le categorie, con i traguardi e con gli aumenti di entrate ----
  const out: Suggestion[] = []
  const notes: string[] = []
  const rates = ms.filter((s) => s.income > 0).map((s) => s.savings / s.income)
  if (anchorPossible && rates.length >= MIN_MONTHS) {
    const SRb = median(rates)
    const activeCatSaving = active.reduce((n, g) => {
      const r = g.auto!
      if (r.kind !== 'category-cap' || r.baseline === undefined) return n
      return n + Math.max(0, r.baseline - (amountIn(r, cur) ?? r.baseline))
    }, 0)
    const catSaving = picked.filter((c) => !c.replaces).reduce((n, c) => n + c.saving, 0) + activeCatSaving
    // Entrate regolari in crescita: metà dell'aumento va al risparmio («Save More Tomorrow»).
    const older = median(baseSeries.slice(0, Math.floor(baseSeries.length / 2)))
    const recent = median(baseSeries.slice(-Math.ceil(baseSeries.length / 2)))
    const raise = incomeKeys.size && baseSeries.length >= 4 && older > 0 && recent > older * 1.03 ? (0.5 * (recent - older)) / baseIncome : 0
    // Traguardo con data: contributo mensile necessario.
    const fund = goals.find((g) => g.status === 'active' && g.auto?.kind === 'liquidity-target' && g.targetDate)
    let floor = -Infinity
    if (fund?.targetDate) {
      const liquidity = stats.get(cur)?.liquidity ?? 0
      const left = Math.max(1, (Number(fund.targetDate.slice(0, 4)) - Number(cur.slice(0, 4))) * 12 + Number(fund.targetDate.slice(5, 7)) - Number(cur.slice(5, 7)))
      const need = Math.max(0, (ruleAmount(fund.auto!) ?? 0) - liquidity) / left
      floor = need / baseIncome
    }
    const desired = Math.max(percentile(rates, 0.6), SRb + catSaving / baseIncome + raise, floor)
    // Tetto: al massimo +10 punti e non oltre il 75° percentile (un livello già raggiunto in circa un mese su quattro).
    const hi = Math.min(SRb + 0.1, Math.max(SRb + 0.01, percentile(rates, 0.75)))
    const target = SRb < 0 ? 0 : Math.max(Math.floor(Math.min(hi, Math.max(desired, SRb + 0.01)) * 100), 0)
    const k = rates.filter((r) => r * 100 >= target).length
    const reasons = [
      SRb < 0
        ? `Negli ultimi ${months(rates.length)} le spese hanno superato le entrate (risparmio tipico ${pctText(SRb)}): il primo passo è chiudere il mese in pari.`
        : `Risparmio tipico: ${pctText(SRb)} delle entrate (entrate regolari: ${money(Math.round(baseIncome))} al mese).`,
    ]
    if (catSaving > 0 && SRb >= 0) reasons.push(`L'obiettivo somma i circa ${money(Math.round(catSaving))} al mese attesi dai limiti di categoria.`)
    if (raise > 0) reasons.push('Le entrate sono cresciute: metà dell\'aumento va al risparmio, il resto resta disponibile.')
    if (floor > -Infinity && floor > SRb) reasons.push(`Serve a raggiungere «${fund!.title}» entro la data scelta.`)
    if (floor > hi) notes.push(`Il traguardo «${fund!.title}» richiede più di quanto sia realistico risparmiare ogni mese: valuta di spostarne la data.`)
    reasons.push(`In ${k} ${k === 1 ? 'mese' : 'mesi'} su ${rates.length} il tasso è stato almeno del ${target}%.`)
    out.push({
      id: 'save-rate',
      rule: { kind: 'save-rate', amount: target, origin: 'suggested', baseline: Math.round(SRb * 100) },
      reasons,
      saving: Math.max(0, Math.round((target / 100 - SRb) * baseIncome)),
      feasibility: smoothed(k, rates.length),
      score: Infinity,
    })
  }
  out.push(...picked)

  // ---- Fondo di emergenza (traguardo, fuori dal limite dei 3) ----
  const necessary = median(ms.map((s) => s.necessary))
  const liquidity = stats.get(cur)?.liquidity ?? 0
  if (!hasFund && necessary > 0 && liquidity < 3 * necessary && !isDismissed('liquidity-target')) {
    const amount = niceCeil(3 * necessary)
    out.push({
      id: 'liquidity-target',
      rule: { kind: 'liquidity-target', amount, origin: 'suggested', baseline: Math.round(necessary) },
      reasons: [
        `La liquidità attuale (${money(liquidity)}) copre ${(Math.max(0, liquidity) / necessary).toFixed(1).replace('.', ',')} mesi di spese necessarie (${money(Math.round(necessary))} al mese).`,
        'Una riserva di almeno 3 mesi copre gli imprevisti senza vendere investimenti. Aggiungi una data per farla entrare nell\'obiettivo di risparmio.',
      ],
      saving: 0,
      feasibility: 1,
      score: 0,
    })
  }

  // ---- Piani di accumulo oltre il risparmio tipico ----
  const plans = input.plansMonthly ?? 0
  const typicalSaving = median(ms.map((s) => s.savings))
  if (plans > 0 && typicalSaving < plans) {
    notes.push(`I piani di accumulo richiedono circa ${money(plans)} al mese, ma il risparmio tipico è di ${money(Math.round(typicalSaving))}: la differenza esce dalla liquidità.`)
  }

  return { ready: true, suggestions: out, reviews: reviewGoals(active, stats, today, profs, ms, isDismissed), notes }
}

// ---- Revisione a fine mese ----------------------------------------------------------

function reviewGoals(
  active: Goal[],
  stats: Map<MonthKey, MonthStats>,
  today: string,
  profs: CategoryProfile[],
  ms: MonthStats[],
  isDismissed: (id: string) => boolean,
): Review[] {
  const cur = monthOf(today)
  const last = shiftMonth(cur, -1)
  const byKey = new Map(profs.map((p) => [p.key, p]))
  const out: Review[] = []
  for (const g of active) {
    const r = g.auto!
    if (r.graduated) continue
    if (!['category-cap', 'category-count', 'spending-cap', 'save-min', 'save-rate'].includes(r.kind)) continue
    const T = amountIn(r, cur)
    if (T === null) continue
    const id = `${g.id}:${last}`
    if (isDismissed(id)) continue
    const since = g.createdAt ? g.createdAt.slice(0, 7) : undefined
    const revFrom = r.revisions?.at(-1)?.from ?? since ?? '0000-00'
    const e = evaluateRule(r, stats, today, { since })
    const recent = e.history.filter((h) => h.month >= revFrom && h.status !== 'no-data').slice(-2)
    if (recent.length < 2 || recent[1].month !== last) continue
    const spending = r.kind === 'category-cap' || r.kind === 'category-count' || r.kind === 'spending-cap'
    const margin = (h: (typeof recent)[number]) =>
      h.status === 'met' && h.target !== null && (spending ? h.value <= 0.9 * h.target : r.kind === 'save-rate' ? h.value >= h.target + 200 : h.value >= 1.1 * h.target)
    const p = 'category' in r ? byKey.get(catKey(r.category)) : undefined
    // Abitudine attuale nell'unità della regola.
    const habit =
      r.kind === 'category-cap' ? p?.B ?? null
        : r.kind === 'category-count' ? (p ? median(p.counts) : null)
          : r.kind === 'spending-cap' ? median(ms.map((s) => s.expenses))
            : r.kind === 'save-min' ? median(ms.map((s) => s.savings))
              : median(ms.filter((s) => s.income > 0).map((s) => (s.savings / s.income) * 100))

    if (recent.every(margin)) {
      let to: number
      let floorReached: boolean
      if (r.kind === 'category-count') {
        to = T - 1
        floorReached = to < Math.ceil(0.7 * (r.baseline ?? T))
      } else if (spending) {
        const p40 = r.kind === 'category-cap' ? (p ? percentile(p.xs, 0.4) : 0) : percentile(ms.map((s) => s.expenses), 0.4)
        to = niceFloor(Math.max(p40, 0.95 * T))
        if (to >= T) to = T - niceStep(T)
        floorReached = to < 0.7 * (r.baseline ?? T)
      } else if (r.kind === 'save-rate') {
        to = T + 1
        floorReached = r.baseline !== undefined && to > r.baseline + 10
      } else {
        to = niceCeil(1.05 * T)
        if (to <= T) to = T + niceStep(T)
        floorReached = false
      }
      out.push(
        floorReached || to <= 0
          ? { id, goalId: g.id, action: 'graduate', from: T, to: T, reason: 'Rispettato con margine per 2 mesi e già lontano dall\'abitudine di partenza: diventa un budget silenzioso (avviso solo se sforato) e libera un posto per un nuovo obiettivo.' }
          : { id, goalId: g.id, action: 'tighten', from: T, to, reason: 'Rispettato con margine negli ultimi 2 mesi: un piccolo passo in più.' },
      )
    } else if (recent.every((h) => h.status === 'missed') && habit !== null) {
      let to: number
      if (r.kind === 'category-count') to = Math.max(T + 1, Math.ceil((T + habit) / 2))
      else if (r.kind === 'save-rate') to = Math.max(0, Math.min(T - 1, Math.floor((T + habit) / 2)))
      else if (spending) to = Math.max(T + niceStep(T), niceRound((T + habit) / 2))
      else to = Math.max(niceStep(T), Math.min(T - niceStep(T), niceRound((T + habit) / 2)))
      if (to !== T) out.push({ id, goalId: g.id, action: 'loosen', from: T, to, reason: 'Non rispettato negli ultimi 2 mesi: meglio una soglia raggiungibile, a metà strada dalle abitudini attuali, che un obiettivo che si smette di guardare.' })
    }
  }
  return out
}

/** Regola aggiornata da una revisione accettata (la nuova soglia vale dal mese in corso, lo storico resta). */
export function applyReview(rule: AutoRule, review: Review, cur: MonthKey, since: MonthKey): AutoRule {
  if (review.action === 'graduate') return { ...rule, graduated: true }
  if (ruleAmount(rule) === null) return rule
  return reviseRule(rule, { ...rule, amount: review.to } as AutoRule, cur, since)
}
