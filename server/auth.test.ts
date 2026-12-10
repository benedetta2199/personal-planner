import { describe, expect, it, vi } from 'vitest'
import { handleAuthCheck, supabaseBaseUrl } from './auth'

const env = { APP_ACCESS_TOKEN: 'segreto' }

const dbEnv = {
  ...env,
  VITE_SUPABASE_URL: 'https://progetto.supabase.co/rest/v1/',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x',
  SUPABASE_OWNER_EMAIL: 'io@example.com',
  SUPABASE_OWNER_PASSWORD: 'password-lunga',
}

const reply = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch

describe('handleAuthCheck', () => {
  it('accetta il token corretto', async () => {
    expect(await handleAuthCheck({ method: 'POST', authorization: 'Bearer segreto', env })).toEqual({ status: 200, body: { ok: true } })
  })
  it('rifiuta un token errato o mancante', async () => {
    expect((await handleAuthCheck({ method: 'POST', authorization: 'Bearer altro', env })).status).toBe(401)
    expect((await handleAuthCheck({ method: 'POST', env })).status).toBe(401)
  })
  it('segnala il token non configurato', async () => {
    expect((await handleAuthCheck({ method: 'POST', authorization: 'Bearer x', env: {} })).status).toBe(503)
  })
  it('accetta solo POST', async () => {
    expect((await handleAuthCheck({ method: 'GET', authorization: 'Bearer segreto', env })).status).toBe(405)
  })
})

describe('handleAuthCheck con il database', () => {
  it('con il token giusto accede come proprietario e restituisce la sessione', async () => {
    const fetchImpl = reply(200, { access_token: 'acc', refresh_token: 'ref', user: {} })
    const result = await handleAuthCheck({ method: 'POST', authorization: 'Bearer segreto', env: dbEnv, fetchImpl })
    expect(result).toEqual({ status: 200, body: { ok: true, session: { access_token: 'acc', refresh_token: 'ref' } } })
    const [url, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(url).toBe('https://progetto.supabase.co/auth/v1/token?grant_type=password')
    expect(init.headers).toMatchObject({ apikey: 'sb_publishable_x' })
    expect(JSON.parse(init.body)).toEqual({ email: 'io@example.com', password: 'password-lunga' })
  })
  it('con il token sbagliato non contatta il database', async () => {
    const fetchImpl = reply(200, {})
    expect((await handleAuthCheck({ method: 'POST', authorization: 'Bearer altro', env: dbEnv, fetchImpl })).status).toBe(401)
    expect(fetchImpl).not.toHaveBeenCalled()
  })
  it('con credenziali del proprietario errate il login riesce e segnala il problema', async () => {
    const fetchImpl = reply(400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' })
    const { status, body } = await handleAuthCheck({ method: 'POST', authorization: 'Bearer segreto', env: dbEnv, fetchImpl })
    expect(status).toBe(200)
    expect(body).toMatchObject({ ok: true, dbError: { code: 'db_login_failed' } })
    expect(body.ok && body.session).toBeFalsy()
    expect(body.ok && body.dbError?.message).toContain('Invalid login credentials')
  })
  it('con il database irraggiungibile il login riesce e segnala il problema', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('fetch failed')
    }) as unknown as typeof fetch
    expect((await handleAuthCheck({ method: 'POST', authorization: 'Bearer segreto', env: dbEnv, fetchImpl })).body).toMatchObject({ ok: true, dbError: { code: 'db_unavailable' } })
  })
  it('richiede URL e chiave pubblica se il proprietario è configurato', async () => {
    const { VITE_SUPABASE_URL: _, ...partial } = dbEnv
    expect((await handleAuthCheck({ method: 'POST', authorization: 'Bearer segreto', env: partial })).body).toMatchObject({ ok: true, dbError: { code: 'db_not_configured' } })
  })
})

describe('supabaseBaseUrl', () => {
  it('toglie /rest/v1 e le barre finali', () => {
    expect(supabaseBaseUrl('https://abc.supabase.co/rest/v1/')).toBe('https://abc.supabase.co')
    expect(supabaseBaseUrl(' https://abc.supabase.co/ ')).toBe('https://abc.supabase.co')
    expect(supabaseBaseUrl(undefined)).toBe('')
  })
})
