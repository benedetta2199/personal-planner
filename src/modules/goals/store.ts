import { defineStore } from 'pinia'
import { computed } from 'vue'
import { uid } from '@/core/utils/persisted'
import { syncedState } from '@/core/db/tableSync'
import type { IsoDay } from '@/core/utils/dates'
import type { Goal, GoalStatus, Milestone } from './domain'
import { goalsSync } from './sync'
import type { AutoRule } from './autoRules'

export type GoalDraft = Pick<Goal, 'title' | 'area' | 'why' | 'description' | 'link' | 'targetDate' | 'manualProgress' | 'auto'> & { milestones: Omit<Milestone, 'id'>[] | Milestone[] }

export const useGoalsStore = defineStore('goals', () => {
  /** Salvati nel database (tabelle goals e goal_milestones), con una copia compressa nel browser. */
  const { state, saveFailed } = syncedState(goalsSync)
  const goals = computed(() => state.value.goals)
  const byId = (id: string) => state.value.goals.find((g) => g.id === id)

  const withIds = (ms: GoalDraft['milestones']): Milestone[] => ms.map((m) => ({ ...m, id: 'id' in m && m.id ? m.id : uid() }))

  function add(d: GoalDraft): Goal {
    const g: Goal = { ...d, milestones: withIds(d.milestones), id: uid(), status: 'active', createdAt: new Date().toISOString(), completedAt: null }
    state.value.goals.push(g)
    return g
  }
  function update(id: string, d: GoalDraft) {
    const g = byId(id)
    if (g) Object.assign(g, { ...d, milestones: withIds(d.milestones) })
  }
  /** Elimina l'obiettivo; restituisce la funzione che lo rimette com'era («Annulla»). */
  function remove(id: string): () => void {
    const at = state.value.goals.findIndex((g) => g.id === id)
    if (at < 0) return () => {}
    const removed = state.value.goals[at]
    state.value.goals = state.value.goals.filter((g) => g.id !== id)
    return () => {
      if (!byId(id)) state.value.goals.splice(Math.min(at, state.value.goals.length), 0, removed)
    }
  }
  function setStatus(id: string, status: GoalStatus) {
    const g = byId(id)
    if (!g) return
    g.status = status
    g.completedAt = status === 'done' ? new Date().toISOString() : null
  }
  /** Sostituisce la regola di un obiettivo automatico (revisione di fine mese) e, se indicato, il titolo. */
  function setAuto(id: string, auto: AutoRule, title?: string) {
    const g = byId(id)
    if (!g?.auto) return
    g.auto = auto
    if (title) g.title = title
  }
  function toggleMilestone(goalId: string, milestoneId: string) {
    const m = byId(goalId)?.milestones.find((x) => x.id === milestoneId)
    if (m) m.done = !m.done
  }
  function addMilestone(goalId: string, title: string, due: IsoDay | null = null) {
    byId(goalId)?.milestones.push({ id: uid(), title, due, done: false })
  }

  /** Scadenze di obiettivi e tappe (non completati) tra due date, per il calendario. */
  function datedItems(from: IsoDay, to: IsoDay) {
    const out: { date: IsoDay; title: string; goal: Goal; kind: 'goal' | 'milestone'; done: boolean }[] = []
    for (const g of state.value.goals) {
      if (g.status === 'paused') continue
      if (g.targetDate && g.targetDate >= from && g.targetDate <= to) out.push({ date: g.targetDate, title: g.title, goal: g, kind: 'goal', done: g.status === 'done' })
      for (const m of g.milestones) if (m.due && m.due >= from && m.due <= to) out.push({ date: m.due, title: m.title, goal: g, kind: 'milestone', done: m.done })
    }
    return out.sort((a, b) => a.date.localeCompare(b.date))
  }

  return { state, saveFailed, goals, byId, add, update, remove, setStatus, setAuto, toggleMilestone, addMilestone, datedItems }
})
