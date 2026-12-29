import { describe, expect, it } from 'vitest'
import { handleNotifyAction, handleNotifyDispatch, handleNotifyPush, signAction, type PushPayload, type SendPush, type StoredSubscription } from './notifications'
import { PREFS_KEY } from '../src/modules/notifications/domain/notify'
import type { ApiContext } from './vercel'

type Row = Record<string, unknown>

/** Supabase finto: login del proprietario e le tabelle via REST (filtri eq/gte/lt/not.is.null, paginazione, upsert con on_conflict). */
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
      const conflict = (url.searchParams.get('on_conflict') ?? '').split(',').filter((c) => c && c !== 'user_id')
      const prefer = new Headers(init?.headers).get('Prefer') ?? ''
      const added: Row[] = []
      for (const r of JSON.parse(String(init?.body)) as Row[]) {
        const old = rows.find((x) => conflict.length > 0 && conflict.every((c) => String(x[c]) === String(r[c])))
        if (old && prefer.includes('merge-duplicates')) Object.assign(old, r)
        if (old) continue
        const row = table === 'notification_log' ? { ...r, sent_at: new Date().toISOString() } : { ...r }
        rows.push(row)
        added.push(row)
      }
      return prefer.includes('return=minimal') ? new Response(null, { status: 201 }) : Response.json(added)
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
  const sent: (PushPayload & { endpoint: string })[] = []
  const send: SendPush = async (sub, payload) => {
    if (fail) throw Object.assign(new Error('push'), { statusCode: fail })
    sent.push({ endpoint: sub.endpoint, ...(JSON.parse(payload) as PushPayload) })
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
    expect(sent).toEqual([
      {
        endpoint: phone.endpoint,
        title: '💧 È ora di bere',
        body: 'Finora 3 bicchieri su 8: ne mancano 5.',
        url: '/agenda?sezione=food',
        tag: 'water',
        actions: [{ action: 'a0', title: '💧 Bevuto un bicchiere', token: expect.any(String) }],
      },
    ])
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

describe('pulsanti delle notifiche', () => {
  const vapid = { subject: 'https://planner.example', publicKey: 'BPub', privateKey: 'priv' }
  /** Il service worker rimanda il token, senza il token dell'app. */
  const press = (token: string, over: Partial<ApiContext> = {}) => ctx({ authorization: undefined, body: { token }, ...over })
  const taskRow = (id: string, title: string) => ({
    id, kind: 'task', title, category: '', start_on: '2026-12-22', end_on: null, repeat_unit: 'none', repeat_every: 1,
    repeat_weekdays: null, mode: 'fixed', remind_days: 0, until_on: null, paused: false, created_at: `2026-12-01T00:00:0${id}Z`,
  })

  it('acqua: un bicchiere in più, una volta sola per pulsante', async () => {
    const { fetchImpl, tables } = world()
    const { send, sent } = fakeSend()
    await handleNotifyDispatch(ctx(), { fetchImpl, send, now })
    const token = sent[0].actions![0].token

    const first = await handleNotifyAction(press(token), { fetchImpl, now })
    expect(first).toMatchObject({ status: 200, body: { ok: true, notice: { title: '💧 Segnato', body: '4 bicchieri su 8: ne mancano 4.', url: '/agenda?sezione=food', tag: 'water', close: true } } })
    expect(tables.day_entries).toEqual([{ day: '2026-12-22', water_glasses: 4 }])

    const again = await handleNotifyAction(press(token), { fetchImpl, now })
    expect(again.body).toMatchObject({ notice: { title: '💧 Già segnato' } })
    expect(tables.day_entries[0].water_glasses).toBe(4)
  })

  it('acqua: crea la giornata se non c’è e festeggia l’obiettivo', async () => {
    const { fetchImpl, tables } = world()
    tables.day_entries = []
    const res = await handleNotifyAction(press(signAction({ kind: 'water', day: '2026-12-22' }, vapid, now())), { fetchImpl, now })
    expect(tables.day_entries).toEqual([{ day: '2026-12-22', water_glasses: 1 }])
    expect(res.body).toMatchObject({ notice: { body: '1 bicchiere su 8: ne mancano 7.' } })

    tables.day_entries[0].water_glasses = 7
    const goal = await handleNotifyAction(press(signAction({ kind: 'water', day: '2026-12-22' }, vapid, now())), { fetchImpl, now })
    expect(goal.body).toMatchObject({ notice: { title: '🎉 Obiettivo dell’acqua raggiunto', body: '8 bicchieri su 8. Ottimo!' } })
  })

  it('task: segna fatto e la notifica mostra quelli che restano, con i loro pulsanti', async () => {
    const { fetchImpl, tables } = world()
    tables.commitments = [taskRow('1', 'Bolletta'), taskRow('2', 'Revisione')]
    const done = await handleNotifyAction(press(signAction({ kind: 'done', id: '1', due: '2026-12-22' }, vapid, now())), { fetchImpl, now })
    expect(tables.commitment_completions).toEqual([{ commitment_id: '1', due_on: '2026-12-22', done_on: '2026-12-22' }])
    const notice = (done.body as { notice: PushPayload }).notice
    expect(notice).toMatchObject({ title: '✓ Fatto: Bolletta', body: 'Revisione', url: '/agenda?sezione=impegni', tag: 'tasks', close: false })
    expect(notice.actions).toEqual([{ action: 'a0', title: '✓ Revisione', token: expect.any(String) }])

    const last = await handleNotifyAction(press(notice.actions![0].token), { fetchImpl, now })
    expect(last.body).toMatchObject({ notice: { title: '✓ Fatto: Revisione', body: 'Per oggi non resta altro. 🎉', close: true } })
    expect(tables.commitment_completions).toHaveLength(2)
  })

  it('rifiuta token falsi, scaduti o firmati con altre chiavi', async () => {
    const { fetchImpl, tables } = world()
    const token = signAction({ kind: 'water', day: '2026-12-22' }, vapid, now())
    const [data, mac] = token.split('.')
    const forged = `${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(data, 'base64url').toString()), day: '2026-12-21' })).toString('base64url')}.${mac}`
    const later = () => new Date(now().getTime() + 25 * 3_600_000)
    const otherKeys = signAction({ kind: 'water', day: '2026-12-22' }, { ...vapid, privateKey: 'altra' }, now())
    for (const [t, at] of [[forged, now], [token, later], [otherKeys, now], ['abc', now]] as const) {
      expect(await handleNotifyAction(press(t), { fetchImpl, now: at })).toMatchObject({ status: 401, body: { code: 'action_expired' } })
    }
    expect(tables.day_entries[0].water_glasses).toBe(3)
    expect((await handleNotifyAction(press(''), { fetchImpl, now })).status).toBe(400)
    expect((await handleNotifyAction(press(token, { method: 'GET' }), { fetchImpl, now })).status).toBe(405)
  })
})
