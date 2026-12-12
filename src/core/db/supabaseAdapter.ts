import type { SupabaseClient } from '@supabase/supabase-js'
import { DbError, type DbAdapter, type Row, type TableDef } from './tableSync'

/** Supabase restituisce al massimo 1000 righe per richiesta: si legge a pagine. */
const PAGE = 1000
/** Chiavi per richiesta di eliminazione (finiscono nell'indirizzo, che ha un limite di lunghezza). */
const DELETE_CHUNK = 100

interface PgError {
  message: string
  code?: string
}

function toDbError(error: PgError, status: number): DbError {
  const msg = error.message ?? 'Errore del database.'
  if (!status || /failed to fetch|network|load failed|fetch failed/i.test(msg)) return new DbError('Senza connessione con il database.', 'network')
  if (status === 401 || error.code === 'PGRST301' || error.code === 'PGRST303' || /jwt/i.test(msg)) return new DbError('Sessione del database scaduta.', 'auth')
  return new DbError(msg, error.code || String(status))
}

/** Tabelle Supabase per il motore di sincronizzazione: ogni riga inviata riceve l'utente della sessione. */
export function supabaseAdapter(client: SupabaseClient): DbAdapter {
  async function userId(): Promise<string> {
    const { data } = await client.auth.getSession()
    const id = data.session?.user.id
    if (!id) throw new DbError('Sessione del database assente.', 'auth')
    return id
  }

  return {
    async select(t: TableDef) {
      const out: Row[] = []
      for (let from = 0; ; from += PAGE) {
        let q = client.from(t.name).select('*')
        for (const [k, v] of Object.entries(t.filter ?? {})) q = q.eq(k, v)
        for (const k of t.key) q = q.order(k)
        const { data, error, status } = await q.range(from, from + PAGE - 1)
        if (error) throw toDbError(error, status)
        out.push(...((data ?? []) as Row[]))
        if (!data || data.length < PAGE) return out
      }
    },

    async upsert(t: TableDef, rows: Row[]) {
      const user_id = await userId()
      const { error, status } = await client.from(t.name).upsert(
        rows.map((r) => ({ ...r, user_id })),
        { onConflict: t.conflict ?? t.key.join(',') },
      )
      if (error) throw toDbError(error, status)
    },

    async remove(t: TableDef, keys: Row[]) {
      if (t.key.length === 1) {
        const col = t.key[0]
        for (let i = 0; i < keys.length; i += DELETE_CHUNK) {
          const { error, status } = await client.from(t.name).delete().in(col, keys.slice(i, i + DELETE_CHUNK).map((k) => k[col]))
          if (error) throw toDbError(error, status)
        }
        return
      }
      for (const k of keys) {
        const { error, status } = await client.from(t.name).delete().match(k as Record<string, string>)
        if (error) throw toDbError(error, status)
      }
    },
  }
}
