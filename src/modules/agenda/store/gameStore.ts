import { defineStore } from 'pinia'
import { computed } from 'vue'
import { persistedState } from '@/core/utils/persisted'
import { addDaysTo, dayRange, type IsoDay } from '@/core/utils/dates'
import { useHabitsStore } from '@/modules/habits/store'
import { useGoalsStore } from '@/modules/goals/store'
import { badgeProgress, computeGame, currentStreak, levelOf, scoreDay, unlockedIds, type DayScore } from '../domain/gamification'
import { useAgendaStore } from './agendaStore'
import { useDayStore } from './dayStore'

interface SeenData {
  version: 1
  /** Ultimo livello e medaglie già festeggiati su questo dispositivo (null = mai aperto). */
  level: number | null
  badges: string[]
}

/** Punti, livello, serie, missioni e medaglie: tutto ricavato dai dati dell'agenda. */
export const useGameStore = defineStore('game', () => {
  const agenda = useAgendaStore()
  const daysStore = useDayStore()
  const habits = useHabitsStore()
  const goals = useGoalsStore()

  const game = computed(() =>
    computeGame({
      entries: daysStore.state.entries,
      taskDays: agenda.state.completions.map((c) => c.doneOn),
      habitDays: Object.values(habits.state.log).flat(),
      goalsReached: goals.state.goals.filter((g) => g.status === 'done').length,
      milestonesDone: goals.state.goals.reduce((n, g) => n + g.milestones.filter((m) => m.done).length, 0),
    }),
  )

  const totalXp = computed(() => game.value.totalXp)
  const level = computed(() => levelOf(totalXp.value))
  const streak = computed(() => currentStreak(game.value.days, agenda.today))
  const stats = computed(() => game.value.stats)
  const badges = computed(() => badgeProgress(game.value.stats))
  const unlocked = computed(() => unlockedIds(badges.value))

  /** Punteggio di un giorno (anche senza attività). */
  const dayScore = (d: IsoDay): DayScore => game.value.days.get(d) ?? scoreDay(d, null, { tasks: 0, habits: 0 })
  const today = computed(() => dayScore(agenda.today))
  /** Ultimi `n` giorni, dal più vecchio a oggi. */
  const history = (n: number) => dayRange(addDaysTo(agenda.today, 1 - n), agenda.today).map(dayScore)

  // ---- Festeggiamenti -------------------------------------------------------------
  const { state: seen } = persistedState<SeenData>('gp.game.seen.v1', () => ({ version: 1, level: null, badges: [] }))
  /** Prima apertura: si parte dallo stato attuale senza festeggiare tutto il passato. */
  if (seen.value.level === null) seen.value = { version: 1, level: level.value.level, badges: unlocked.value }
  const pendingLevel = computed(() => (level.value.level > (seen.value.level ?? 0) ? level.value : null))
  const pendingBadges = computed(() => {
    const known = new Set(seen.value.badges)
    return unlocked.value.filter((id) => !known.has(id))
  })
  function markSeen() {
    seen.value = { version: 1, level: Math.max(level.value.level, seen.value.level ?? 0), badges: [...new Set([...seen.value.badges, ...unlocked.value])] }
  }

  return { totalXp, level, streak, stats, badges, unlocked, dayScore, today, history, pendingLevel, pendingBadges, markSeen }
})
