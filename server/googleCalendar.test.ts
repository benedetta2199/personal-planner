import { describe, expect, it } from 'vitest'
import { GoogleCalendar, handleGoogleCalendar, syncPlannerCalendar } from './googleCalendar'
import { PLANNER_CALENDAR, plannerEvents, type PlannerEvent } from '../src/modules/agenda/domain/gcal'
import type { Commitment } from '../src/modules/agenda/domain/recurrence'

type Ev = { id: string; status?: string; summary?: string; start?: unknown; end?: unknown; htmlLink?: string; colorId?: string; attendees?: unknown[]; extendedProperties?: { private?: Record<string, string> } }

/** Google Calendar finto, in memoria: calendari, eventi e le chiamate ricevute. */
function fakeGoogle(opts: { calendars?: { id: string; summary: string; accessRole?: string; backgroundColor?: string; hidden?: boolean }[]; events?: Record<string, Ev[]>; status?: number; error?: string } = {}) {
  const calendars = opts.calendars ?? [{ id: 'primary@x', summary: 'Me', accessRole: 'owner', backgroundColor: '#039be5' }]
  const events: Record<string, Ev[]> = opts.events ?? {}
  const calls: string[] = []
  let seq = 0
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
  const fetchImpl = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const method = init?.method ?? 'GET'
    const path = decodeURIComponent(url.pathname.replace('/calendar/v3', ''))
    calls.push(`${method} ${path}`)
    if (opts.status) return new Response(opts.error ?? '', { status: opts.status })
    const body = init?.body ? JSON.parse(String(init.body)) : null
    if (path === '/users/me/calendarList') return json({ items: calendars })
    if (path === '/calendars' && method === 'POST') {
      const id = `planner${++seq}@group`
      calendars.push({ id, summary: body.summary, accessRole: 'owner' })
      return json({ id })
    }
    const m = /^\/calendars\/([^/]+)\/events(?:\/(.+))?$/.exec(path)
    if (m) {
      const list = (events[m[1]] ??= [])
      if (!m[2] && method === 'GET') {
        const only = url.searchParams.get('privateExtendedProperty')
        return json({ items: only ? list.filter((e) => e.extendedProperties?.private?.gp === '1') : list })
      }
      if (!m[2] && method === 'POST') {
        const ev = { ...body, id: `e${++seq}` }
        list.push(ev)
        return json(ev)
      }
      const at = list.findIndex((e) => e.id === m[2])
      if (at < 0) return new Response('', { status: 404 })
      if (method === 'PUT') return json((list[at] = { ...body, id: m[2] }))
      if (method === 'DELETE') {
        list.splice(at, 1)
        return new Response(null, { status: 204 })
      }
    }
    return new Response('', { status: 400 })
  }) as typeof fetch
  const cal = new GoogleCalendar({ getAccessToken: async () => ({ token: 't' }) } as never, fetchImpl)
  return { cal, calendars, events, calls }
}

const commitment = (over: Partial<Commitment>): Commitment => ({
  id: 'c1',
  title: 'Revisione',
  category: 'car',
  start: '2027-02-01',
  repeat: { unit: 'year', every: 2 },
  mode: 'fixed',
  remindDays: 0,
  createdAt: '2026-01-01T00:00:00Z',
  ...over,
})
const desired = (...cs: Partial<Commitment>[]): PlannerEvent[] => plannerEvents(cs.map(commitment), [], '2026-12-14')

describe('syncPlannerCalendar', () => {
  it('crea il calendario la prima volta e poi gli eventi', async () => {
    const g = fakeGoogle()
    const res = await syncPlannerCalendar(g.cal, desired({ id: 'a' }, { id: 'b' }), 'Europe/Rome')
    expect(res).toEqual({ created: 2, updated: 0, deleted: 0 })
    const planner = g.calendars.find((c) => c.summary === PLANNER_CALENDAR)!
    expect(g.events[planner.id]).toHaveLength(2)
    expect(g.events[planner.id][0]).toMatchObject({ start: { date: '2027-02-01' }, recurrence: ['RRULE:FREQ=YEARLY;INTERVAL=2'], transparency: 'transparent' })
  })

  it('rimandando lo stesso elenco non tocca niente; aggiorna i cambiati e cancella i tolti', async () => {
    const g = fakeGoogle()
    await syncPlannerCalendar(g.cal, desired({ id: 'a' }, { id: 'b' }), 'Europe/Rome')
    expect(await syncPlannerCalendar(g.cal, desired({ id: 'a' }, { id: 'b' }), 'Europe/Rome')).toEqual({ created: 0, updated: 0, deleted: 0 })
    expect(await syncPlannerCalendar(g.cal, desired({ id: 'a', title: 'Revisione auto' }), 'Europe/Rome')).toEqual({ created: 0, updated: 1, deleted: 1 })
    expect(g.calendars.filter((c) => c.summary === PLANNER_CALENDAR)).toHaveLength(1)
  })

  it('non tocca gli eventi aggiunti a mano nel calendario del planner e cancella i doppioni', async () => {
    const own: Ev = { id: 'manual', summary: 'Mio' }
    const dup = (id: string): Ev => ({ id, extendedProperties: { private: { gp: '1', key: 'a', hash: 'old' } } })
    const g = fakeGoogle({
      calendars: [{ id: 'p@group', summary: PLANNER_CALENDAR, accessRole: 'owner' }],
      events: { 'p@group': [own, dup('d1'), dup('d2')] },
    })
    const res = await syncPlannerCalendar(g.cal, desired({ id: 'a' }), 'Europe/Rome')
    expect(res).toEqual({ created: 0, updated: 1, deleted: 1 })
    expect(g.events['p@group'].map((e) => e.id).sort()).toEqual(['d1', 'manual'])
  })
})

describe('handleGoogleCalendar', () => {
  const env = { APP_ACCESS_TOKEN: 'segreto' }
  const ctx = (over: object) => ({ method: 'GET', authorization: 'Bearer segreto', env, query: new URLSearchParams(), body: null, ...over })

  it('chiede il token dell’app', async () => {
    const g = fakeGoogle()
    const res = await handleGoogleCalendar(ctx({ authorization: undefined }), () => g.cal)
    expect(res.status).toBe(401)
  })

  it('legge gli eventi dei calendari visibili, senza quello del planner, i rifiutati e i nascosti', async () => {
    const g = fakeGoogle({
      calendars: [
        { id: 'me', summary: 'Me', accessRole: 'owner', backgroundColor: '#039be5' },
        { id: 'p', summary: PLANNER_CALENDAR, accessRole: 'owner' },
        { id: 'h', summary: 'Nascosto', hidden: true },
      ],
      events: {
        me: [
          { id: '1', summary: 'Riunione', start: { dateTime: '2026-12-14T09:00:00+01:00' }, end: { dateTime: '2026-12-14T10:00:00+01:00' }, htmlLink: 'https://calendar.google.com/x' },
          { id: '2', summary: 'Rifiutata', start: { date: '2026-12-14' }, end: { date: '2026-12-15' }, attendees: [{ self: true, responseStatus: 'declined' }] },
          { id: '3', summary: 'Fuori', start: { date: '2027-03-01' }, end: { date: '2027-03-02' } },
        ],
        p: [{ id: '4', summary: 'Del planner', start: { date: '2026-12-14' }, end: { date: '2026-12-15' } }],
        h: [{ id: '5', summary: 'Nascosto', start: { date: '2026-12-14' }, end: { date: '2026-12-15' } }],
      },
    })
    const res = await handleGoogleCalendar(ctx({ query: new URLSearchParams({ from: '2026-12-01', to: '2026-12-31' }) }), () => g.cal)
    expect(res.status).toBe(200)
    const events = (res.body as { events: { title: string; time: string | null; calendar: string }[] }).events
    expect(events).toEqual([expect.objectContaining({ title: 'Riunione', time: '09:00', calendar: 'Me', start: '2026-12-14' })])
  })

  it('passa all’interfaccia solo link https e colori #rrggbb', async () => {
    const g = fakeGoogle({
      calendars: [{ id: 'me', summary: 'Me', accessRole: 'owner', backgroundColor: 'red;background:url(x)' }],
      events: {
        me: [
          { id: '1', summary: 'Buono', start: { date: '2026-12-14' }, end: { date: '2026-12-15' }, htmlLink: 'https://calendar.google.com/x' },
          { id: '2', summary: 'Cattivo', start: { date: '2026-12-14' }, end: { date: '2026-12-15' }, htmlLink: 'javascript:alert(1)' },
        ],
      },
    })
    const res = await handleGoogleCalendar(ctx({ query: new URLSearchParams({ from: '2026-12-01', to: '2026-12-31' }) }), () => g.cal)
    const events = (res.body as { events: { title: string; link: string | null; color: string }[] }).events
    expect(events.map(({ title, link, color }) => ({ title, link, color }))).toEqual([
      { title: 'Buono', link: 'https://calendar.google.com/x', color: '#4285f4' },
      { title: 'Cattivo', link: null, color: '#4285f4' },
    ])
  })

  it('usa il colore del singolo evento, altrimenti quello del calendario', async () => {
    const g = fakeGoogle({
      calendars: [{ id: 'me', summary: 'Me', accessRole: 'owner', backgroundColor: '#9fe1e7' }],
      events: {
        me: [
          { id: '1', summary: 'Pomodoro', colorId: '11', start: { date: '2026-12-14' }, end: { date: '2026-12-15' } },
          { id: '2', summary: 'Del calendario', start: { date: '2026-12-14' }, end: { date: '2026-12-15' } },
          { id: '3', summary: 'Sconosciuto', colorId: '99', start: { date: '2026-12-14' }, end: { date: '2026-12-15' } },
        ],
      },
    })
    const res = await handleGoogleCalendar(ctx({ query: new URLSearchParams({ from: '2026-12-01', to: '2026-12-31' }) }), () => g.cal)
    const events = (res.body as { events: { title: string; color: string }[] }).events
    expect(Object.fromEntries(events.map((e) => [e.title, e.color]))).toEqual({ Pomodoro: '#d50000', 'Del calendario': '#9fe1e7', Sconosciuto: '#9fe1e7' })
  })

  it('rifiuta eventi malformati e intervalli non validi', async () => {
    const g = fakeGoogle()
    expect((await handleGoogleCalendar(ctx({ method: 'POST', body: { events: [{ key: 'x' }] } }), () => g.cal)).status).toBe(400)
    expect((await handleGoogleCalendar(ctx({ query: new URLSearchParams({ from: '2026-12-31', to: '2026-12-01' }) }), () => g.cal)).status).toBe(400)
  })

  it('spiega cosa fare se il token Google non ha il permesso del calendario', async () => {
    const g = fakeGoogle({ status: 403, error: '{"error":{"message":"Request had insufficient authentication scopes."}}' })
    const res = await handleGoogleCalendar(ctx({ query: new URLSearchParams({ from: '2026-12-01', to: '2026-12-31' }) }), () => g.cal)
    expect(res.status).toBe(403)
    expect(res.body).toMatchObject({ code: 'calendar_scope' })
  })

  it('senza credenziali Google risponde «non configurato»', async () => {
    const res = await handleGoogleCalendar(ctx({ query: new URLSearchParams({ from: '2026-12-01', to: '2026-12-31' }) }))
    expect(res).toMatchObject({ status: 503, body: { code: 'not_configured' } })
  })
})
