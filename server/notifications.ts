import * as webpush from 'web-push'
import { checkAccess, safeEqual } from './access.js'
import { ownerLogin } from './auth.js'
import type { ApiContext, ApiResult } from './vercel.js'
import {
  anyOn,
  completionsSince,
  deadlinesMessage,
  dueSlots,
  localNow,
  normalizePrefs,
  PREFS_KEY,
  tasksMessage,
  waterMessage,
  type GoalDeadline,
  type MilestoneDeadline,
  type NotifyPrefs,
  type PushMessage,
  type Slot,
} from '../src/modules/notifications/domain/notify.js'
import type { Commitment, CommitmentKind, Completion, RepeatUnit, ScheduleMode } from '../src/modules/agenda/domain/recurrence.js'

/**
 * Notifiche push (Web Push, chiavi VAPID):
 *
 *   POST /api/notifications/dispatch   Authorization: Bearer <CRON_SECRET>
 *        Chiamato ogni pochi minuti da pg_cron di Supabase (vedi la migrazione «notifiche_push»):
 *        legge preferenze e dati come utente proprietario, invia i promemoria dovuti a tutti i dispositivi.
 *   GET  /api/notifications/push        Authorization: Bearer <APP_ACCESS_TOKEN>
 *        → { ok, publicKey, scheduled }  chiave pubblica per iscrivere il dispositivo
 *   POST /api/notifications/push  { action: 'test', endpoint }
 *        → { ok }  notifica di prova a quel dispositivo
 *
 * Ogni promemoria viene prima «prenotato» in notification_log (chiave unica): due giri sovrapposti
 * non lo inviano due volte. Se non arriva a nessun dispositivo la prenotazione si toglie e si riprova
 * al giro dopo. I dispositivi che il servizio push dà per spariti (404/410) vengono eliminati.
 */

const PAGE = 1000
const DAY_MS = 86_400_000
/** Le chiavi inviate restano per un mese (poi si cancellano: servono solo a non ripetere). */
const LOG_DAYS = 30

export class NotifyError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 502,
  ) {
    super(message)
  }
}

const fail = (status: number, code: string, message: string): ApiResult => ({ status, body: { ok: false, code, message } })

// ---- Database (REST di Supabase, come utente proprietario) ------------------------------

export class OwnerDb {
  constructor(
    private readonly base: string,
    private readonly key: string,
    private readonly token: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private async call(path: string, init: RequestInit & { prefer?: string } = {}): Promise<Response> {
    const headers: Record<string, string> = { apikey: this.key, Authorization: `Bearer ${this.token}` }
    if (init.body) headers['Content-Type'] = 'application/json'
    if (init.prefer) headers.Prefer = init.prefer
    let res: Response
    try {
      res = await this.fetchImpl(`${this.base}/rest/v1/${path}`, { method: init.method, body: init.body, headers })
    } catch {
      throw new NotifyError('db_unavailable', 'Impossibile contattare il database (Supabase).')
    }
    if (!res.ok) {
      const table = path.split('?')[0]
      const hint = res.status === 404 ? ' Hai applicato la migrazione «notifiche_push»?' : ''
      throw new NotifyError('db_error', `Il database ha rifiutato la richiesta su ${table} (HTTP ${res.status}).${hint}`)
    }
    return res
  }

  /** Tutte le righe (a pagine: Supabase ne restituisce al massimo 1000 per volta). */
  async select<T>(table: string, query: Record<string, string>): Promise<T[]> {
    const out: T[] = []
    for (let offset = 0; offset < 100 * PAGE; offset += PAGE) {
      const q = new URLSearchParams({ ...query, limit: String(PAGE), offset: String(offset) })
      const rows = (await (await this.call(`${table}?${q}`)).json()) as T[]
      out.push(...rows)
      if (rows.length < PAGE) break
    }
    return out
  }

  /** Registra le chiavi in notification_log e restituisce solo quelle nuove (le altre le ha già prese un altro giro). */
  async claim(keys: string[]): Promise<Set<string>> {
    if (!keys.length) return new Set()
    const res = await this.call('notification_log?on_conflict=user_id,key&select=key', {
      method: 'POST',
      body: JSON.stringify(keys.map((key) => ({ key }))),
      prefer: 'resolution=ignore-duplicates,return=representation',
    })
    return new Set(((await res.json()) as { key: string }[]).map((r) => r.key))
  }

  async remove(table: string, filters: Record<string, string>): Promise<void> {
    await this.call(`${table}?${new URLSearchParams(filters)}`, { method: 'DELETE', prefer: 'return=minimal' })
  }
}

// ---- Invio ------------------------------------------------------------------------------

export interface StoredSubscription {
  endpoint: string
  p256dh: string
  auth: string
}

export interface Vapid {
  subject: string
  publicKey: string
  privateKey: string
}

/** Invia un messaggio a un dispositivo; in caso di errore lancia un oggetto con `statusCode` (come web-push). */
export type SendPush = (sub: StoredSubscription, payload: string, options: { vapid: Vapid; topic: string; urgency: 'normal' | 'high'; ttl: number }) => Promise<void>

const webPushSend: SendPush = async (sub, payload, o) => {
  await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, {
    vapidDetails: o.vapid,
    TTL: o.ttl,
    urgency: o.urgency,
    topic: o.topic,
  })
}

export function vapidFromEnv(env: Record<string, string | undefined>): Vapid | null {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim()
  const privateKey = env.VAPID_PRIVATE_KEY?.trim()
  if (!publicKey || !privateKey) return null
  // Il servizio push contatta questo indirizzo in caso di problemi: va bene il sito stesso.
  const site = env.VERCEL_PROJECT_PRODUCTION_URL?.trim()
  const subject = env.VAPID_SUBJECT?.trim() || (site ? `https://${site}` : 'mailto:notifiche@example.com')
  return { subject, publicKey, privateKey }
}

/** Esito per dispositivo: consegnato, sparito (iscrizione scaduta o revocata) o errore. */
async function sendToAll(subs: StoredSubscription[], msg: PushMessage, vapid: Vapid, send: SendPush) {
  const payload = JSON.stringify(msg)
  const gone: string[] = []
  let delivered = 0
  let failed = 0
  await Promise.all(
    subs.map(async (sub) => {
      try {
        // TTL: se il telefono è spento, un «bevi» vecchio di un'ora non serve più; un riepilogo sì, entro la mattina.
        await send(sub, payload, { vapid, topic: msg.tag, urgency: msg.tag === 'water' ? 'normal' : 'high', ttl: msg.tag === 'water' ? 3600 : 4 * 3600 })
        delivered++
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode
        if (status === 404 || status === 410) gone.push(sub.endpoint)
        else {
          failed++
          console.error('[notifications] invio non riuscito', status ?? (e as Error).message)
        }
      }
    }),
  )
  return { delivered, failed, gone }
}

// ---- Dati per i messaggi -----------------------------------------------------------------

type Row = Record<string, unknown>
const str = (v: unknown) => (typeof v === 'string' ? v : '')
const dayOrNull = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)

/** Riga di `commitments` → impegno (come agendaFromRows, senza dipendere dal codice del browser). */
export function commitmentFromRow(r: Row): Commitment {
  const weekdays = Array.isArray(r.repeat_weekdays) ? r.repeat_weekdays.map(Number).filter((n) => n >= 1 && n <= 7) : []
  return {
    id: str(r.id),
    kind: (r.kind as CommitmentKind) ?? 'task',
    title: str(r.title),
    category: str(r.category),
    start: str(r.start_on),
    end: dayOrNull(r.end_on),
    repeat: { unit: (r.repeat_unit as RepeatUnit) ?? 'none', every: Number(r.repeat_every ?? 1), ...(weekdays.length ? { weekdays } : {}) },
    mode: (r.mode as ScheduleMode) ?? 'fixed',
    remindDays: Number(r.remind_days ?? 0),
    until: dayOrNull(r.until_on),
    paused: !!r.paused,
    createdAt: str(r.created_at),
  }
}

interface Data {
  water: number | null
  commitments: Commitment[]
  completions: Completion[]
  goals: GoalDeadline[]
  milestones: MilestoneDeadline[]
}

/** Legge solo ciò che serve ai promemoria di questo giro. */
async function loadData(db: OwnerDb, slots: Slot[], today: string): Promise<Data> {
  const kinds = new Set(slots.map((s) => s.kind))
  const data: Data = { water: null, commitments: [], completions: [], goals: [], milestones: [] }
  const jobs: Promise<void>[] = []
  if (kinds.has('water')) {
    jobs.push(
      db.select<{ water_glasses: number | null }>('day_entries', { select: 'water_glasses', day: `eq.${today}` }).then((r) => {
        data.water = r[0]?.water_glasses ?? null
      }),
    )
  }
  if (kinds.has('tasks') || kinds.has('deadlines')) {
    jobs.push(
      db
        .select<Row>('commitments', { select: 'id,kind,title,category,start_on,end_on,repeat_unit,repeat_every,repeat_weekdays,mode,remind_days,until_on,paused,created_at', paused: 'eq.false' })
        .then((r) => {
          data.commitments = r.map(commitmentFromRow)
        }),
      db.select<Row>('commitment_completions', { select: 'commitment_id,due_on,done_on', due_on: `gte.${completionsSince(today)}` }).then((r) => {
        data.completions = r.map((x) => ({ commitmentId: str(x.commitment_id), due: str(x.due_on), doneOn: str(x.done_on) }))
      }),
    )
  }
  if (kinds.has('deadlines')) {
    jobs.push(
      db.select<Row>('goals', { select: 'id,title,status,target_on', status: 'eq.active' }).then((r) => {
        data.goals = r.map((g) => ({ id: str(g.id), title: str(g.title), status: str(g.status), targetOn: dayOrNull(g.target_on) }))
      }),
      db.select<Row>('goal_milestones', { select: 'goal_id,title,due_on,done', done: 'eq.false', due_on: 'not.is.null' }).then((r) => {
        data.milestones = r.map((m) => ({ goalId: str(m.goal_id), title: str(m.title), dueOn: dayOrNull(m.due_on), done: !!m.done }))
      }),
    )
  }
  await Promise.all(jobs)
  return data
}

function messageFor(slot: Slot, data: Data, prefs: NotifyPrefs, today: string): PushMessage | null {
  if (slot.kind === 'water') return waterMessage(data.water, prefs.water.target)
  if (slot.kind === 'tasks') return tasksMessage(data.commitments, data.completions, today)
  return deadlinesMessage(data, today, prefs.deadlines.daysBefore)
}

// ---- Endpoint ----------------------------------------------------------------------------

export interface NotifyDeps {
  fetchImpl: typeof fetch
  send: SendPush
  now: () => Date
}

const defaultDeps: NotifyDeps = { fetchImpl: fetch, send: webPushSend, now: () => new Date() }

/** Database come proprietario e chiavi VAPID, o l'errore da mostrare. */
async function connect(env: ApiContext['env'], fetchImpl: typeof fetch): Promise<{ db: OwnerDb; vapid: Vapid }> {
  const vapid = vapidFromEnv(env)
  if (!vapid) throw new NotifyError('push_not_configured', 'Notifiche non configurate sul server: servono VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY (le genera `npm run push:keys`).', 503)
  const login = await ownerLogin(env, fetchImpl)
  if (!login) throw new NotifyError('db_not_configured', 'Le notifiche richiedono il database: configura SUPABASE_OWNER_EMAIL e SUPABASE_OWNER_PASSWORD.', 503)
  if (!login.ok) throw new NotifyError(login.code, login.message, login.code === 'db_not_configured' ? 503 : 502)
  return { db: new OwnerDb(login.url, login.key, login.session.access_token, fetchImpl), vapid }
}

export async function dispatch(db: OwnerDb, vapid: Vapid, deps: Pick<NotifyDeps, 'send' | 'now'>) {
  const at = deps.now()
  const prefsRow = (await db.select<{ value: unknown }>('user_settings', { select: 'value', key: `eq.${PREFS_KEY}` }))[0]
  if (!prefsRow) return { sent: 0, reason: 'not_set' as const }
  const prefs = normalizePrefs(prefsRow.value)
  if (!anyOn(prefs)) return { sent: 0, reason: 'all_off' as const }

  const subs = await db.select<StoredSubscription>('push_subscriptions', { select: 'endpoint,p256dh,auth' })
  if (!subs.length) return { sent: 0, reason: 'no_devices' as const }

  const now = localNow(at, prefs.timeZone)
  const since = new Date(at.getTime() - 2 * DAY_MS).toISOString()
  const sent = new Set((await db.select<{ key: string }>('notification_log', { select: 'key', sent_at: `gte.${since}` })).map((r) => r.key))
  const due = dueSlots(prefs, now, sent)
  if (!due.length) return { sent: 0, reason: 'nothing_due' as const }

  const claimed = await db.claim(due.map((s) => s.key))
  const slots = due.filter((s) => claimed.has(s.key))
  const data = await loadData(db, slots, now.day)

  let delivered = 0
  const gone = new Set<string>()
  for (const slot of slots) {
    const msg = messageFor(slot, data, prefs, now.day)
    if (!msg) continue // niente da dire (es. obiettivo d'acqua raggiunto): la chiave resta, non si ricontrolla
    const r = await sendToAll(subs, msg, vapid, deps.send)
    r.gone.forEach((e) => gone.add(e))
    delivered += r.delivered
    if (!r.delivered && r.failed) await db.remove('notification_log', { key: `eq.${slot.key}` })
  }
  for (const endpoint of gone) await db.remove('push_subscriptions', { endpoint: `eq.${endpoint}` })
  await db.remove('notification_log', { sent_at: `lt.${new Date(at.getTime() - LOG_DAYS * DAY_MS).toISOString()}` })
  return { sent: delivered, slots: slots.map((s) => s.key), removedDevices: gone.size }
}

export async function handleNotifyDispatch(ctx: ApiContext, deps: Partial<NotifyDeps> = {}): Promise<ApiResult> {
  const d = { ...defaultDeps, ...deps }
  if (ctx.method !== 'POST') return fail(405, 'method_not_allowed', 'Metodo non consentito.')
  const secret = ctx.env.CRON_SECRET?.trim()
  if (!secret) return fail(503, 'cron_not_configured', 'Configura CRON_SECRET sul server per gli invii programmati.')
  const given = ctx.authorization?.replace(/^Bearer\s+/i, '').trim() ?? ''
  if (!given || !safeEqual(given, secret)) return fail(401, 'unauthorized', 'Segreto mancante o non valido.')
  try {
    const { db, vapid } = await connect(ctx.env, d.fetchImpl)
    return { status: 200, body: { ok: true, ...(await dispatch(db, vapid, d)) } }
  } catch (e) {
    if (e instanceof NotifyError) return fail(e.status, e.code, e.message)
    throw e
  }
}

export async function handleNotifyPush(ctx: ApiContext, deps: Partial<NotifyDeps> = {}): Promise<ApiResult> {
  const d = { ...defaultDeps, ...deps }
  const denied = checkAccess(ctx.env, ctx.authorization, 'APP_ACCESS_TOKEN non configurato sul server.')
  if (denied) return fail(denied.status, denied.code, denied.message)

  if (ctx.method === 'GET') {
    return { status: 200, body: { ok: true, publicKey: vapidFromEnv(ctx.env)?.publicKey ?? null, scheduled: !!ctx.env.CRON_SECRET?.trim() } }
  }
  if (ctx.method !== 'POST') return fail(405, 'method_not_allowed', 'Metodo non consentito.')

  let body: { action?: unknown; endpoint?: unknown } | null
  try {
    body = (typeof ctx.body === 'string' ? JSON.parse(ctx.body) : ctx.body) as typeof body
  } catch {
    return fail(400, 'bad_json', 'Richiesta non leggibile.')
  }
  const endpoint = body?.endpoint
  if (body?.action !== 'test' || typeof endpoint !== 'string' || !/^https:\/\//.test(endpoint) || endpoint.length > 1000) {
    return fail(400, 'invalid_request', 'Richiesta non valida.')
  }
  try {
    const { db, vapid } = await connect(ctx.env, d.fetchImpl)
    const sub = (await db.select<StoredSubscription>('push_subscriptions', { select: 'endpoint,p256dh,auth', endpoint: `eq.${endpoint}` }))[0]
    if (!sub) return fail(404, 'not_subscribed', 'Questo dispositivo non risulta iscritto: riattiva le notifiche.')
    const r = await sendToAll([sub], { title: '🔔 Notifiche attive', body: 'Da qui arriveranno i promemoria per bere, i task e le scadenze.', url: '/', tag: 'test' }, vapid, d.send)
    if (r.gone.length) {
      await db.remove('push_subscriptions', { endpoint: `eq.${endpoint}` })
      return fail(410, 'subscription_gone', 'L’iscrizione di questo dispositivo è scaduta: riattiva le notifiche.')
    }
    if (!r.delivered) return fail(502, 'push_failed', 'Il servizio push del browser ha rifiutato la notifica di prova.')
    return { status: 200, body: { ok: true } }
  } catch (e) {
    if (e instanceof NotifyError) return fail(e.status, e.code, e.message)
    throw e
  }
}
