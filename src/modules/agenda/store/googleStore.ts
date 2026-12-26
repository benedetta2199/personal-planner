import { defineStore } from 'pinia'
import { computed, ref, watch, type WatchSource } from 'vue'
import { pulledModules } from '@/core/db/tableSync'
import { readJson, writeJson } from '@/core/utils/storage'
import type { IsoDay } from '@/core/utils/dates'
import { useAuthStore } from '@/app/auth/authStore'
import { eventsHash, googleEventsOn, plannerEvents, type GoogleEvent, type PlannerEvent } from '../domain/gcal'
import { useAgendaStore } from './agendaStore'

/**
 * Google Calendar (vedi server/googleCalendar.ts):
 *  - gli impegni vanno nel calendario «Growth Planner» qualche secondo dopo ogni modifica, solo se cambiati
 *    rispetto all'ultimo invio riuscito e solo dopo averli riletti dal database (mai un elenco ancora vuoto);
 *  - gli eventi degli altri calendari si leggono per intervallo di date e si mostrano in sola lettura.
 * Se il server non è collegato a Google, tutto resta spento senza avvisi.
 */
export type GoogleState = 'unknown' | 'off' | 'syncing' | 'ok' | 'error'

const PUSHED_KEY = 'gp.gcal.pushed'
const PUSH_DELAY_MS = 3000
/** Gli eventi letti si ricaricano se più vecchi di così (o tornando sulla scheda). */
const STALE_MS = 5 * 60_000
/** Codici per cui non ha senso riprovare da soli: serve un intervento sulla configurazione. */
const BLOCKING = new Set(['not_configured', 'token_not_configured', 'calendar_scope', 'calendar_api_disabled', 'auth_failed', 'unauthorized'])

class GoogleApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Rome'

async function call<T>(token: string, init: { method: 'GET'; query: Record<string, string> } | { method: 'POST'; body: unknown }): Promise<T> {
  const q = new URLSearchParams({ tz: timeZone(), ...(init.method === 'GET' ? init.query : {}) })
  let res: Response
  try {
    res = await fetch(`/api/agenda/google?${q}`, {
      method: init.method,
      headers: { Authorization: `Bearer ${token}`, ...(init.method === 'POST' ? { 'Content-Type': 'application/json' } : {}) },
      body: init.method === 'POST' ? JSON.stringify(init.body) : undefined,
    })
  } catch {
    throw new GoogleApiError('network', 'Google Calendar non raggiungibile (sei offline?).')
  }
  const body = (await res.json().catch(() => null)) as ({ ok?: boolean; code?: string; message?: string } & T) | null
  if (!res.ok || !body?.ok) throw new GoogleApiError(body?.code ?? 'unavailable', body?.message ?? `Google Calendar non disponibile (HTTP ${res.status}).`)
  return body
}

export const useGoogleStore = defineStore('agenda-google', () => {
  const agenda = useAgendaStore()
  const auth = useAuthStore()

  const state = ref<GoogleState>('unknown')
  const message = ref<string | null>(null)
  const lastSync = ref<Date | null>(null)
  const blocked = ref(false)

  function failed(e: unknown) {
    const err = e instanceof GoogleApiError ? e : new GoogleApiError('unavailable', 'Google Calendar non disponibile.')
    if (err.code === 'not_configured') {
      state.value = 'off'
      message.value = null
    } else {
      state.value = 'error'
      message.value = err.message
    }
    if (BLOCKING.has(err.code)) blocked.value = true
  }

  // ---- Impegni → calendario «Growth Planner» -------------------------------------
  const desired = computed<PlannerEvent[]>(() => plannerEvents(agenda.state.commitments, agenda.state.completions, agenda.today))
  const ready = computed(() => pulledModules.value.includes('agenda'))
  let timer: ReturnType<typeof setTimeout> | null = null
  let running: Promise<void> | null = null

  async function push(force = false) {
    if (!auth.token || !ready.value) return
    if (running) return running
    const events = desired.value
    const hash = eventsHash(events)
    if (!force && hash === readJson<string>(PUSHED_KEY)) {
      if (state.value === 'unknown') state.value = 'ok'
      return
    }
    running = (async () => {
      state.value = 'syncing'
      try {
        await call(auth.token, { method: 'POST', body: { events } })
        writeJson(PUSHED_KEY, hash)
        state.value = 'ok'
        message.value = null
        blocked.value = false
        lastSync.value = new Date()
      } catch (e) {
        failed(e)
      } finally {
        running = null
      }
    })()
    await running
    // Altre modifiche arrivate durante l'invio.
    if (state.value === 'ok' && eventsHash(desired.value) !== hash) schedule()
  }

  function schedule() {
    if (blocked.value) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      void push()
    }, PUSH_DELAY_MS)
  }
  watch([desired, ready, () => auth.token], schedule, { immediate: true })

  /** «Sincronizza ora»: riprova anche dopo un errore e rimanda tutto. */
  async function syncNow() {
    blocked.value = false
    if (timer) clearTimeout(timer)
    await push(true)
    clearLoaded()
  }

  // ---- Eventi degli altri calendari ---------------------------------------------------
  const events = ref<GoogleEvent[]>([])
  /** Intervalli già letti, con l'ora della lettura. */
  const loaded = new Map<string, number>()
  const loading = new Set<string>()
  /** Cresce quando gli eventi letti vanno riletti: le pagine che li mostrano li richiedono di nuovo. */
  const stamp = ref(0)
  function clearLoaded() {
    loaded.clear()
    stamp.value++
  }

  async function load(from: IsoDay, to: IsoDay) {
    const key = `${from}/${to}`
    const at = loaded.get(key)
    if (!auth.token || (blocked.value && state.value !== 'ok') || state.value === 'off' || loading.has(key) || (at && Date.now() - at < STALE_MS)) return
    loading.add(key)
    try {
      const body = await call<{ events: GoogleEvent[] }>(auth.token, { method: 'GET', query: { from, to } })
      // Sostituisce gli eventi che toccano l'intervallo, tiene gli altri.
      const kept = events.value.filter((e) => e.end < from || e.start > to)
      events.value = [...kept, ...body.events]
      loaded.set(key, Date.now())
      if (state.value === 'unknown' || state.value === 'error') {
        state.value = 'ok'
        message.value = null
      }
    } catch (e) {
      failed(e)
    } finally {
      loading.delete(key)
    }
  }
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && clearLoaded())

  const eventsOn = (day: IsoDay) => googleEventsOn(events.value, day)

  /** Tiene letti gli eventi dell'intervallo indicato finché la pagina è aperta (anche quando cambia). */
  function useRange(range: WatchSource<readonly [IsoDay, IsoDay]>) {
    watch([range, stamp, () => auth.token], ([[from, to]]) => void load(from, to), { immediate: true })
  }

  return { state, message, lastSync, syncNow, load, useRange, events, eventsOn }
})
