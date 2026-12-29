/**
 * Messaggi del service worker delle notifiche (public/push-sw.js) all'app aperta:
 * - «gp-open»: toccata una notifica, l'app va alla sua pagina senza ricaricarsi (e conferma, se no il service
 *   worker ricarica la finestra a quell'indirizzo);
 * - «gp-refresh»: un pulsante della notifica ha cambiato i dati (bicchiere, task fatto): si rileggono.
 */
import type { Router } from 'vue-router'

export function listenToServiceWorker(router: Router, onRefresh: () => void): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
  navigator.serviceWorker.addEventListener('message', (e: MessageEvent) => {
    const msg = e.data as { type?: unknown; url?: unknown } | null
    if (msg?.type === 'gp-open' && typeof msg.url === 'string' && /^\/(?!\/)/.test(msg.url)) {
      e.ports[0]?.postMessage('ok')
      void router.push(msg.url)
    } else if (msg?.type === 'gp-refresh') onRefresh()
  })
}
