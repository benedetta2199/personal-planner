/**
 * Sincronizzazione «a righe» tra lo stato reattivo di un modulo (store Pinia) e le sue tabelle.
 *
 * Ogni modulo dichiara come il suo stato diventa righe (`toRows`) e viceversa (`fromRows`).
 * Gli store continuano a modificare lo stato come prima; il motore:
 *  - all'apertura usa la copia salvata nel browser, poi rilegge le tabelle;
 *  - a ogni modifica confronta le righe con l'ultima versione nota e mette in coda solo quelle
 *    cambiate (da inserire/aggiornare o da eliminare), salvando coda e copia locale;
 *  - invia la coda appena può: senza rete le modifiche restano sul dispositivo e partono dopo;
 *  - quando la scheda torna visibile rilegge le tabelle: vince il database, tranne le modifiche
 *    locali ancora in coda. I conflitti si risolvono riga per riga, non più modulo per modulo.
 * Al primo avvio importa i dati delle versioni precedenti (fogli Google e copie locali).
 */
import { ref, watch, type Ref } from 'vue'
import { readJson, removeKey, writeJson } from '@/core/utils/storage'

export type Row = Record<string, unknown>
export type Rows = Record<string, Row[]>

export interface TableDef {
  name: string
  /** Colonne che identificano una riga (senza user_id, che si aggiunge all'invio). */
  key: string[]
  /** Vincolo per «inserisci o aggiorna», se diverso dalla chiave (es. «user_id,day»). */
  conflict?: string
  /** Solo le righe con questi valori appartengono al modulo (es. una chiave di user_settings). */
  filter?: Record<string, string>
}

export interface SyncedModuleDef<S> {
  id: string
  /** Tabelle in ordine di inserimento (prima i genitori); le eliminazioni procedono al contrario. */
  tables: TableDef[]
  empty: () => S
  toRows: (state: S) => Rows
  fromRows: (rows: Rows) => S
  /** Stato valido a partire da dati grezzi (copia locale, versioni precedenti), o null. */
  normalize: (raw: unknown) => S | null
  /** Copia salvata nel browser dalle versioni precedenti: `dirty` se non era mai arrivata al foglio. */
  legacy?: { load: () => { state: S; dirty: boolean } | null; clear: () => void }
  /** Aggiunge a `base` i dati di `extra` che mancano, senza sovrascrivere né eliminare. */
  merge: (base: S, extra: S) => S
}

export class DbError extends Error {
  constructor(
    message: string,
    /** 'network' (senza rete), 'auth' (sessione scaduta) o il codice dell'errore del database. */
    public readonly code: string,
  ) {
    super(message)
  }
}
/** Errori per cui è inutile riprovare riga per riga: si riproverà più tardi tutto insieme. */
const isTransient = (e: unknown) => !(e instanceof DbError) || e.code === 'network' || e.code === 'auth'

/** Accesso alle tabelle: Supabase nell'app (supabaseAdapter.ts), un finto database nei test. */
export interface DbAdapter {
  select(table: TableDef): Promise<Row[]>
  upsert(table: TableDef, rows: Row[]): Promise<void>
  remove(table: TableDef, keys: Row[]): Promise<void>
}

export type Op = { table: string; op: 'upsert'; row: Row } | { table: string; op: 'delete'; key: Row }
type Snapshot = Map<string, { table: string; json: string; key: Row }>

// ---- Parti pure (testate) -------------------------------------------------------

const SEP = '␟'
export const rowKey = (t: TableDef, row: Row) => [t.name, ...t.key.map((k) => String(row[k] ?? ''))].join(SEP)
const keyOf = (t: TableDef, row: Row): Row => Object.fromEntries(t.key.map((k) => [k, row[k]]))

export function snapshotOf(tables: TableDef[], rows: Rows): Snapshot {
  const out: Snapshot = new Map()
  for (const t of tables) for (const row of rows[t.name] ?? []) out.set(rowKey(t, row), { table: t.name, json: JSON.stringify(row), key: keyOf(t, row) })
  return out
}

/** Operazioni che portano da `prev` alle righe attuali: nuove o cambiate da inviare, sparite da eliminare. */
export function diffRows(tables: TableDef[], prev: Snapshot, rows: Rows): { next: Snapshot; ops: Map<string, Op> } {
  const next = snapshotOf(tables, rows)
  const ops = new Map<string, Op>()
  for (const t of tables) {
    for (const row of rows[t.name] ?? []) {
      const k = rowKey(t, row)
      if (prev.get(k)?.json !== next.get(k)!.json) ops.set(k, { table: t.name, op: 'upsert', row })
    }
  }
  for (const [k, v] of prev) if (!next.has(k)) ops.set(k, { table: v.table, op: 'delete', key: v.key })
  return { next, ops }
}

/** Righe del database con sopra le modifiche locali ancora in coda. */
export function withPending(tables: TableDef[], remote: Rows, outbox: Map<string, Op>): Rows {
  const out: Rows = {}
  for (const t of tables) {
    const byKey = new Map<string, Row>()
    for (const row of remote[t.name] ?? []) byKey.set(rowKey(t, row), row)
    for (const [k, op] of outbox) {
      if (op.table !== t.name) continue
      if (op.op === 'delete') byKey.delete(k)
      else byKey.set(k, op.row)
    }
    out[t.name] = [...byKey.values()]
  }
  return out
}

// ---- Motore -------------------------------------------------------------------

export type SyncState = 'off' | 'idle' | 'saving' | 'saved' | 'offline' | 'error'
export interface SyncStatus {
  state: SyncState
  message?: string
  /** Ultimo salvataggio riuscito. */
  at?: string
  /** Modifiche in coda, non ancora nel database. */
  pending: number
}

interface Mod<S = unknown> {
  def: SyncedModuleDef<S>
  state: Ref<S>
  saveFailed: Ref<boolean>
  snapshot: Snapshot
  outbox: Map<string, Op>
  /** Righe rifiutate dal database (dati non validi): restano in coda, con il motivo. */
  rejected: Map<string, string>
  legacy: { state: S; dirty: boolean } | null
  hadCache: boolean
  applying: boolean
  pulled: boolean
  importing: boolean
  diffTimer?: ReturnType<typeof setTimeout>
}

export interface StartOptions {
  adapter: DbAdapter
  /** Sessione del database pronta? (riaperta con il token se serve) */
  ready: () => Promise<boolean>
  /** Dati grezzi da importare dai fogli Google al primo avvio di un modulo, o null. */
  importer?: (moduleId: string) => Promise<unknown>
}

const DIFF_MS = 300
const FLUSH_MS = 800
const IMPORT_TABLE: TableDef = { name: 'user_settings', key: ['key'], conflict: 'user_id,key' }
const OFFLINE = 'Senza connessione: le modifiche restano su questo dispositivo e partono appena torna la rete.'
const NOT_READY = 'Database non collegato: le modifiche restano su questo dispositivo.'

const cacheKey = (id: string) => `gp.db.${id}.v1`
const outboxKey = (id: string) => `gp.db.${id}.outbox.v1`

export const syncStatus = ref<SyncStatus>({ state: 'off', pending: 0 })
/** Moduli che hanno già letto il database almeno una volta (prima: si mostra la copia locale). */
export const pulledModules = ref<string[]>([])
/** Moduli partiti senza copia locale (primo accesso da questo dispositivo): fino alla prima lettura non hanno dati. */
export const coldModules = ref<string[]>([])
/** Moduli non ancora letti la cui lettura è in corso (o in coda): finisce con la lettura o con un errore. */
const readingModules = ref<string[]>([])
function markReading(list: Mod[]) {
  const ids = list.filter((m) => !m.pulled).map((m) => m.def.id)
  if (ids.length && online()) readingModules.value = [...new Set([...readingModules.value, ...ids])]
}
function unmarkReading(list: Mod[]) {
  const ids = new Set(list.map((m) => m.def.id))
  if (readingModules.value.some((id) => ids.has(id))) readingModules.value = readingModules.value.filter((id) => !ids.has(id))
}
const mods = new Map<string, Mod>()
let opts: StartOptions | null = null
let flushTimer: ReturnType<typeof setTimeout> | undefined
/** Letture e invii uno alla volta: un invio a metà non deve incrociarsi con una rilettura. */
let queue: Promise<unknown> = Promise.resolve()
const serial = <T>(fn: () => Promise<T>): Promise<T> => {
  const run = queue.then(fn, fn)
  queue = run.catch(() => undefined)
  return run
}

const online = () => typeof navigator === 'undefined' || navigator.onLine !== false
const pendingCount = () => [...mods.values()].reduce((n, m) => n + m.outbox.size, 0)
const rejectedReasons = () => [...mods.values()].flatMap((m) => [...m.rejected.values()])

function setStatus(state: SyncState, message?: string) {
  syncStatus.value = { state, message, at: state === 'saved' ? new Date().toISOString() : syncStatus.value.at, pending: pendingCount() }
}
function fail(e: unknown) {
  const err = e instanceof DbError ? e : new DbError((e as Error)?.message ?? String(e), 'unknown')
  setStatus(err.code === 'network' ? 'offline' : 'error', err.code === 'network' ? OFFLINE : err.message)
}

function persist(m: Mod) {
  m.saveFailed.value = !writeJson(cacheKey(m.def.id), m.state.value)
  if (m.outbox.size) writeJson(outboxKey(m.def.id), [...m.outbox])
  else removeKey(outboxKey(m.def.id))
  syncStatus.value = { ...syncStatus.value, pending: pendingCount() }
}

/** Mette in coda le differenze tra lo stato attuale e l'ultima versione nota. */
function runDiff(m: Mod) {
  clearTimeout(m.diffTimer)
  m.diffTimer = undefined
  const { next, ops } = diffRows(m.def.tables, m.snapshot, m.def.toRows(m.state.value))
  for (const [k, op] of ops) {
    m.outbox.set(k, op)
    m.rejected.delete(k)
  }
  m.snapshot = next
  persist(m)
  if (ops.size) scheduleFlush()
}

/** Sostituisce lo stato senza generare modifiche da inviare. */
function apply<S>(m: Mod<S>, state: S) {
  m.applying = true
  try {
    m.state.value = state
  } finally {
    m.applying = false
  }
  m.snapshot = snapshotOf(m.def.tables, m.def.toRows(state))
  persist(m as Mod)
}

/**
 * Stato reattivo di un modulo, salvato nel browser (compresso) e sincronizzato con il database.
 * Da usare negli store al posto di `persistedState`: stessa forma di ritorno.
 */
export function syncedState<S extends object>(def: SyncedModuleDef<S>): { state: Ref<S>; saveFailed: Ref<boolean> } {
  const existing = mods.get(def.id) as Mod<S> | undefined
  if (existing) return { state: existing.state, saveFailed: existing.saveFailed }

  const cached = readJson<unknown>(cacheKey(def.id))
  const fromCache = cached === null ? null : def.normalize(cached)
  const legacy = fromCache ? null : (def.legacy?.load() ?? null)
  const state = ref(fromCache ?? legacy?.state ?? def.empty()) as Ref<S>
  const m: Mod<S> = {
    def,
    state,
    saveFailed: ref(false),
    snapshot: snapshotOf(def.tables, def.toRows(state.value)),
    outbox: new Map(readJson<[string, Op][]>(outboxKey(def.id)) ?? []),
    rejected: new Map(),
    legacy,
    hadCache: !!fromCache,
    applying: false,
    pulled: false,
    importing: false,
  }
  mods.set(def.id, m as Mod)
  if (!fromCache && !legacy && !coldModules.value.includes(def.id)) coldModules.value = [...coldModules.value, def.id]
  watch(
    state,
    () => {
      if (m.applying) return
      clearTimeout(m.diffTimer)
      m.diffTimer = setTimeout(() => runDiff(m as Mod), DIFF_MS)
    },
    { deep: true, flush: 'sync' },
  )
  // Store creato dopo l'avvio: si sincronizza subito.
  if (opts) {
    markReading([m as Mod])
    void serial(() => pullAll([m as Mod]))
  }
  return { state, saveFailed: m.saveFailed }
}

async function wasImported(id: string): Promise<boolean> {
  const rows = await opts!.adapter.select({ ...IMPORT_TABLE, filter: { key: `sync.imported.${id}` } })
  return rows.length > 0
}

/** Rilegge le tabelle del modulo e le unisce alle modifiche locali in coda. */
async function pull(m: Mod) {
  const remote: Rows = {}
  for (const t of m.def.tables) remote[t.name] = await opts!.adapter.select(t)
  if (m.diffTimer) runDiff(m) // modifiche fatte mentre si leggeva
  const current = m.def.fromRows(withPending(m.def.tables, remote, m.outbox))

  // Prima apertura su questo dispositivo: importazione dai fogli o unione con la copia locale.
  let target: unknown = null
  if (!m.pulled) {
    const empty = m.def.tables.every((t) => !remote[t.name].length)
    if (empty && !m.hadCache && opts!.importer && !(await wasImported(m.def.id))) {
      const raw = await opts!.importer(m.def.id).catch(() => null)
      let base = raw ? m.def.normalize(raw) : null
      if (base && m.legacy?.dirty) base = m.def.merge(base, m.legacy.state)
      // Niente da importare: si parte dallo stato iniziale del modulo (salvato per intero).
      base ??= m.legacy?.state ?? m.def.empty()
      // Modifiche fatte prima della prima lettura: non si perdono.
      if (base && m.outbox.size) base = m.def.merge(base, current)
      target = base
      m.importing = !!base
    } else if (m.legacy?.dirty) {
      target = m.def.merge(current, m.legacy.state)
    }
  }

  apply(m, current)
  m.pulled = true
  if (!pulledModules.value.includes(m.def.id)) pulledModules.value = [...pulledModules.value, m.def.id]
  if (target) {
    m.state.value = target // non «apply»: le differenze vanno in coda come modifiche da inviare
    runDiff(m)
  }
}

async function pullAll(list: Mod[]) {
  try {
    if (!opts) return
    if (!online()) return setStatus('offline', OFFLINE)
    try {
      if (!(await opts.ready())) return setStatus('error', NOT_READY)
      for (const m of list) {
        await pull(m)
        unmarkReading([m])
      }
    } catch (e) {
      return fail(e)
    }
  } finally {
    unmarkReading(list)
  }
  await flushAll()
}

async function flushModule(m: Mod) {
  const adapter = opts!.adapter
  const send = async (entries: [string, Op][], fn: (e: [string, Op][]) => Promise<void>): Promise<void> => {
    try {
      await fn(entries)
      for (const [k, op] of entries) if (m.outbox.get(k) === op) m.outbox.delete(k)
    } catch (e) {
      if (isTransient(e)) throw e
      if (entries.length === 1) {
        m.rejected.set(entries[0][0], (e as Error).message)
        return
      }
      // Una riga non valida non deve bloccare le altre: si riprova una per una.
      for (const entry of entries) await send([entry], fn)
    }
  }

  const ops = [...m.outbox]
  for (const t of m.def.tables) {
    const ups = ops.filter(([, o]) => o.table === t.name && o.op === 'upsert')
    if (ups.length) await send(ups, (e) => adapter.upsert(t, e.map(([, o]) => (o as Extract<Op, { op: 'upsert' }>).row)))
  }
  for (const t of [...m.def.tables].reverse()) {
    const dels = ops.filter(([, o]) => o.table === t.name && o.op === 'delete')
    if (dels.length) await send(dels, (e) => adapter.remove(t, e.map(([, o]) => (o as Extract<Op, { op: 'delete' }>).key)))
  }
  persist(m)

  if (!m.outbox.size) {
    if (m.importing) {
      await adapter.upsert(IMPORT_TABLE, [{ key: `sync.imported.${m.def.id}`, value: { at: new Date().toISOString() } }])
      m.importing = false
    }
    if (m.legacy) {
      m.def.legacy?.clear()
      m.legacy = null
    }
  }
}

async function flushAll(retried = false): Promise<void> {
  if (!opts) return
  if (!online()) return setStatus('offline', OFFLINE)
  const work = [...mods.values()].filter((m) => m.pulled && (m.outbox.size || m.importing || m.legacy))
  if (work.length) {
    setStatus('saving')
    try {
      if (!(await opts.ready())) return setStatus('error', NOT_READY)
      for (const m of work) await flushModule(m)
    } catch (e) {
      if (e instanceof DbError && e.code === 'auth' && !retried) return flushAll(true)
      return fail(e)
    }
  }
  const rejected = rejectedReasons()
  if (rejected.length) setStatus('error', `${rejected.length === 1 ? 'Una modifica rifiutata' : `${rejected.length} modifiche rifiutate`} dal database: ${rejected[0]}`)
  else setStatus('saved')
}

function scheduleFlush(delay = FLUSH_MS) {
  if (!opts) return
  clearTimeout(flushTimer)
  flushTimer = setTimeout(() => void serial(() => flushAll()), delay)
}

/** Il modulo ha letto il database e non ha modifiche in coda: un salvataggio appena fatto è confermato. */
export function isModuleSaved(id: string): boolean {
  const m = mods.get(id)
  return !!m && m.pulled && m.outbox.size === 0
}

/** Rilegge tutto e invia ciò che è in coda (all'avvio, al ritorno sulla scheda, quando torna la rete). */
export function refresh(): Promise<void> {
  const list = [...mods.values()]
  markReading(list)
  return serial(() => pullAll(list))
}

/** Mette in coda le modifiche appena fatte e invia subito (pulsante «Salva ora», uscita dalla scheda). */
export function saveNow(): Promise<void> {
  for (const m of mods.values()) if (m.diffTimer) runDiff(m)
  return serial(() => flushAll())
}

let listening = false
/** Avvia la sincronizzazione (una volta, dopo il login). I moduli si registrano dagli store. */
export function startTableSync(options: StartOptions): Promise<void> {
  opts = options
  if (!listening && typeof window !== 'undefined') {
    listening = true
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void refresh()
      else void saveNow()
    })
    window.addEventListener('pagehide', () => {
      for (const m of mods.values()) if (m.diffTimer) runDiff(m)
    })
    window.addEventListener('online', () => void refresh())
    window.addEventListener('offline', () => setStatus('offline', OFFLINE))
  }
  setStatus('idle')
  return refresh()
}

/** Solo per i test: dimentica moduli e opzioni. */
export function resetTableSyncForTests() {
  for (const m of mods.values()) clearTimeout(m.diffTimer)
  clearTimeout(flushTimer)
  mods.clear()
  opts = null
  queue = Promise.resolve()
  syncStatus.value = { state: 'off', pending: 0 }
  pulledModules.value = []
  coldModules.value = []
  readingModules.value = []
}

/**
 * Vero mentre uno dei moduli aspetta la prima lettura del database senza avere niente da mostrare:
 * le pagine mostrano lo scheletro invece di uno stato vuoto che sarebbe falso. Se la lettura non
 * riesce (senza rete, database non collegato) torna falso: c'è un avviso e la pagina resta usabile.
 */
export function awaitingFirstLoad(...ids: string[]): boolean {
  return ids.some((id) => coldModules.value.includes(id) && readingModules.value.includes(id) && !pulledModules.value.includes(id))
}
