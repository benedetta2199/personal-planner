/**
 * Notifiche push nel browser: iscrizione del dispositivo, preferenze e notifica di prova.
 *
 * Il dispositivo si iscrive al servizio push del browser con la chiave pubblica VAPID del server
 * e l'iscrizione va nella tabella push_subscriptions; gli invii li fa il server (server/notifications.ts).
 * Si carica solo quando serve (finestra «Notifiche» o, all'avvio, se il permesso è già concesso).
 */
import { db } from '@/core/db/supabase'
import { defaultPrefs, normalizePrefs, PREFS_KEY, validTimeZone, type NotifyPrefs } from './domain/notify'

export class PushError extends Error {}

export type Support =
  | { ok: true }
  | { ok: false; reason: 'unsupported' | 'ios_install' | 'no_service_worker' | 'no_database'; message: string }

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true

/** Si possono attivare le notifiche qui? Se no, perché (e cosa fare). */
export async function pushSupport(): Promise<Support> {
  if (!db) return { ok: false, reason: 'no_database', message: 'Le notifiche richiedono il database (Supabase), che non è configurato.' }
  if (isIos() && !isStandalone()) {
    return { ok: false, reason: 'ios_install', message: 'Su iPhone e iPad le notifiche funzionano solo dall’app installata: tocca Condividi → «Aggiungi alla schermata Home», poi apri il Planner da lì.' }
  }
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return { ok: false, reason: 'unsupported', message: 'Questo browser non supporta le notifiche push.' }
  }
  if (!(await navigator.serviceWorker.getRegistration())) {
    return { ok: false, reason: 'no_service_worker', message: 'Il service worker non è attivo: le notifiche funzionano nell’app pubblicata (in locale con `npm run build && npm run preview`).' }
  }
  return { ok: true }
}

async function api<T>(token: string, init: { method: 'GET' } | { method: 'POST'; body: unknown }): Promise<T> {
  let res: Response
  try {
    res = await fetch('/api/notifications/push', {
      method: init.method,
      headers: { Authorization: `Bearer ${token}`, ...(init.method === 'POST' ? { 'Content-Type': 'application/json' } : {}) },
      body: init.method === 'POST' ? JSON.stringify(init.body) : undefined,
    })
  } catch {
    throw new PushError('Server non raggiungibile (sei offline?).')
  }
  const body = (await res.json().catch(() => null)) as ({ ok?: boolean; message?: string } & T) | null
  if (!res.ok || !body?.ok) throw new PushError(body?.message ?? `Richiesta non riuscita (HTTP ${res.status}).`)
  return body
}

export interface ServerInfo {
  /** Chiave pubblica VAPID; null se il server non è configurato per le notifiche. */
  publicKey: string | null
  /** C'è un segreto per gli invii programmati (CRON_SECRET). */
  scheduled: boolean
}

export const serverInfo = (token: string) => api<ServerInfo>(token, { method: 'GET' })

/** Chiave VAPID (base64url) → byte, come la vuole pushManager.subscribe. */
function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const b64 = base64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (base64url.length % 4)) % 4)
  const raw = atob(b64)
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

/** Nome leggibile del dispositivo, per riconoscerlo nel database. */
function deviceLabel(): string {
  const ua = navigator.userAgent
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) || isIos() ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Dispositivo'
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  return `${os} · ${browser}`
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const reg = await navigator.serviceWorker.getRegistration()
  if (!reg) throw new PushError('Service worker non attivo.')
  return reg
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.getRegistration()
  return (await reg?.pushManager.getSubscription()) ?? null
}

async function saveSubscription(sub: PushSubscription): Promise<void> {
  if (!db) throw new PushError('Database non configurato.')
  const json = sub.toJSON()
  const p256dh = json.keys?.p256dh
  const auth = json.keys?.auth
  if (!json.endpoint || !p256dh || !auth) throw new PushError('Iscrizione del browser incompleta.')
  const { error } = await db.from('push_subscriptions').upsert({ endpoint: json.endpoint, p256dh, auth, device: deviceLabel() }, { onConflict: 'user_id,endpoint' })
  if (error) throw new PushError(`Salvataggio del dispositivo non riuscito: ${error.message}`)
}

/** Chiede il permesso (va chiamata da un tocco/clic), iscrive il dispositivo e lo salva. */
export async function enablePush(token: string): Promise<PushSubscription> {
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') {
    throw new PushError(permission === 'denied' ? 'Notifiche bloccate: riattivale dalle impostazioni del browser (o del telefono) per questo sito.' : 'Permesso non concesso.')
  }
  const { publicKey } = await serverInfo(token)
  if (!publicKey) throw new PushError('Il server non è configurato per le notifiche (mancano le chiavi VAPID).')
  const reg = await registration()
  let sub = await reg.pushManager.getSubscription()
  // Iscrizione fatta con un'altra chiave (es. chiavi rigenerate): va rifatta.
  const same = sub?.options.applicationServerKey && new Uint8Array(sub.options.applicationServerKey).toString() === keyBytes(publicKey).toString()
  if (sub && !same) {
    await sub.unsubscribe()
    sub = null
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) })
  await saveSubscription(sub)
  return sub
}

export async function disablePush(): Promise<void> {
  const sub = await currentSubscription()
  if (!sub) return
  const endpoint = sub.endpoint
  await sub.unsubscribe()
  if (db) await db.from('push_subscriptions').delete().eq('endpoint', endpoint)
}

export async function sendTest(token: string, sub: PushSubscription): Promise<void> {
  await api(token, { method: 'POST', body: { action: 'test', endpoint: sub.endpoint } })
}

/**
 * All'avvio, se il permesso è già concesso: risalva l'iscrizione di questo dispositivo
 * (il browser a volte la rinnova, e quella vecchia smette di funzionare).
 */
export async function refreshSubscription(): Promise<void> {
  if (!db || !('serviceWorker' in navigator) || !('Notification' in window) || Notification.permission !== 'granted') return
  const sub = await currentSubscription()
  if (sub) await saveSubscription(sub)
}

const deviceTimeZone = () => validTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone) ?? 'Europe/Rome'

/** Preferenze salvate; `stored` è falso se non sono mai state salvate (allora sono quelle predefinite). */
export async function loadPrefs(): Promise<{ prefs: NotifyPrefs; stored: boolean }> {
  if (!db) return { prefs: defaultPrefs(deviceTimeZone()), stored: false }
  // Il client ritenta da solo più volte: senza un limite, offline la finestra resterebbe in caricamento a lungo.
  const { data, error } = await db.from('user_settings').select('value').eq('key', PREFS_KEY).abortSignal(AbortSignal.timeout(10_000)).maybeSingle()
  if (error) throw new PushError(`Lettura delle preferenze non riuscita: ${/abort|timeout|fetch/i.test(error.message) || !error.message ? 'database non raggiungibile' : error.message}.`)
  return data ? { prefs: normalizePrefs(data.value), stored: true } : { prefs: defaultPrefs(deviceTimeZone()), stored: false }
}

/** Salva le preferenze con il fuso orario di questo dispositivo (gli orari valgono lì). */
export async function savePrefs(prefs: NotifyPrefs): Promise<NotifyPrefs> {
  if (!db) throw new PushError('Database non configurato.')
  const value = normalizePrefs({ ...prefs, timeZone: deviceTimeZone() })
  const { error } = await db.from('user_settings').upsert({ key: PREFS_KEY, value }, { onConflict: 'user_id,key' })
  if (error) throw new PushError(`Salvataggio delle preferenze non riuscito: ${error.message}`)
  return value
}
