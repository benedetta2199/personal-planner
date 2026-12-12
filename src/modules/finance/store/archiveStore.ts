import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { db } from '@/core/db/supabase'
import { isModuleSaved, saveNow } from '@/core/db/tableSync'
import { todayIso } from '@/core/utils/format'
import { useAuthStore } from '@/app/auth/authStore'
import { archivableYears, isYearArchive, keptOperations, planClose, planReopen, type Operation, type YearArchive } from '../domain'
import { useLedgerStore } from './ledgerStore'

export interface ArchiveInfo {
  year: number
  count: number
  /** Spazio occupato nel database (compresso) e come testo non compresso. */
  storedBytes: number
  rawBytes: number
  createdAt: string
  summary: Partial<YearArchive['summary']>
}

const MODULE = 'finance'
const MISSING = "L'archivio non è ancora attivo: esegui la migrazione supabase/migrations/20261212120000_archivio_anni.sql nel SQL Editor di Supabase."
const isMissingTable = (e: { code?: string; message: string }) => e.code === '42P01' || e.code === 'PGRST205' || /does not exist|could not find the table/i.test(e.message)

/**
 * Archivio degli anni chiusi delle finanze (tabella `archives`). Non passa dalla sincronizzazione
 * automatica: un anno archiviato si scarica solo quando si vuole guardare il passato.
 * Ordine sicuro: chiudendo, prima l'archivio nel database e poi via i movimenti dal registro;
 * riaprendo, prima i movimenti di nuovo nel database e poi via l'archivio.
 */
export const useArchiveStore = defineStore('finance-archive', () => {
  const ledger = useLedgerStore()
  const auth = useAuthStore()

  const list = ref<ArchiveInfo[]>([])
  /** null = non ancora verificato; false = database o tabella non disponibili. */
  const available = ref<boolean | null>(null)
  const error = ref('')
  const busy = ref(false)
  /** Movimenti degli anni chiusi, scaricati solo per mostrarli (sola lettura). */
  const archivedOps = shallowRef<Operation[] | null>(null)

  const closable = computed(() => archivableYears(ledger.state, todayIso())[0] ?? null)
  const closableCount = computed(() => {
    const year = closable.value
    if (!year) return 0
    const kept = keptOperations(ledger.state)
    return ledger.state.entries.filter((e) => e.date.startsWith(`${year}-`) && !kept.has(e.id)).length
  })
  const latest = computed(() => list.value.at(-1)?.year ?? null)

  async function ready(): Promise<boolean> {
    if (!db) {
      available.value = false
      error.value = 'Database non configurato.'
      return false
    }
    const ok = await auth.ensureDbSession()
    if (!ok) error.value = 'Database non collegato.'
    return ok
  }
  /** Prima di toccare l'archivio, il registro dev'essere tutto nel database. */
  async function registerSaved() {
    await saveNow()
    if (!isModuleSaved(MODULE)) throw new Error('Ci sono modifiche non ancora salvate nel database: riprova quando l\'indicatore dice «Salvato».')
  }

  async function load() {
    error.value = ''
    if (!(await ready())) return
    const { data, error: e } = await db!.from('archives_overview').select('year,row_count,summary,created_at,stored_bytes,raw_bytes').eq('module', MODULE).order('year')
    if (e) {
      available.value = false
      error.value = isMissingTable(e) ? MISSING : e.message
      return
    }
    available.value = true
    list.value = (data ?? []).map((r) => ({
      year: Number(r.year),
      count: Number(r.row_count),
      storedBytes: Number(r.stored_bytes),
      rawBytes: Number(r.raw_bytes),
      createdAt: String(r.created_at),
      summary: (r.summary ?? {}) as ArchiveInfo['summary'],
    }))
  }

  /** Chiude l'anno più vecchio ancora aperto. */
  async function closeYear(year: number) {
    busy.value = true
    error.value = ''
    try {
      if (!(await ready())) return
      await registerSaved()
      const { archive, next } = planClose(ledger.state, year, todayIso())
      const user_id = (await db!.auth.getSession()).data.session?.user.id
      const { error: e } = await db!
        .from('archives')
        .upsert({ user_id, module: MODULE, year, data: archive, summary: archive.summary, row_count: archive.operations.length }, { onConflict: 'user_id,module,year' })
      if (e) throw new Error(isMissingTable(e) ? MISSING : e.message)
      ledger.replaceState(next)
      await saveNow()
      if (!isModuleSaved(MODULE)) error.value = 'Archivio salvato. I movimenti archiviati verranno tolti dal registro appena c\'è connessione.'
      archivedOps.value = null
      await load()
    } catch (e) {
      error.value = (e as Error).message
    } finally {
      busy.value = false
    }
  }

  /** Riapre l'ultimo anno chiuso: i movimenti tornano nel registro, poi l'archivio si elimina. */
  async function reopenYear(year: number) {
    busy.value = true
    error.value = ''
    try {
      if (year !== latest.value) throw new Error(`Si riapre un anno alla volta, a partire dall'ultimo chiuso (${latest.value}).`)
      if (!(await ready())) return
      await registerSaved()
      const { data, error: e } = await db!.from('archives').select('data').eq('module', MODULE).eq('year', year).single()
      if (e) throw new Error(e.message)
      if (!isYearArchive(data?.data)) throw new Error(`L'archivio del ${year} non è leggibile.`)
      ledger.replaceState(planReopen(ledger.state, data.data))
      await saveNow()
      if (!isModuleSaved(MODULE)) throw new Error(`I movimenti del ${year} sono tornati su questo dispositivo, ma non ancora nel database: l'archivio resta finché non arrivano. Riprova con la connessione.`)
      const { error: del } = await db!.from('archives').delete().eq('module', MODULE).eq('year', year)
      if (del) throw new Error(del.message)
      archivedOps.value = null
      await load()
    } catch (e) {
      error.value = (e as Error).message
    } finally {
      busy.value = false
    }
  }

  /** Movimenti di tutti gli anni chiusi, per mostrarli nelle pagine. */
  async function loadArchived(): Promise<Operation[]> {
    if (archivedOps.value) return archivedOps.value
    if (!(await ready())) return []
    const { data, error: e } = await db!.from('archives').select('data').eq('module', MODULE).order('year')
    if (e) {
      error.value = isMissingTable(e) ? MISSING : e.message
      return []
    }
    archivedOps.value = (data ?? []).flatMap((r) => (isYearArchive(r.data) ? r.data.operations : []))
    return archivedOps.value
  }

  return { list, available, error, busy, closable, closableCount, latest, archivedOps, load, closeYear, reopenYear, loadArchived }
})
