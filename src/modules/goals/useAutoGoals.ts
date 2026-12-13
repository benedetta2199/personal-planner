/** Valutazione degli obiettivi automatici sui movimenti delle Finanze, condivisa da Obiettivi e Home. */
import { computed } from 'vue'
import { todayDay } from '@/core/utils/dates'
import { formatMoney } from '@/core/utils/format'
import { useFinanceStore } from '@/modules/finance/store/financeStore'
import type { Cents } from '@/modules/finance/domain/types'
import { evaluateRule, monthStats, monthsNeeded, type RuleEvaluation } from './autoRules'
import { goalProgress, type Goal } from './domain'
import { useGoalsStore } from './store'

export function useAutoGoals() {
  const goals = useGoalsStore()
  const finance = useFinanceStore()
  const today = todayDay()

  const hasAuto = computed(() => goals.goals.some((g) => g.auto))
  /** Dati mensili calcolati una volta sola per tutti gli obiettivi automatici. */
  const stats = computed(() => (hasAuto.value ? monthStats(finance.dataset, monthsNeeded(today)) : new Map()))
  const evaluations = computed(() => {
    const out = new Map<string, RuleEvaluation>()
    for (const g of goals.goals) if (g.auto) out.set(g.id, evaluateRule(g.auto, stats.value, today))
    return out
  })

  const evaluationOf = (g: Goal) => evaluations.value.get(g.id) ?? null
  const progressOf = (g: Goal) => goalProgress(g, evaluationOf(g)?.progress)
  const money = (c: Cents) => formatMoney(c, finance.baseCurrency).replace(/[.,]00(?=\D*$)/, '')
  /** Le Finanze non hanno ancora caricato i movimenti. */
  const loading = computed(() => finance.loading)

  /** Categorie di spesa (necessarie e aggiuntive) presenti nei movimenti. */
  const categories = computed(() =>
    [...new Set(finance.operations.filter((o) => o.kind === 'expense' && o.expenseType !== 'investment').map((o) => o.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'it')),
  )

  return { evaluationOf, progressOf, money, loading, categories, baseCurrency: computed(() => finance.baseCurrency) }
}
