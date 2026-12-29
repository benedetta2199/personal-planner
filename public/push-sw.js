/*
 * Notifiche push del Growth Planner, aggiunte al service worker generato da vite-plugin-pwa
 * (vite.config.ts → workbox.importScripts). I messaggi arrivano da server/notifications.ts:
 * { title, body, url, tag, actions?: [{ action, title, token }] }.
 *
 * - Tocco sulla notifica: si apre l'app all'indirizzo del messaggio (es. /agenda?sezione=food). Se l'app è già aperta
 *   cambia pagina da sola, senza ricaricarsi (messaggio «gp-open», vedi src/modules/notifications/swMessages.ts).
 * - Pulsante («Bevuto un bicchiere», «✓ task»): lo esegue il server con il token firmato, senza aprire l'app; la
 *   notifica si aggiorna con l'esito e l'app aperta rilegge i dati (messaggio «gp-refresh»).
 */
const ACTION_URL = '/api/notifications/action'
/** Dopo un pulsante la conferma resta qualche secondo, poi si chiude da sola. */
const CLOSE_AFTER_MS = 4000

/** Solo percorsi dell'app: una notifica non deve poter aprire un sito esterno. */
const appPath = (u) => (typeof u === 'string' && /^\/(?!\/)/.test(u) ? u : '/')

function show(msg, extra) {
  const actions = (Array.isArray(msg.actions) ? msg.actions : [])
    .filter((a) => a && typeof a.action === 'string' && typeof a.title === 'string' && typeof a.token === 'string')
    .slice(0, 2)
  const tag = typeof msg.tag === 'string' && msg.tag ? msg.tag : undefined
  return self.registration.showNotification(typeof msg.title === 'string' && msg.title ? msg.title : 'Growth Planner', {
    body: typeof msg.body === 'string' ? msg.body : '',
    icon: '/pwa-192x192.png',
    badge: '/pwa-64x64.png',
    lang: 'it',
    tag,
    actions: actions.map((a) => ({ action: a.action, title: a.title })),
    data: { url: appPath(msg.url), tokens: Object.fromEntries(actions.map((a) => [a.action, a.token])) },
    ...extra,
    // Con lo stesso tag la nuova sostituisce la vecchia; `renotify` la fa suonare di nuovo (serve un tag).
    renotify: !!tag && !!extra.renotify,
  })
}

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = { body: event.data ? event.data.text() : '' }
  }
  event.waitUntil(show(data || {}, { renotify: true }))
})

self.addEventListener('notificationclick', (event) => {
  const n = event.notification
  const data = n.data || {}
  const token = event.action && data.tokens ? data.tokens[event.action] : undefined
  n.close()
  event.waitUntil(token ? runAction(token, n.tag, data.url) : openApp(data.url))
})

async function runAction(token, tag, url) {
  let body = null
  try {
    const res = await fetch(ACTION_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) })
    body = await res.json()
  } catch {
    body = null
  }
  if (!body || !body.ok || !body.notice) {
    const why = body && typeof body.message === 'string' ? body.message : 'Controlla la connessione.'
    return show({ title: 'Non sono riuscito a segnarlo', body: `${why} Tocca per aprire l’app.`, url, tag }, { renotify: false })
  }
  const notice = body.notice
  await show(notice, { silent: true, renotify: false })
  await tellApps({ type: 'gp-refresh' })
  if (!notice.close) return
  await new Promise((r) => setTimeout(r, CLOSE_AFTER_MS))
  // Solo la conferma: se nel frattempo è arrivato un altro promemoria con lo stesso tag, resta.
  for (const shown of await self.registration.getNotifications(notice.tag ? { tag: notice.tag } : {})) {
    if (shown.title === notice.title && shown.body === (notice.body || '')) shown.close()
  }
}

async function appWindows() {
  const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  return all.filter((w) => new URL(w.url).origin === self.location.origin)
}

async function tellApps(msg) {
  for (const w of await appWindows()) w.postMessage(msg)
}

/** Chiede all'app aperta di cambiare pagina; falso se non risponde (es. una versione vecchia ancora aperta). */
function ask(client, msg, ms = 1500) {
  return new Promise((resolve) => {
    const channel = new MessageChannel()
    const done = (answered) => {
      clearTimeout(timer)
      channel.port1.close()
      resolve(answered)
    }
    const timer = setTimeout(() => done(false), ms)
    channel.port1.onmessage = () => done(true)
    try {
      client.postMessage(msg, [channel.port2])
    } catch {
      done(false)
    }
  })
}

async function openApp(url) {
  const path = appPath(url)
  const target = new URL(path, self.location.origin).href
  const open = (await appWindows())[0]
  if (!open) return self.clients.openWindow(target)
  await open.focus().catch(() => {})
  if (await ask(open, { type: 'gp-open', url: path })) return
  if ('navigate' in open && open.url !== target) await open.navigate(target).catch(() => {})
}
