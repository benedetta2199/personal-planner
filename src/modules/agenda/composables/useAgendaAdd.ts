import { computed, onBeforeUnmount, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { PrimaryMenuItem } from '@/core/ui/primaryAction'
import type { IsoDay } from '@/core/utils/dates'
import { useAgendaStore } from '../store/agendaStore'

/**
 * Azioni di inserimento dell'agenda, uguali ovunque: «+ Aggiungi» nell'intestazione, «+» della barra mobile e tasto N.
 * Task ed eventi nascono nel giorno su cui è concentrata la vista (quello mostrato in «Oggi», quello scelto nel calendario).
 */
export function useAgendaAdd() {
  const store = useAgendaStore()
  const route = useRoute()
  const router = useRouter()
  const day = () => store.focusDay
  const go = (name: string, query: Record<string, string> = {}) => () => void router.push({ name, query: { ...query, nuovo: '1' } })

  const items = computed<PrimaryMenuItem[]>(() => [
    { label: 'Task', icon: 'checkCircle', key: 't', run: () => store.openEditor({ kind: 'task', date: day() }) },
    { label: 'Evento', icon: 'calendar', key: 'e', run: () => store.openEditor({ kind: 'event', date: day() }) },
    { label: 'Diario e benessere', icon: 'book', key: 'd', run: go('agenda-today', day() && day() !== store.today ? { giorno: day()! } : {}) },
    { label: 'Obiettivo', icon: 'target', key: 'o', run: go('goals') },
    { label: 'Abitudine', icon: 'repeat', key: 'a', run: go('habits') },
    { label: 'Scadenza da un modello', icon: 'bell', key: 'm', run: go('agenda-commitments') },
  ])
  /** Azione del pulsante principale: quella della pagina (Obiettivi, Abitudini), altrimenti un nuovo task. */
  const main = computed(() => {
    const [task, , , goal, habit] = items.value
    if (route.name === 'goals') return { ...goal, label: 'Nuovo obiettivo' }
    if (route.name === 'habits') return { ...habit, label: 'Nuova abitudine' }
    return { ...task, label: 'Nuovo task' }
  })
  return { items, main }
}

/** La vista dichiara su quale giorno è concentrata (vedi `focusDay` nello store); uscendo dalla vista torna a oggi. */
export function useAgendaFocusDay(get: () => IsoDay) {
  const store = useAgendaStore()
  watch(get, (d) => (store.focusDay = d), { immediate: true })
  onBeforeUnmount(() => (store.focusDay = null))
}
