import { computed, type ComputedRef, type Ref } from 'vue'
import { endOfMonth, startOfMonth, type IsoDay } from '@/core/utils/dates'
import { isEvent, type Occurrence } from '../domain/recurrence'
import type { GoogleEvent } from '../domain/gcal'
import { useAgendaStore } from '../store/agendaStore'
import { useGoogleStore } from '../store/googleStore'
import { useHabitsStore } from '@/modules/habits/store'
import { isDueOn, type Habit } from '@/modules/habits/domain'

/** Impegni di un giorno: task, eventi, eventi degli altri calendari Google e abitudini previste (o già fatte). */
export interface DayAgenda {
  tasks: ComputedRef<Occurrence[]>
  events: ComputedRef<Occurrence[]>
  gEvents: ComputedRef<GoogleEvent[]>
  /** Task ancora da fare. */
  tasksOpen: ComputedRef<number>
  habits: ComputedRef<Habit[]>
  habitsDone: ComputedRef<number>
  /** Righe in tutto (eventi Google, eventi, task). */
  count: ComputedRef<number>
}

export function useDayAgenda(date: Ref<IsoDay>): DayAgenda {
  const agenda = useAgendaStore()
  const google = useGoogleStore()
  const habitsStore = useHabitsStore()

  const occurrences = computed(() => agenda.occurrences(date.value, date.value))
  const tasks = computed(() => occurrences.value.filter((o) => !isEvent(o.commitment)))
  const events = computed(() => occurrences.value.filter((o) => isEvent(o.commitment)))
  /** Eventi degli altri calendari Google (sola lettura): si legge tutto il mese del giorno, così scorrendo i giorni sono già pronti. */
  google.useRange(() => [startOfMonth(date.value), endOfMonth(date.value)] as const)
  const gEvents = computed(() => google.eventsOn(date.value))
  const tasksOpen = computed(() => tasks.value.filter((o) => o.status !== 'done').length)
  const habits = computed(() => habitsStore.habits.filter((h) => isDueOn(h, habitsStore.doneSet(h.id), date.value) || habitsStore.isDone(h.id, date.value)))
  const habitsDone = computed(() => habits.value.filter((h) => habitsStore.isDone(h.id, date.value)).length)
  const count = computed(() => tasks.value.length + events.value.length + gEvents.value.length)

  return { tasks, events, gEvents, tasksOpen, habits, habitsDone, count }
}
