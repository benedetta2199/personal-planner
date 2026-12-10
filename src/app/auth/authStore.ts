/**
 * Accesso all'app: il token APP_ACCESS_TOKEN viene chiesto una sola volta nella pagina di login,
 * verificato dal server e salvato in localStorage. Tutte le chiamate all'API lo leggono da qui.
 * Il logout elimina il token da localStorage (i dati salvati nel browser restano).
 *
 * Con il database configurato, la stessa verifica restituisce anche la sessione Supabase
 * (vedi server/auth.ts): il login resta il solo token.
 */
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { readJson, removeKey, writeJson } from '@/core/utils/storage'
import { db } from '@/core/db/supabase'

export const TOKEN_KEY = 'gp.accessToken'
const TIMEOUT_MS = 20_000

export class AuthError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

interface DbSession {
  access_token: string
  refresh_token: string
}

interface Verified {
  /** Sessione del database; null se non configurato o non raggiungibile. */
  session: DbSession | null
  /** Perché manca la sessione, se il database è configurato ma l'accesso non è riuscito. */
  dbError: string | null
}

/** Verifica il token sul server; restituisce anche la sessione del database, se configurato. */
async function verify(token: string): Promise<Verified> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  let res: Response
  try {
    res = await fetch('/api/auth/check', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, signal: controller.signal })
  } catch (e) {
    const aborted = (e as Error).name === 'AbortError'
    throw new AuthError(aborted ? 'timeout' : 'network', aborted ? 'Il server non ha risposto in tempo.' : 'Impossibile contattare il server.')
  } finally {
    clearTimeout(timer)
  }
  const data = (await res.json().catch(() => null)) as
    | { ok: boolean; code?: string; message?: string; session?: DbSession; dbError?: { message?: string } }
    | null
  if (!data) throw new AuthError('unavailable', `Servizio di accesso non raggiungibile (HTTP ${res.status}).`)
  if (!data.ok) throw new AuthError(data.code ?? 'unknown', data.message ?? 'Accesso non riuscito.')
  return { session: data.session ?? null, dbError: data.dbError ? (data.dbError.message ?? 'Database non raggiungibile.') : null }
}

async function openDbSession(session: DbSession): Promise<void> {
  if (!db) return
  const { error } = await db.auth.setSession(session)
  if (error) throw new AuthError('db_session', `Sessione del database non valida: ${error.message}`)
}

export const useAuthStore = defineStore('auth', () => {
  const token = ref<string>((readJson<string>(TOKEN_KEY) ?? '').trim())
  const isAuthenticated = computed(() => !!token.value)
  /** Ultimo errore nel collegamento al database (il login con il token resta valido). */
  const dbError = ref<string | null>(null)

  /**
   * Verifica il token sul server e, se valido, lo salva per le sessioni successive.
   * Un problema del database non blocca l'accesso: finisce in `dbError`.
   */
  async function login(input: string): Promise<void> {
    const value = input.trim()
    if (!value) throw new AuthError('empty', 'Inserisci il token di accesso.')
    const { session, dbError: problem } = await verify(value)
    token.value = value
    writeJson(TOKEN_KEY, value)
    dbError.value = problem
    if (session) {
      try {
        await openDbSession(session)
      } catch (e) {
        dbError.value = (e as Error).message
      }
    }
  }

  let pending: Promise<boolean> | null = null
  /**
   * Sessione del database pronta? Sui dispositivi già collegati prima del database (o se la
   * sessione è scaduta) la ottiene di nuovo con il token salvato, senza rifare il login.
   * False se il database non è configurato o non raggiungibile (dettagli in `dbError`).
   */
  function ensureDbSession(): Promise<boolean> {
    if (!db || !token.value) return Promise.resolve(false)
    pending ??= (async () => {
      try {
        const { data } = await db.auth.getSession()
        if (data.session) {
          dbError.value = null
          return true
        }
        const { session, dbError: problem } = await verify(token.value)
        if (!session) {
          dbError.value = problem
          return false
        }
        await openDbSession(session)
        dbError.value = null
        return true
      } catch (e) {
        dbError.value = (e as Error).message
        return false
      } finally {
        pending = null
      }
    })()
    return pending
  }

  function logout() {
    token.value = ''
    removeKey(TOKEN_KEY)
    dbError.value = null
    void db?.auth.signOut({ scope: 'local' })
  }

  return { token, isAuthenticated, dbError, login, ensureDbSession, logout }
})
