import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { PrimaryMenuItem } from '@/core/ui/primaryAction'
import { useAgendaStore } from '../store/agendaStore'

/**
 * Azioni di inserimento dell'agenda, uguali ovunque: pulsante «+ Aggiungi» nell'intestazione e «+» della barra mobile.
 * Task ed eventi si creano nel giorno aperto in «Oggi» (se si sta guardando un altro giorno).
 */
export function useAgendaAdd() {
  const store = useAgendaStore()
  const route = useRoute()
  const router = useRouter()
  const day = () => (route.name === 'agenda-today' && typeof route.query.giorno === 'string' ? route.query.giorno : null)
  const go = (name: string, query: Record<string, string> = {}) => () => void router.push({ name, query: { ...query, nuovo: '1' } })

  const items = computed<PrimaryMenuItem[]>(() => [
    { label: 'Task', icon: 'checkCircle', run: () => store.openEditor({ kind: 'task', date: day() }) },
    { label: 'Evento', icon: 'calendar', run: () => store.openEditor({ kind: 'event', date: day() }) },
    { label: 'Diario e benessere', icon: 'book', run: go('agenda-today', day() ? { giorno: day()! } : {}) },
    { label: 'Obiettivo', icon: 'target', run: go('goals') },
    { label: 'Abitudine', icon: 'repeat', run: go('habits') },
    { label: 'Scadenza da un modello', icon: 'bell', run: () => void router.push({ name: 'agenda-commitments' }) },
  ])
  return { items }
}
