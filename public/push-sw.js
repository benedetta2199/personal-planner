/*
 * Notifiche push del Growth Planner, aggiunte al service worker generato da vite-plugin-pwa
 * (vite.config.ts → workbox.importScripts). I messaggi arrivano da server/notifications.ts:
 * { title, body, url, tag }.
 */
self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = { body: event.data ? event.data.text() : '' }
  }
  // Solo percorsi dell'app: una notifica non deve poter aprire un sito esterno.
  const url = typeof data.url === 'string' && /^\/(?!\/)/.test(data.url) ? data.url : '/'
  const tag = typeof data.tag === 'string' ? data.tag : undefined
  event.waitUntil(
    self.registration.showNotification(typeof data.title === 'string' && data.title ? data.title : 'Growth Planner', {
      body: typeof data.body === 'string' ? data.body : '',
      icon: '/pwa-192x192.png',
      badge: '/pwa-64x64.png',
      lang: 'it',
      tag,
      // Con lo stesso tag la nuova sostituisce la vecchia, ma suona/vibra di nuovo.
      renotify: !!tag,
      data: { url },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = new URL(event.notification.data?.url || '/', self.location.origin).href
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const open = windows.find((w) => new URL(w.url).origin === self.location.origin)
      if (open) {
        await open.focus()
        if ('navigate' in open && open.url !== target) await open.navigate(target).catch(() => {})
        return
      }
      await self.clients.openWindow(target)
    })(),
  )
})
