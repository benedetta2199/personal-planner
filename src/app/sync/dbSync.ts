/**
 * Avvio della sincronizzazione con il database (Supabase) di Agenda, Obiettivi, Abitudini, Diario e Finanze.
 * Il lavoro lo fa il motore in core/db/tableSync.ts; qui si collegano sessione, store e importazione.
 *
 * Importazione: al primo avvio, se il database non ha ancora i dati di un modulo, si copiano quelli
 * salvati dalle versioni precedenti nei fogli Google (in sola lettura), uniti alle modifiche locali
 * che non erano mai arrivate al foglio.
 */
import { db } from '@/core/db/supabase'
import { supabaseAdapter } from '@/core/db/supabaseAdapter'
import { DbError, refresh, startTableSync, syncStatus } from '@/core/db/tableSync'
import { useAgendaStore } from '@/modules/agenda/store/agendaStore'
import { useDayStore } from '@/modules/agenda/store/dayStore'
import { useGoalsStore } from '@/modules/goals/store'
import { useHabitsStore } from '@/modules/habits/store'
import { useLedgerStore } from '@/modules/finance/store/ledgerStore'
import { financeSync } from '@/modules/finance/store/financeDb'
import { buildMigratedLedger, type LegacySources } from '@/modules/finance/domain'
import { useAuthStore } from '../auth/authStore'

let started = false
let sheet: Promise<Record<string, { data: unknown }>> | null = null

/** Dati di un modulo salvati dalla vecchia app sul foglio Google (null se non ce ne sono). */
async function fromSheet(token: string, moduleId: string): Promise<unknown> {
  sheet ??= (async () => {
    let res: Response
    try {
      res = await fetch('/api/planner/legacy', { headers: { Authorization: `Bearer ${token}` } })
    } catch {
      throw new DbError('Impossibile leggere i dati dal foglio Google per importarli.', 'network')
    }
    const body = (await res.json().catch(() => null)) as { ok?: boolean; modules?: Record<string, { data: unknown }>; message?: string } | null
    if (!body?.ok) throw new DbError(`Importazione dal foglio Google non riuscita: ${body?.message ?? `HTTP ${res.status}`}`, 'import')
    return body.modules ?? {}
  })()
  // In caso di errore si riprova alla prossima occasione (il modulo resta da importare).
  sheet.catch(() => (sheet = null))
  return (await sheet)[moduleId]?.data ?? null
}

/** Finanze delle versioni precedenti: foglio del bilancio, configurazione e strumenti, più il registro locale. */
async function financeFromSheets(token: string): Promise<unknown> {
  let res: Response
  try {
    res = await fetch('/api/finance/legacy', { headers: { Authorization: `Bearer ${token}` } })
  } catch {
    throw new DbError('Impossibile leggere le finanze dai fogli Google per importarle.', 'network')
  }
  type Legacy = { ok: true; sheet: LegacySources['sheet']; config: LegacySources['remote']; instruments: LegacySources['instruments'] }
  const body = (await res.json().catch(() => null)) as Legacy | { ok: false; message?: string } | null
  if (!body?.ok) throw new DbError(`Importazione delle finanze non riuscita: ${(body && 'message' in body && body.message) || `HTTP ${res.status}`}`, 'import')
  return buildMigratedLedger({ sheet: body.sheet, remote: body.config, instruments: body.instruments, local: financeSync.legacy?.load()?.state ?? null })
}

/** Avvia la sincronizzazione (una volta, dopo il login); ai login successivi rilegge e invia. */
export function startDbSync(): void {
  if (started) {
    void refresh()
    return
  }
  started = true
  // Gli store si registrano creando il loro stato: vanno creati anche se non si apre la loro pagina.
  useAgendaStore()
  useGoalsStore()
  useHabitsStore()
  useDayStore()
  useLedgerStore()

  const auth = useAuthStore()
  if (!db) {
    syncStatus.value = { state: 'off', message: 'Database non configurato: i dati restano solo su questo dispositivo.', pending: 0 }
    return
  }
  void startTableSync({
    adapter: supabaseAdapter(db),
    ready: () => auth.ensureDbSession(),
    importer: (moduleId) => (moduleId === 'finance' ? financeFromSheets(auth.token) : fromSheet(auth.token, moduleId)),
  })
}
