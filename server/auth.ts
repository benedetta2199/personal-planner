import { checkAccess } from './access.js'

export interface AuthRequest {
  method: string
  authorization?: string
  env: Record<string, string | undefined>
  fetchImpl?: typeof fetch
}

/** Sessione del database (Supabase) che il browser usa per leggere e scrivere i dati. */
export interface DbSession {
  access_token: string
  refresh_token: string
}

export type AuthBody =
  | { ok: true; session?: DbSession; dbError?: { code: string; message: string } }
  | { ok: false; code: string; message: string }

const fail = (status: number, code: string, message: string) => ({ status, body: { ok: false, code, message } as AuthBody })
/** Token valido ma database non raggiungibile: il login riesce, il problema viene mostrato a parte. */
const dbFail = (code: string, message: string) => ({ status: 200, body: { ok: true, dbError: { code, message } } as AuthBody })

/** URL del progetto Supabase senza «/rest/v1» o barre finali (si accetta anche l'indirizzo dell'API). */
export const supabaseBaseUrl = (raw: string | undefined) =>
  (raw ?? '').trim().replace(/\/+$/, '').replace(/\/rest\/v1$/, '')

export type OwnerLogin =
  | { ok: true; url: string; key: string; session: DbSession }
  | { ok: false; code: 'db_not_configured' | 'db_unavailable' | 'db_login_failed'; message: string }

/**
 * Accesso a Supabase come utente proprietario (SUPABASE_OWNER_EMAIL / SUPABASE_OWNER_PASSWORD), con la
 * chiave pubblica: tutto resta soggetto alla Row Level Security. Null se il database non è configurato.
 */
export async function ownerLogin(env: Record<string, string | undefined>, fetchImpl: typeof fetch = fetch): Promise<OwnerLogin | null> {
  const email = env.SUPABASE_OWNER_EMAIL?.trim()
  const password = env.SUPABASE_OWNER_PASSWORD
  if (!email || !password) return null

  const url = supabaseBaseUrl(env.SUPABASE_URL ?? env.VITE_SUPABASE_URL)
  const key = (env.SUPABASE_PUBLISHABLE_KEY ?? env.VITE_SUPABASE_PUBLISHABLE_KEY)?.trim()
  if (!/^https?:\/\/\S+$/.test(url) || !key) {
    return { ok: false, code: 'db_not_configured', message: 'Configura VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY per collegare il database.' }
  }

  let res: Response
  try {
    res = await fetchImpl(`${url}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    })
  } catch {
    return { ok: false, code: 'db_unavailable', message: 'Impossibile contattare il database (Supabase).' }
  }
  const data = (await res.json().catch(() => null)) as Record<string, unknown> | null
  const access = data?.access_token
  const refresh = data?.refresh_token
  if (!res.ok || typeof access !== 'string' || typeof refresh !== 'string') {
    const reason = data?.msg ?? data?.error_description ?? data?.message
    return {
      ok: false,
      code: 'db_login_failed',
      message: `Accesso al database non riuscito: controlla SUPABASE_OWNER_EMAIL e SUPABASE_OWNER_PASSWORD${typeof reason === 'string' ? ` (${reason})` : ''}.`,
    }
  }
  return { ok: true, url, key, session: { access_token: access, refresh_token: refresh } }
}

/**
 * Verifica il token di accesso (APP_ACCESS_TOKEN) usato per il login dell'app.
 *
 * Se è configurato il database (SUPABASE_OWNER_EMAIL e SUPABASE_OWNER_PASSWORD), con il token
 * giusto il server accede a Supabase con l'utente proprietario e restituisce la sessione:
 * il login resta il solo token, il browser riceve le chiavi per i propri dati (protetti
 * dalla Row Level Security). Senza quelle variabili risponde come prima, senza sessione.
 * Se il database non risponde o rifiuta l'accesso, il login riesce lo stesso e `dbError`
 * spiega il problema (l'app lo mostra come avviso).
 */
export async function handleAuthCheck(req: AuthRequest): Promise<{ status: number; body: AuthBody }> {
  if (req.method !== 'POST') return fail(405, 'method_not_allowed', 'Metodo non consentito.')
  const denied = checkAccess(req.env, req.authorization, 'Configura APP_ACCESS_TOKEN sul server per poter accedere.')
  if (denied) return fail(denied.status, denied.code, denied.message)

  const login = await ownerLogin(req.env, req.fetchImpl)
  if (!login) return { status: 200, body: { ok: true } }
  if (!login.ok) return dbFail(login.code, login.message)
  return { status: 200, body: { ok: true, session: login.session } }
}
