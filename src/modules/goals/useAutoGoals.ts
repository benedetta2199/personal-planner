/**
 * Valutazione e suggerimenti degli obiettivi automatici, condivisi da Obiettivi e Home:
 * finanze (mese per mese, sui movimenti) e benessere (settimana per settimana, sulle pagine del giorno).
 */
import { computed, type Ref } from 'vue'
import { startOfWeek, todayDay } from '@/core/utils/dates'
import { formatMoney } from '@/core/utils/format'
import { persistedState } from '@/core/utils/persisted'
import { useFinanceStore } from '@/modules/finance/store/financeStore'
import { useLedgerStore } from '@/modules/finance/store/ledgerStore'
import { useDayStore } from '@/modules/agenda/store/dayStore'
import { pulledModules } from '@/core/db/tableSync'
import { db } from '@/core/db/supabase'
import { monthlyEquivalent } from '@/modules/finance/domain/plans'
import { shiftMonth } from '@/modules/finance/domain/periods'
import type { Cents } from '@/modules/finance/domain/types'
import { evaluateRule, formatRuleValue, monthStats, monthsNeeded, ruleTitle, type AutoRule, type RuleEvaluation } from './autoRules'
import { goalProgress, type Goal } from './domain'
import { useGoalsStore } from './store'
import { applyReview, SNOOZE_MONTHS, suggestGoals, type Review, type Suggestion, type SuggestionResult } from './suggest'
import { evaluateHabit, METRICS, suggestHabits } from './wellbeing'

interface SuggestionPrefs {
  /** Suggerimenti e revisioni scartati: chiave → ultimo mese di pausa (compreso). */
  dismissed: Record<string, string>
}
/** Preferenze dei suggerimenti in questo browser (create alla prima richiesta, condivise). */
let prefs: { state: Ref<SuggestionPrefs> } | null = null
const usePrefs = () => (prefs ??= persistedState<SuggestionPrefs>('gp.goals.suggestions.v1', () => ({ dismissed: {} })))

const monthOfGoal = (g: Goal) => (g.createdAt ? g.createdAt.slice(0, 7) : undefined)

export function useAutoGoals() {
  const goals = useGoalsStore()
  const finance = useFinanceStore()
  const ledger = useLedgerStore()
  const day = useDayStore()
  const today = todayDay()
  const cur = today.slice(0, 7)

  /** Dati mensili (13 mesi chiusi + quello in corso) calcolati una volta per valutazioni e suggerimenti. */
  const stats = computed(() => monthStats(finance.dataset, monthsNeeded(today, 12), today))
  const evaluations = computed(() => {
    const out = new Map<string, RuleEvaluation>()
    for (const g of goals.goals) {
      if (!g.auto) continue
      out.set(g.id, g.auto.kind === 'habit' ? evaluateHabit(g.auto, day.get, today, g.createdAt?.slice(0, 10)) : evaluateRule(g.auto, stats.value, today, { since: monthOfGoal(g) }))
    }
    return out
  })

  const evaluationOf = (g: Goal) => evaluations.value.get(g.id) ?? null
  const progressOf = (g: Goal) => goalProgress(g, evaluationOf(g)?.progress)
  const money = (c: Cents) => formatMoney(c, finance.baseCurrency).replace(/[.,]00(?=\D*$)/, '')
  const format = (rule: AutoRule, v: number) => formatRuleValue(rule, v, money)
  /** Le pagine del giorno non sono ancora arrivate dal database. */
  const dayLoading = computed(() => !!db && !pulledModules.value.includes('journal'))
  /** Dati non ancora caricati: movimenti per le finanze, pagine del giorno per il benessere. */
  const loadingOf = (g: Goal) => (g.auto?.kind === 'habit' ? dayLoading.value : finance.loading)
  const loading = computed(() => finance.loading)

  /** Categorie di spesa (necessarie e aggiuntive) presenti nei movimenti. */
  const categories = computed(() =>
    [...new Set(finance.operations.filter((o) => o.kind === 'expense' && o.expenseType !== 'investment').map((o) => o.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'it')),
  )

  // ---- Suggerimenti e revisioni ----
  const plansMonthly = computed(() => (ledger.state.plans ?? []).filter((p) => p.active).reduce((n, p) => n + monthlyEquivalent(p), 0))
  const suggestions = computed<SuggestionResult>(() => {
    const dismissed = usePrefs().state.value.dismissed
    const fin: SuggestionResult = finance.loading || !finance.hasData
      ? { ready: false, suggestions: [], reviews: [], notes: [] }
      : suggestGoals({ ds: finance.dataset, today, goals: goals.goals, dismissed, money, plansMonthly: plansMonthly.value })
    if (dayLoading.value) return fin
    const well = suggestHabits({ get: day.get, today, goals: goals.goals, dismissed })
    return {
      ready: fin.ready || well.suggestions.length > 0 || well.reviews.length > 0,
      suggestions: [...fin.suggestions, ...well.suggestions],
      reviews: [...fin.reviews, ...well.reviews],
      notes: fin.ready ? fin.notes : [],
    }
  })

  const snooze = (id: string, months = SNOOZE_MONTHS) => (usePrefs().state.value.dismissed[id] = shiftMonth(cur, months - 1))

  /** Attiva un suggerimento; se ne sostituisce un altro, quello va in pausa. */
  function accept(s: Suggestion): Goal {
    if (s.replaces) goals.setStatus(s.replaces, 'paused')
    const area = s.rule.kind === 'habit' ? METRICS[s.rule.metric].area : 'finanze'
    return goals.add({ title: ruleTitle(s.rule, money), area, auto: s.rule, why: s.reasons[0], milestones: [], manualProgress: 0, targetDate: null })
  }
  const dismiss = (s: Suggestion) => snooze(s.id)

  function applyRev(r: Review) {
    const g = goals.byId(r.goalId)
    if (!g?.auto) return
    // Benessere: soglie per settimana (lunedì); finanze: per mese.
    const habit = g.auto.kind === 'habit'
    const period = habit ? startOfWeek(today) : cur
    const since = habit ? startOfWeek(g.createdAt?.slice(0, 10) || today) : monthOfGoal(g) ?? cur
    const next = applyReview(g.auto, r, period, since)
    // Il titolo segue la nuova soglia solo se era quello proposto dalla regola.
    goals.setAuto(g.id, next, g.title === ruleTitle(g.auto, money) ? ruleTitle(next, money) : undefined)
  }
  /** «Mantieni»: la revisione di questo mese non si ripropone. */
  const keep = (r: Review) => (usePrefs().state.value.dismissed[r.id] = r.until ?? cur)

  return {
    evaluationOf, progressOf, money, format, loading, loadingOf, categories, baseCurrency: computed(() => finance.baseCurrency),
    suggestions, accept, dismiss, applyReview: applyRev, keep,
  }
}
