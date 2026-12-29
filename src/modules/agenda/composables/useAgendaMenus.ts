import { useRoute, useRouter } from 'vue-router'
import { SEPARATOR, type MenuEntries } from '@/core/ui/contextMenu'
import { toast } from '@/core/ui/toast'
import { addDaysTo, daysBetween, fmtLongDay, type IsoDay } from '@/core/utils/dates'
import { safeUrl } from '@/core/utils/url'
import { isEvent, type Commitment, type Occurrence } from '../domain/recurrence'
import type { GoogleEvent } from '../domain/gcal'
import { useAgendaStore } from '../store/agendaStore'

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/**
 * Voci dei menu contestuali dell'agenda (tasto destro o pressione prolungata): un giorno, un task o un evento,
 * un evento di Google Calendar. Le stesse azioni che altrimenti richiedono di aprire la finestra di modifica.
 */
export function useAgendaMenus() {
  const store = useAgendaStore()
  const route = useRoute()
  const router = useRouter()

  /** La finestra di modifica è nel layout dell'agenda: da fuori (es. Home) si passa prima all'agenda. */
  function edit(opts: Parameters<typeof store.openEditor>[0]) {
    if (!route.path.startsWith('/agenda')) void router.push({ name: 'agenda-today' })
    store.openEditor(opts)
  }
  /** La pagina del giorno: da «Oggi» sullo stesso giorno la voce non serve. */
  const openDay = (d: IsoDay) => void router.push({ name: 'agenda-today', query: d === store.today ? {} : { giorno: d } })
  const showingDay = (d: IsoDay) => route.name === 'agenda-today' && (route.query.giorno ?? store.today) === d

  function remove(c: Commitment) {
    const undo = store.remove(c.id)
    toast({ message: `${isEvent(c) ? 'Evento eliminato' : 'Task eliminato'}: «${c.title}»`, icon: 'trash', action: { label: 'Annulla', run: undo } })
  }
  /** Un impegno di una volta, di oggi o in ritardo, passa a domani (un evento su più giorni conserva la durata). */
  function postpone(c: Commitment) {
    const before = { start: c.start, end: c.end }
    const tomorrow = addDaysTo(store.today, 1)
    const end = c.end ? addDaysTo(tomorrow, daysBetween(c.start, c.end)) : null
    store.update(c.id, { start: tomorrow, end })
    toast({ message: `«${c.title}» spostato a domani`, icon: 'calendar', action: { label: 'Annulla', run: () => store.update(c.id, before) } })
  }

  /** Giorno del calendario: task o evento in quella data, pagina del giorno. */
  function dayMenu(d: IsoDay): MenuEntries {
    return [
      { heading: cap(fmtLongDay(d)) },
      { label: 'Nuovo task', icon: 'checkCircle', key: 't', run: () => edit({ kind: 'task', date: d }) },
      { label: 'Nuovo evento', icon: 'calendar', key: 'e', run: () => edit({ kind: 'event', date: d }) },
      SEPARATOR,
      !showingDay(d) && { label: d <= store.today ? 'Apri la giornata' : 'Prepara la giornata', icon: 'book', key: 'g', run: () => openDay(d) },
    ]
  }

  /**
   * Impegno, da una sua scadenza (`o`) o dall'elenco completo (`next`: prossima scadenza).
   * `onToggle`: chi mostra la spunta può animarla.
   */
  function commitmentMenu(c: Commitment, at: { date: IsoDay | null; done?: boolean; projected?: boolean; onToggle?: () => void }): MenuEntries {
    const event = isEvent(c)
    const once = c.repeat.unit === 'none'
    const toggle = at.onToggle ?? (() => at.date && (at.done ? store.uncomplete(c.id, at.date) : store.complete(c.id, at.date)))
    return [
      { heading: c.title },
      !event && at.date && !c.paused && {
        label: at.done ? 'Segna come da fare' : 'Segna come fatto',
        icon: at.done ? 'refresh' : 'check',
        key: 'f',
        disabled: at.projected,
        run: toggle,
      },
      { label: 'Modifica', icon: 'edit', key: 'm', run: () => edit({ commitment: c }) },
      once && !at.done && c.start <= store.today && { label: 'Rimanda a domani', icon: 'arrowRight', key: 'r', run: () => postpone(c) },
      { label: 'Duplica', icon: 'copy', key: 'd', run: () => edit({ copy: c }) },
      !once && { label: c.paused ? 'Riattiva' : 'Metti in pausa', icon: c.paused ? 'refresh' : 'clock', key: 'p', run: () => store.togglePause(c.id) },
      at.date && !showingDay(at.date) && { label: 'Apri la giornata', icon: 'book', key: 'g', run: () => openDay(at.date!) },
      SEPARATOR,
      { label: 'Elimina', icon: 'trash', danger: true, run: () => remove(c) },
    ]
  }

  const occurrenceMenu = (o: Occurrence, onToggle?: () => void) =>
    commitmentMenu(o.commitment, { date: o.date, done: o.status === 'done', projected: o.projected, onToggle })

  /** Evento di un altro calendario Google: si modifica là. */
  function googleMenu(g: GoogleEvent, day: IsoDay): MenuEntries {
    const link = safeUrl(g.link)
    return [
      { heading: g.title },
      link && { label: 'Apri in Google Calendar', icon: 'arrowUpRight', key: 'o', run: () => window.open(link, '_blank', 'noopener,noreferrer') },
      !showingDay(day) && { label: 'Apri la giornata', icon: 'book', key: 'g', run: () => openDay(day) },
    ]
  }

  return { dayMenu, commitmentMenu, occurrenceMenu, googleMenu }
}
