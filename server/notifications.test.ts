import { describe, expect, it } from 'vitest'
import { handleNotifyDispatch, handleNotifyPush, type SendPush, type StoredSubscription } from './notifications'
import { PREFS_KEY } from '../src/modules/notifications/domain/notify'
import type { ApiContext } from './vercel'

type Row = Record<string, unknown>

/** Supabase finto: login del proprietario e le tabelle via REST (filtri eq/gte/lt/not.is.null, paginazione, ignore-duplicates). */
function fakeSupabase(tables: Record<string, Row[]>) {
  const match = (row: Row, q: URLSearchParams) =>
    [...q].every(([k, v]) => {
      if (['select', 'limit', 'offset', 'on_conflict'].includes(k)) return true
      const cell = row[k]
      if (v.startsWith('eq.')) return String(cell) === v.slice(3)
      if (v.startsWith('gte.')) return String(cell) >= v.slice(4)
      if (v.startsWith('lt.')) return String(cell) < v.slice(3)
      if (v === 'not.is.null') return cell != null
      throw new Error(`filtro non gestito: ${k}=${v}`)
    })
  const fetchImpl = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    if (url.pathname === '/auth/v1/token') return Response.json({ access_token: 'acc', refresh_token: 'ref' })
    const table = url.pathname.replace('/rest/v1/', '')
    const rows = (tables[table] ??= [])
    const method = init?.method ?? 'GET'
    if (method === 'GET') {
      const offset = Number(url.searchParams.get('offset') ?? 0)
      return Response.json(rows.filter((r) => match(r, url.searchParams)).slice(offset, offset + Number(url.searchParams.get('limit') ?? 1000)))
    }
    if (method === 'POST') {
      const added = (JSON.parse(String(init?.body)) as Row[]).filter((r) => !rows.some((x) => x.key === r.key))
      rows.push(...added.map((r) => ({ ...r, sent_at: new Date().toISOString() })))
      return Response.json(added)
    }
    if (method === 'DELETE') {
      tables[table] = rows.filter((r) => !match(r, url.searchParams))
      return new Response(null, { status: 204 })
    }
    return new Response(null, { status: 405 })
  }) as typeof fetch
  return { fetchImpl, tables }
}

const env = {
  APP_ACCESS_TOKEN: 'token-app',
  CRON_SECRET: 'segreto-cron',
  VAPID_PUBLIC_KEY: 'BPub',
  VAPID_PRIVATE_KEY: 'priv',
  VITE_SUPABASE_URL: 'https://progetto.supabase.co',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x',
  SUPABASE_OWNER_EMAIL: 'io@example.com',
  SUPABASE_OWNER_PASSWORD: 'password',
}
const ctx = (over: Partial<ApiContext> = {}): ApiContext => ({ method: 'POST', authorization: 'Bearer segreto-cron', env, query: new URLSearchParams(), body: null, ...over })

const phone: StoredSubscription = { endpoint: 'https://push.example/telefono', p256dh: 'k', auth: 'a' }
const prefs = { version: 1, timeZone: 'Europe/Rome', water: { on: true, from: '09:00', to: '21:00', everyMinutes: 120, target: 8 }, tasks: { on: true, at: '08:00' }, deadlines: { on: false, at: '09:00', daysBefore: [] } }

/** Invio finto: registra i messaggi; `fail` simula la risposta del servizio push. */
function fakeSend(fail?: number) {
  const sent: { endpoint: string; title: string; body: string }[] = []
  const send: SendPush = async (sub, payload) => {
    if (fail) throw Object.assign(new Error('push'), { statusCode: fail })
    sent.push({ endpoint: sub.endpoint, ...(JSON.parse(payload) as { title: string; body: string }) })
  }
  return { send, sent }
}

/** 11:05 a Roma (inverno, UTC+1). */
const now = () => new Date('2026-12-22T10:05:00Z')

const world = () =>
  fakeSupabase({
    user_settings: [{ key: PREFS_KEY, value: prefs }],
    push_subscriptions: [{ ...phone }],
    day_entries: [{ day: '2026-12-22', water_glasses: 3 }],
    commitments: [],
    commitment_completions: [],
    notification_log: [],
  })

describe('invio programmato', () => {
  it('richiede il segreto del cron', async () => {
    const { fetchImpl } = world()
    expect((await handleNotifyDispatch(ctx({ authorization: 'Bearer sbagliato' }), { fetchImpl })).status).toBe(401)
    expect((await handleNotifyDispatch(ctx({ env: { ...env, CRON_SECRET: '' } }), { fetchImpl })).status).toBe(503)
    expect((await handleNotifyDispatch(ctx({ method: 'GET' }), { fetchImpl })).status).toBe(405)
  })

  it('invia il promemoria dell’acqua una volta sola', async () => {
    const { fetchImpl, tables } = world()
    const { send, sent } = fakeSend()
    const first = await handleNotifyDispatch(ctx(), { fetchImpl, send, now })
    expect(first).toMatchObject({ status: 200, body: { ok: true, sent: 1, slots: ['water:2026-12-22:11:00'] } })
    expect(sent).toEqual([{ endpoint: phone.endpoint, title: '💧 È ora di bere', body: 'Finora 3 bicchieri su 8: ne mancano 5.', url: '/agenda', tag: 'water' }])
    expect(tables.notification_log.map((r) => r.key)).toEqual(['water:2026-12-22:11:00'])

    const again = await handleNotifyDispatch(ctx(), { fetchImpl, send, now })
    expect(again.body).toMatchObject({ sent: 0, reason: 'nothing_due' })
    expect(sent).toHaveLength(1)
  })

  it('se l’invio non riesce, riprova al giro dopo', async () => {
    const { fetchImpl, tables } = world()
    await handleNotifyDispatch(ctx(), { fetchImpl, send: fakeSend(500).send, now })
    expect(tables.notification_log).toEqual([])
    const { send, sent } = fakeSend()
    await handleNotifyDispatch(ctx(), { fetchImpl, send, now })
    expect(sent).toHaveLength(1)
  })

  it('elimina i dispositivi che il servizio push dà per spariti', async () => {
    const { fetchImpl, tables } = world()
    await handleNotifyDispatch(ctx(), { fetchImpl, send: fakeSend(410).send, now })
    expect(tables.push_subscriptions).toEqual([])
  })

  it('obiettivo d’acqua raggiunto: niente notifica, e non si ricontrolla', async () => {
    const { fetchImpl, tables } = world()
    tables.day_entries[0].water_glasses = 8
    const { send, sent } = fakeSend()
    expect((await handleNotifyDispatch(ctx(), { fetchImpl, send, now })).body).toMatchObject({ sent: 0 })
    expect(sent).toEqual([])
    expect(tables.notification_log.map((r) => r.key)).toEqual(['water:2026-12-22:11:00'])
  })

  it('senza preferenze o dispositivi non fa nulla', async () => {
    const empty = fakeSupabase({ user_settings: [], push_subscriptions: [] })
    expect((await handleNotifyDispatch(ctx(), { fetchImpl: empty.fetchImpl, send: fakeSend().send, now })).body).toMatchObject({ ok: true, reason: 'not_set' })
    const { fetchImpl, tables } = world()
    tables.push_subscriptions = []
    expect((await handleNotifyDispatch(ctx(), { fetchImpl, send: fakeSend().send, now })).body).toMatchObject({ ok: true, reason: 'no_devices' })
  })

  it('senza chiavi VAPID spiega cosa configurare', async () => {
    const { fetchImpl } = world()
    const res = await handleNotifyDispatch(ctx({ env: { ...env, VAPID_PRIVATE_KEY: '' } }), { fetchImpl })
    expect(res).toMatchObject({ status: 503, body: { code: 'push_not_configured' } })
  })
})

describe('API per l’app', () => {
  const app = (over: Partial<ApiContext> = {}) => ctx({ authorization: 'Bearer token-app', ...over })

  it('restituisce la chiave pubblica solo con il token dell’app', async () => {
    expect(await handleNotifyPush(app({ method: 'GET' }))).toEqual({ status: 200, body: { ok: true, publicKey: 'BPub', scheduled: true } })
    expect((await handleNotifyPush(app({ method: 'GET', authorization: 'Bearer segreto-cron' }))).status).toBe(401)
  })

  it('notifica di prova al dispositivo indicato', async () => {
    const { fetchImpl } = world()
    const { send, sent } = fakeSend()
    expect((await handleNotifyPush(app({ body: { action: 'test', endpoint: phone.endpoint } }), { fetchImpl, send })).status).toBe(200)
    expect(sent.map((s) => s.title)).toEqual(['🔔 Notifiche attive'])
    expect((await handleNotifyPush(app({ body: { action: 'test', endpoint: 'https://push.example/altro' } }), { fetchImpl, send })).status).toBe(404)
    expect((await handleNotifyPush(app({ body: { action: 'test', endpoint: 'javascript:x' } }), { fetchImpl, send })).status).toBe(400)
  })
})
