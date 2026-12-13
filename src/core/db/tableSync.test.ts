import { afterEach, describe, expect, it } from 'vitest'
import { awaitingFirstLoad, DbError, diffRows, resetTableSyncForTests, saveNow, refresh, snapshotOf, startTableSync, syncedState, syncStatus, withPending, type DbAdapter, type Row, type Rows, type SyncedModuleDef, type TableDef } from './tableSync'
import { habitsSync, type HabitsData } from '@/modules/habits/sync'

const keyOf = (t: TableDef, r: Row) => t.key.map((k) => String(r[k])).join('|')

/** Database finto in memoria: un invio a gruppi fallisce tutto se una riga non è valida (come Postgres). */
function fakeDb(initial: Rows = {}) {
  const tables = new Map<string, Row[]>(Object.entries(initial).map(([k, v]) => [k, v.map((r) => ({ ...r }))]))
  const calls: string[] = []
  let offline = false
  let reject: (r: Row) => boolean = () => false
  const guard = () => {
    if (offline) throw new DbError('Senza connessione con il database.', 'network')
  }
  const adapter: DbAdapter = {
    async select(t) {
      guard()
      calls.push(`select ${t.name}`)
      return (tables.get(t.name) ?? []).filter((r) => Object.entries(t.filter ?? {}).every(([k, v]) => r[k] === v)).map((r) => ({ ...r }))
    },
    async upsert(t, rows) {
      guard()
      calls.push(`upsert ${t.name} ${rows.length}`)
      if (rows.some(reject)) throw new DbError('new row violates check constraint', '23514')
      const list = tables.get(t.name) ?? []
      for (const r of rows) {
        const i = list.findIndex((x) => keyOf(t, x) === keyOf(t, r))
        if (i >= 0) list[i] = { ...list[i], ...r }
        else list.push({ ...r, user_id: 'u1' })
      }
      tables.set(t.name, list)
    },
    async remove(t, keys) {
      guard()
      calls.push(`delete ${t.name} ${keys.length}`)
      const gone = new Set(keys.map((k) => keyOf(t, k)))
      tables.set(t.name, (tables.get(t.name) ?? []).filter((r) => !gone.has(keyOf(t, r))))
    },
  }
  return {
    adapter,
    tables,
    calls,
    setOffline: (v: boolean) => (offline = v),
    rejectWhen: (fn: (r: Row) => boolean) => (reject = fn),
  }
}

/** Il modulo Abitudini senza la vecchia copia del browser (nei test non c'è localStorage). */
const habitsDef: SyncedModuleDef<HabitsData> = { ...habitsSync, legacy: undefined }
const habit = (id: string, name: string, createdAt = '2026-01-01') => ({ id, name, emoji: '💧', color: '--series-1', weekdays: [1, 3, 5], frequency: 'week' as const, createdAt })

async function start(db: ReturnType<typeof fakeDb>, importer?: (id: string) => Promise<unknown>) {
  const { state } = syncedState(habitsDef)
  await startTableSync({ adapter: db.adapter, ready: async () => true, importer })
  return state
}

afterEach(() => resetTableSyncForTests())

describe('parti pure', () => {
  const tables: TableDef[] = [{ name: 'habits', key: ['id'] }, { name: 'habit_log', key: ['habit_id', 'day'] }]
  it('trova righe nuove, cambiate ed eliminate', () => {
    const prev = snapshotOf(tables, { habits: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], habit_log: [{ habit_id: 'a', day: '2026-01-01' }] })
    const { ops } = diffRows(tables, prev, { habits: [{ id: 'a', name: 'A2' }, { id: 'c', name: 'C' }], habit_log: [{ habit_id: 'a', day: '2026-01-01' }] })
    expect([...ops.values()]).toEqual([
      { table: 'habits', op: 'upsert', row: { id: 'a', name: 'A2' } },
      { table: 'habits', op: 'upsert', row: { id: 'c', name: 'C' } },
      { table: 'habits', op: 'delete', key: { id: 'b' } },
    ])
  })
  it('le modifiche in coda prevalgono sulle righe del database', () => {
    const outbox = new Map(diffRows(tables, snapshotOf(tables, { habits: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] }), { habits: [{ id: 'a', name: 'Locale' }] }).ops)
    const merged = withPending(tables, { habits: [{ id: 'a', name: 'Remoto' }, { id: 'b', name: 'B' }, { id: 'd', name: 'Da altrove' }] }, outbox)
    expect(merged.habits).toEqual([{ id: 'a', name: 'Locale' }, { id: 'd', name: 'Da altrove' }])
  })
})

describe('primo caricamento (scheletri delle pagine)', () => {
  it('senza copia locale il modulo aspetta la prima lettura, poi ha i suoi dati', async () => {
    const db = fakeDb({ habits: [{ id: 'h1', position: 0, name: 'Acqua', emoji: '💧', color: '--series-1', weekdays: [1], frequency: 'week', created_on: '2026-01-01' }] })
    const { state } = syncedState(habitsDef)
    // Sincronizzazione non ancora partita (o database non configurato): niente scheletro.
    expect(awaitingFirstLoad('habits')).toBe(false)
    const started = startTableSync({ adapter: db.adapter, ready: async () => true, importer: async () => null })
    expect(awaitingFirstLoad('habits')).toBe(true)
    expect(awaitingFirstLoad('goals')).toBe(false) // modulo mai registrato
    await started
    expect(awaitingFirstLoad('habits')).toBe(false)
    expect(state.value.habits.map((h) => h.name)).toEqual(['Acqua'])
  })

  it('senza rete non resta in attesa per sempre', async () => {
    const db = fakeDb()
    db.setOffline(true)
    syncedState(habitsDef)
    await startTableSync({ adapter: db.adapter, ready: async () => true })
    expect(syncStatus.value.state).toBe('offline')
    expect(awaitingFirstLoad('habits')).toBe(false)
  })

  it('dopo una lettura non riuscita, una modifica locale non riporta lo scheletro', async () => {
    const db = fakeDb()
    const { state } = syncedState(habitsDef)
    await startTableSync({ adapter: db.adapter, ready: async () => false })
    expect(syncStatus.value.state).toBe('error')
    state.value.habits.push(habit('h9', 'Nuova'))
    await saveNow()
    expect(awaitingFirstLoad('habits')).toBe(false)
  })
})

describe('sincronizzazione con il database', () => {
  it('al primo avvio importa i dati del foglio e lo segna, una volta sola', async () => {
    const db = fakeDb()
    const sheet = { version: 1, habits: [habit('h1', 'Acqua'), habit('h2', 'Lettura')], log: { h1: ['2026-02-01', '2026-02-02'] } }
    const state = await start(db, async (id) => (id === 'habits' ? sheet : null))
    expect(state.value.habits.map((h) => h.name)).toEqual(['Acqua', 'Lettura'])
    expect(db.tables.get('habits')).toHaveLength(2)
    expect(db.tables.get('habit_log')).toHaveLength(2)
    expect(db.tables.get('user_settings')?.map((r) => r.key)).toEqual(['sync.imported.habits'])
  })

  it('non reimporta se l\'importazione è già stata fatta (anche con il database vuoto)', async () => {
    const db = fakeDb({ user_settings: [{ key: 'sync.imported.habits', value: {} }] })
    let asked = false
    const state = await start(db, async () => {
      asked = true
      return { version: 1, habits: [habit('h1', 'Acqua')], log: {} }
    })
    expect(asked).toBe(false)
    expect(state.value.habits).toEqual([])
  })

  it('invia solo la riga cambiata, non tutto il modulo', async () => {
    const db = fakeDb({ habits: [habitsRow('h1', 'Acqua', 0), habitsRow('h2', 'Lettura', 1)] })
    const state = await start(db)
    db.calls.length = 0
    state.value.habits[1].name = 'Lettura serale'
    await saveNow()
    expect(db.calls).toEqual(['upsert habits 1'])
    expect(db.tables.get('habits')?.find((r) => r.id === 'h2')?.name).toBe('Lettura serale')
    expect(syncStatus.value).toMatchObject({ state: 'saved', pending: 0 })
  })

  it('segnare e togliere un giorno aggiunge ed elimina una riga del registro', async () => {
    const db = fakeDb({ habits: [habitsRow('h1', 'Acqua', 0)] })
    const state = await start(db)
    state.value.log.h1 = ['2026-03-01']
    await saveNow()
    expect(db.tables.get('habit_log')).toEqual([{ habit_id: 'h1', day: '2026-03-01', user_id: 'u1' }])
    state.value.log.h1 = []
    await saveNow()
    expect(db.tables.get('habit_log')).toEqual([])
  })

  it('rileggendo prende le modifiche fatte altrove senza perdere quelle locali in coda', async () => {
    const db = fakeDb({ habits: [habitsRow('h1', 'Acqua', 0), habitsRow('h2', 'Lettura', 1)] })
    const state = await start(db)
    db.setOffline(true)
    state.value.habits[0].name = 'Acqua (locale)'
    await saveNow()
    expect(syncStatus.value).toMatchObject({ state: 'offline', pending: 1 })
    // Intanto da un altro dispositivo:
    db.tables.get('habits')![1].name = 'Lettura (altrove)'
    db.setOffline(false)
    await refresh()
    expect(state.value.habits.map((h) => h.name)).toEqual(['Acqua (locale)', 'Lettura (altrove)'])
    expect(db.tables.get('habits')?.map((r) => r.name)).toEqual(['Acqua (locale)', 'Lettura (altrove)'])
    expect(syncStatus.value).toMatchObject({ state: 'saved', pending: 0 })
  })

  it('una riga rifiutata non blocca le altre e resta in coda con il motivo', async () => {
    const db = fakeDb({ habits: [habitsRow('h1', 'Acqua', 0), habitsRow('h2', 'Lettura', 1)] })
    const state = await start(db)
    db.rejectWhen((r) => r.name === 'NON VALIDA')
    state.value.habits[0].name = 'Acqua tiepida'
    state.value.habits[1].name = 'NON VALIDA'
    await saveNow()
    expect(db.tables.get('habits')?.map((r) => r.name)).toEqual(['Acqua tiepida', 'Lettura'])
    expect(syncStatus.value).toMatchObject({ state: 'error', pending: 1 })
    expect(syncStatus.value.message).toMatch(/rifiutata.*check constraint/)
    // Correggendo il dato, parte.
    state.value.habits[1].name = 'Lettura breve'
    await saveNow()
    expect(syncStatus.value).toMatchObject({ state: 'saved', pending: 0 })
  })

  it('eliminare un\'abitudine toglie anche le sue righe del registro (prima i figli)', async () => {
    const db = fakeDb({ habits: [habitsRow('h1', 'Acqua', 0)], habit_log: [{ habit_id: 'h1', day: '2026-03-01' }] })
    const state = await start(db)
    db.calls.length = 0
    state.value.habits = []
    delete state.value.log.h1
    await saveNow()
    expect(db.calls).toEqual(['delete habit_log 1', 'delete habits 1'])
  })
})

function habitsRow(id: string, name: string, position: number): Row {
  return { id, position, name, emoji: '💧', color: '--series-1', frequency: 'week', weekdays: [1, 3, 5], target: null, created_on: '2026-01-01', archived: false, updated_at: '2026-01-01T00:00:00+00:00' }
}
