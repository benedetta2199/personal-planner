import { onBeforeUnmount, ref, watch, type Ref } from 'vue'
import type { IsoDay } from '@/core/utils/dates'
import { isEmptyEntry, normalizeEntry, type DayEntry } from '../domain/daylog'
import { useDayStore } from '../store/dayStore'

/**
 * Bozza della pagina del giorno `date`: salvata automaticamente poco dopo ogni modifica,
 * ricaricata quando cambia il giorno o quando la pagina arriva aggiornata da un altro dispositivo.
 */
export function useDayDraft(date: Ref<IsoDay>) {
  const store = useDayStore()
  const copy = (d: IsoDay) => {
    const e = store.get(d)
    return e ? normalizeEntry(JSON.parse(JSON.stringify(e)) as DayEntry) : store.blank(d)
  }

  const draft = ref<DayEntry>(copy(date.value))
  const savedAt = ref<string | null>(store.get(date.value)?.updatedAt ?? null)
  let timer: ReturnType<typeof setTimeout> | null = null
  /** Versione salvata corrispondente alla bozza (scritta da qui o caricata). */
  let loadedAt: string | undefined = store.get(date.value)?.updatedAt
  /** La bozza è appena stata caricata dallo store: non va risalvata. */
  let loading = false

  function flush() {
    if (timer) clearTimeout(timer)
    timer = null
    store.save(draft.value)
    loadedAt = store.get(draft.value.date)?.updatedAt
    savedAt.value = isEmptyEntry(draft.value) ? null : new Date().toISOString()
  }

  function load(d: IsoDay) {
    loading = true
    draft.value = copy(d)
    loadedAt = store.get(d)?.updatedAt
    savedAt.value = loadedAt ?? null
  }

  watch(
    draft,
    () => {
      if (loading) {
        loading = false
        return
      }
      if (timer) clearTimeout(timer)
      timer = setTimeout(flush, 600)
    },
    { deep: true },
  )

  watch(date, (d) => {
    if (timer) flush()
    load(d)
  })

  // Pagina aggiornata altrove (es. arrivata dal database da un altro dispositivo) senza modifiche in corso qui.
  watch(
    () => store.get(date.value)?.updatedAt,
    (u) => {
      if (!timer && u !== loadedAt) load(date.value)
    },
  )

  onBeforeUnmount(() => timer && flush())

  return { draft, savedAt, flush }
}
