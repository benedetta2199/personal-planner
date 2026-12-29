import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { currentPrimaryAction, type PrimaryAction } from '@/core/ui/primaryAction'
import { useAgendaStore } from '@/modules/agenda/store/agendaStore'

/**
 * Azione «Aggiungi» della pagina corrente: quella dichiarata dalla vista o, dove non ce n'è una (es. Home),
 * l'inserimento rapido in tutti i moduli. La usano il «+» della barra mobile e il tasto N.
 */
export function usePageAddAction() {
  const route = useRoute()
  const router = useRouter()

  const go = (name: string) => () => void router.push({ name, query: { nuovo: '1' } })
  function agendaNew(kind: 'task' | 'event') {
    return () => {
      if (!String(route.name ?? '').startsWith('agenda-')) void router.push({ name: kind === 'event' ? 'agenda-calendar' : 'agenda-today' })
      // Lo store si prende qui: il composable gira anche nella pagina di accesso, prima che l'agenda serva.
      useAgendaStore().openEditor({ kind })
    }
  }
  const quickAdd: PrimaryAction = {
    label: 'Aggiungi',
    menu: [
      { label: 'Spesa o entrata', icon: 'wallet', key: 's', run: go('finance-month') },
      { label: 'Task', icon: 'checkCircle', key: 't', run: agendaNew('task') },
      { label: 'Evento', icon: 'calendar', key: 'e', run: agendaNew('event') },
      { label: 'Obiettivo', icon: 'target', key: 'o', run: go('goals') },
      { label: 'Abitudine', icon: 'repeat', key: 'a', run: go('habits') },
      { label: 'Diario e benessere di oggi', icon: 'book', key: 'd', run: go('agenda-today') },
    ],
  }
  return computed<PrimaryAction>(() => currentPrimaryAction.value ?? quickAdd)
}
