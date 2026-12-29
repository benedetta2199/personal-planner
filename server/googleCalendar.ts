import { OAuth2Client } from 'google-auth-library'
import { checkAccess } from './access.js'
import type { ApiContext, ApiResult } from './vercel.js'
import { eventHash, googleSpan, isPlannerEvent, PLANNER_CALENDAR, type GoogleEvent, type GoogleTime, type PlannerEvent } from '../src/modules/agenda/domain/gcal.js'

/**
 * Google Calendar con il tuo account (le stesse credenziali OAuth dei cedolini, con il permesso «calendar»):
 *
 *   GET  /api/agenda/google?from=aaaa-mm-gg&to=aaaa-mm-gg&tz=Europe/Rome
 *        → { ok, events: GoogleEvent[] }   eventi dei tuoi calendari visibili, tranne quello del planner
 *   POST /api/agenda/google  { events: PlannerEvent[] }
 *        → { ok, created, updated, deleted }   allinea il calendario «Growth Planner» a quegli eventi
 *
 * Il calendario del planner si crea da solo la prima volta. Gli eventi che contiene sono solo quelli
 * dell'app (riconosciuti dalla proprietà privata gp=1): quelli aggiunti a mano lì non vengono toccati.
 */

const API = 'https://www.googleapis.com/calendar/v3'
const MAX_EVENTS = 3000
const MAX_RANGE_DAYS = 400

export class CalendarError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 502,
    /** Stato HTTP restituito da Google, se l'errore viene da una sua risposta. */
    public readonly googleStatus?: number,
  ) {
    super(message)
  }
}

const fail = (status: number, code: string, message: string): ApiResult => ({ status, body: { ok: false, code, message } })

function clientFromEnv(env: Record<string, string | undefined>): OAuth2Client {
  const clientId = env.GOOGLE_OAUTH_CLIENT_ID?.trim()
  const clientSecret = env.GOOGLE_OAUTH_CLIENT_SECRET?.trim()
  const refreshToken = env.GOOGLE_OAUTH_REFRESH_TOKEN?.trim()
  if (!clientId || !clientSecret || !refreshToken) {
    throw new CalendarError('not_configured', 'Google Calendar non è collegato: servono GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET e GOOGLE_OAUTH_REFRESH_TOKEN.', 503)
  }
  const client = new OAuth2Client({ clientId, clientSecret })
  client.setCredentials({ refresh_token: refreshToken })
  return client
}

/** Chiamate autenticate alla Calendar API, con gli errori tradotti in messaggi utili. */
export class GoogleCalendar {
  private token: string | null = null

  constructor(
    private readonly client: Pick<OAuth2Client, 'getAccessToken'>,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private async accessToken(): Promise<string> {
    if (this.token) return this.token
    let token: string | null | undefined
    try {
      token = (await this.client.getAccessToken()).token
    } catch (e) {
      const expired = /invalid_grant/i.test((e as Error).message ?? '')
      throw new CalendarError('auth_failed', expired ? 'Il collegamento a Google è scaduto o revocato: rigenera il token con `npm run google:auth`.' : 'Autenticazione Google non riuscita.')
    }
    if (!token) throw new CalendarError('auth_failed', 'Google non ha restituito un token valido.')
    this.token = token
    return token
  }

  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers)
    headers.set('Authorization', `Bearer ${await this.accessToken()}`)
    if (init.body) headers.set('Content-Type', 'application/json')
    let res: Response
    try {
      res = await this.fetchImpl(`${API}${path}`, { ...init, headers })
    } catch {
      throw new CalendarError('google_unavailable', 'Impossibile raggiungere Google Calendar.')
    }
    if (res.status === 204) return undefined as T
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      if (res.status === 403 && /insufficient|scope/i.test(text)) {
        throw new CalendarError('calendar_scope', 'Il token Google non ha il permesso per il calendario: rigeneralo con `npm run google:auth` e aggiorna GOOGLE_OAUTH_REFRESH_TOKEN.', 403)
      }
      if (res.status === 403 && /accessNotConfigured|has not been used|is disabled/i.test(text)) {
        throw new CalendarError('calendar_api_disabled', 'Google Calendar API non è attiva: abilitala nel progetto Google Cloud delle credenziali OAuth.', 403)
      }
      if (res.status === 401) throw new CalendarError('auth_failed', 'Google ha rifiutato le credenziali: rigenera il token con `npm run google:auth`.', 401)
      throw new CalendarError('google_error', `Google Calendar ha rifiutato la richiesta (HTTP ${res.status}).`, 502, res.status)
    }
    return (await res.json()) as T
  }

  /** Tutte le pagine di un elenco. */
  async listAll<T>(path: string, params: Record<string, string>): Promise<T[]> {
    const out: T[] = []
    let pageToken: string | undefined
    do {
      const q = new URLSearchParams({ ...params, ...(pageToken ? { pageToken } : {}) })
      const page = await this.request<{ items?: T[]; nextPageToken?: string }>(`${path}?${q}`)
      out.push(...(page.items ?? []))
      pageToken = page.nextPageToken
    } while (pageToken && out.length < MAX_EVENTS)
    return out
  }
}

interface CalendarListEntry {
  id: string
  summary?: string
  summaryOverride?: string
  backgroundColor?: string
  hidden?: boolean
  selected?: boolean
  accessRole?: string
  primary?: boolean
}

interface ApiEvent {
  id: string
  status?: string
  summary?: string
  location?: string
  htmlLink?: string
  /** Colore scelto per il singolo evento («1»–«11»); se manca vale quello del calendario. */
  colorId?: string
  start?: GoogleTime
  end?: GoogleTime
  attendees?: { self?: boolean; responseStatus?: string }[]
  extendedProperties?: { private?: Record<string, string> }
}

const calendarPath = (id: string) => `/calendars/${encodeURIComponent(id)}`
/** Dati di Google che finiscono nell'interfaccia: solo link https e colori #rrggbb (vanno in un href e in uno stile). */
const safeLink = (url: string | undefined) => (url && /^https:\/\/[^\s"'<>]+$/i.test(url) ? url : null)
const safeColor = (color: string | undefined) => (color && /^#[0-9a-f]{6}$/i.test(color) ? color : '#4285f4')
/**
 * Colori degli eventi come li mostra Google Calendar (Lavanda, Salvia, Uva, Fenicottero, Banana, Mandarino,
 * Pavone, Grafite, Mirtillo, Basilico, Pomodoro). L'endpoint /colors dell'API restituisce ancora la vecchia
 * tavolozza pastello, che non corrisponde a quella che si vede su Google: per questo sono scritti qui.
 */
export const EVENT_COLORS: Readonly<Record<string, string>> = {
  '1': '#7986cb', '2': '#33b679', '3': '#8e24aa', '4': '#e67c73', '5': '#f6bf26', '6': '#f4511e',
  '7': '#039be5', '8': '#616161', '9': '#3f51b5', '10': '#0b8043', '11': '#d50000',
}
const isPlannerCalendar = (c: CalendarListEntry) => (c.summary ?? '') === PLANNER_CALENDAR && c.accessRole === 'owner'

/** Calendario del planner: quello esistente con il nome giusto, altrimenti lo crea. */
export async function plannerCalendarId(cal: GoogleCalendar, timeZone: string, list?: CalendarListEntry[]): Promise<string> {
  const entries = list ?? (await cal.listAll<CalendarListEntry>('/users/me/calendarList', { minAccessRole: 'owner' }))
  const found = entries.find(isPlannerCalendar)
  if (found) return found.id
  const created = await cal.request<{ id: string }>('/calendars', {
    method: 'POST',
    body: JSON.stringify({ summary: PLANNER_CALENDAR, description: 'Task ed eventi del Growth Planner. Si aggiorna da solo: le modifiche vanno fatte nell’app.', timeZone }),
  })
  return created.id
}

/** Corpo dell'evento Google per un evento del planner. */
export function eventBody(e: PlannerEvent) {
  return {
    summary: e.summary,
    description: e.description,
    start: { date: e.start },
    end: { date: e.end },
    recurrence: e.rrule ? [`RRULE:${e.rrule}`] : [],
    // Non occupa la giornata: sono promemoria, non appuntamenti.
    transparency: 'transparent',
    reminders: { useDefault: false, overrides: e.remindMinutes ? [{ method: 'popup', minutes: e.remindMinutes }] : [] },
    extendedProperties: { private: { gp: '1', key: e.key, hash: eventHash(e) } },
  }
}

/** Esegue i compiti a gruppi, per non superare i limiti di richieste al secondo di Google. */
async function inBatches<T>(items: T[], size: number, run: (item: T) => Promise<unknown>) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(run))
}

export async function syncPlannerCalendar(cal: GoogleCalendar, events: PlannerEvent[], timeZone: string) {
  const id = await plannerCalendarId(cal, timeZone)
  const path = `${calendarPath(id)}/events`
  const existing = await cal.listAll<ApiEvent>(path, { privateExtendedProperty: 'gp=1', maxResults: '2500', showDeleted: 'false' })

  const byKey = new Map<string, ApiEvent>()
  const extra: ApiEvent[] = []
  for (const ev of existing) {
    const key = ev.extendedProperties?.private?.key
    if (!key || byKey.has(key)) extra.push(ev)
    else byKey.set(key, ev)
  }
  const wanted = new Set(events.map((e) => e.key))
  const toCreate: PlannerEvent[] = []
  const toUpdate: [ApiEvent, PlannerEvent][] = []
  for (const e of events) {
    const ev = byKey.get(e.key)
    if (!ev) toCreate.push(e)
    else if (ev.extendedProperties?.private?.hash !== eventHash(e)) toUpdate.push([ev, e])
  }
  const toDelete = [...extra, ...[...byKey].filter(([k]) => !wanted.has(k)).map(([, ev]) => ev)]

  await inBatches(toCreate, 5, (e) => cal.request(path, { method: 'POST', body: JSON.stringify(eventBody(e)) }))
  await inBatches(toUpdate, 5, ([ev, e]) => cal.request(`${path}/${encodeURIComponent(ev.id)}`, { method: 'PUT', body: JSON.stringify(eventBody(e)) }))
  await inBatches(toDelete, 5, async (ev) => {
    try {
      await cal.request(`${path}/${encodeURIComponent(ev.id)}`, { method: 'DELETE' })
    } catch (err) {
      // Già cancellato (anche da un altro dispositivo nello stesso momento): va bene così.
      if (!(err instanceof CalendarError && (err.googleStatus === 404 || err.googleStatus === 410))) throw err
    }
  })
  return { created: toCreate.length, updated: toUpdate.length, deleted: toDelete.length }
}

/** Eventi dei calendari visibili (tranne quello del planner) tra due giorni, nel fuso indicato. */
export async function readGoogleEvents(cal: GoogleCalendar, from: string, to: string, timeZone: string): Promise<GoogleEvent[]> {
  const calendars = (await cal.listAll<CalendarListEntry>('/users/me/calendarList', {})).filter((c) => !c.hidden && c.selected !== false && !isPlannerCalendar(c))
  // Un giorno di margine ai due lati: i fusi orari spostano gli estremi.
  const timeMin = new Date(Date.parse(`${from}T00:00:00Z`) - 86_400_000).toISOString()
  const timeMax = new Date(Date.parse(`${to}T00:00:00Z`) + 2 * 86_400_000).toISOString()
  const lists = await Promise.all(
    calendars.map(async (c) => {
      const items = await cal.listAll<ApiEvent>(`${calendarPath(c.id)}/events`, { timeMin, timeMax, timeZone, singleEvents: 'true', orderBy: 'startTime', maxResults: '2500' })
      const out: GoogleEvent[] = []
      for (const ev of items) {
        if (ev.status === 'cancelled' || !ev.start || !ev.end) continue
        if (ev.attendees?.some((a) => a.self && a.responseStatus === 'declined')) continue
        const span = googleSpan(ev.start, ev.end)
        if (!span || span.end < from || span.start > to) continue
        out.push({
          id: `${c.id}:${ev.id}`,
          calendar: c.summaryOverride || c.summary || 'Google Calendar',
          color: (ev.colorId && EVENT_COLORS[ev.colorId]) || safeColor(c.backgroundColor),
          title: ev.summary?.trim() || '(senza titolo)',
          ...span,
          location: ev.location?.trim() || null,
          link: safeLink(ev.htmlLink),
        })
      }
      return out
    }),
  )
  return lists.flat().sort((a, b) => a.start.localeCompare(b.start) || (a.time ?? '').localeCompare(b.time ?? ''))
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
function validTimeZone(tz: string | null): string {
  if (!tz) return 'Europe/Rome'
  try {
    new Intl.DateTimeFormat('it', { timeZone: tz })
    return tz
  } catch {
    return 'Europe/Rome'
  }
}

export async function handleGoogleCalendar(ctx: ApiContext, makeCalendar = (env: ApiContext['env']) => new GoogleCalendar(clientFromEnv(env))): Promise<ApiResult> {
  const denied = checkAccess(ctx.env, ctx.authorization, 'APP_ACCESS_TOKEN non configurato sul server.')
  if (denied) return fail(denied.status, denied.code, denied.message)
  const timeZone = validTimeZone(ctx.query.get('tz'))
  try {
    if (ctx.method === 'GET') {
      const from = ctx.query.get('from') ?? ''
      const to = ctx.query.get('to') ?? ''
      if (!DAY.test(from) || !DAY.test(to) || to < from) return fail(400, 'bad_range', 'Intervallo di date non valido.')
      if ((Date.parse(to) - Date.parse(from)) / 86_400_000 > MAX_RANGE_DAYS) return fail(400, 'bad_range', 'Intervallo di date troppo lungo.')
      return { status: 200, body: { ok: true, events: await readGoogleEvents(makeCalendar(ctx.env), from, to, timeZone) } }
    }
    if (ctx.method === 'POST') {
      const body = (typeof ctx.body === 'string' ? JSON.parse(ctx.body) : ctx.body) as { events?: unknown } | null
      const events = body?.events
      if (!Array.isArray(events) || events.length > MAX_EVENTS || !events.every(isPlannerEvent)) return fail(400, 'bad_events', 'Elenco di eventi non valido.')
      return { status: 200, body: { ok: true, ...(await syncPlannerCalendar(makeCalendar(ctx.env), events, timeZone)) } }
    }
    return fail(405, 'method_not_allowed', 'Metodo non consentito.')
  } catch (e) {
    if (e instanceof CalendarError) return fail(e.status, e.code, e.message)
    if (e instanceof SyntaxError) return fail(400, 'bad_json', 'Richiesta non leggibile.')
    throw e
  }
}
