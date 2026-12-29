import { readFileSync } from 'node:fs'
import { MessageChannel } from 'node:worker_threads'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

type Options = { body: string; tag?: string; silent?: boolean; renotify?: boolean; actions: { action: string; title: string }[]; data: { url: string; tokens: Record<string, string> } }
type Win = { url: string; answers?: boolean }

/**
 * public/push-sw.js eseguito con un service worker finto: eventi «push» e «notificationclick», finestre dell'app
 * aperte (che rispondono o no ai messaggi) e il server dei pulsanti. I tempi d'attesa sono ridotti di 10 volte.
 */
function serviceWorker(windows: Win[] = [], reply: () => Promise<Response> = async () => Response.json({ ok: false })) {
  const listeners: Record<string, (e: unknown) => void> = {}
  const shown: { title: string; options: Options }[] = []
  const closed: string[] = []
  const opened: string[] = []
  const focused: string[] = []
  const messages: unknown[] = []
  const requests: unknown[] = []
  const self = {
    location: { origin: 'https://planner.example' },
    addEventListener: (type: string, fn: (e: unknown) => void) => (listeners[type] = fn),
    registration: {
      showNotification: async (title: string, options: Options) => void shown.push({ title, options }),
      getNotifications: async ({ tag }: { tag?: string } = {}) =>
        shown.filter((s) => !tag || s.options.tag === tag).map((s) => ({ title: s.title, body: s.options.body, close: () => void closed.push(s.title) })),
    },
    clients: {
      matchAll: async () =>
        windows.map((w) => ({
          url: w.url,
          focus: async () => void focused.push(w.url),
          navigate: async (u: string) => void opened.push(u),
          postMessage: (msg: unknown, ports?: MessagePort[]) => {
            messages.push(msg)
            if (w.answers) ports?.[0]?.postMessage('ok')
          },
        })),
      openWindow: async (u: string) => void opened.push(u),
    },
  }
  const fetch = async (url: string, init: RequestInit) => {
    requests.push({ url, body: JSON.parse(String(init.body)) })
    return reply()
  }
  const fastTimeout = (fn: () => void, ms: number) => setTimeout(fn, ms / 10)
  runInNewContext(readFileSync(new URL('../../../public/push-sw.js', import.meta.url), 'utf8'), {
    self, URL, fetch, MessageChannel, setTimeout: fastTimeout, clearTimeout,
  })
  const fire = async (type: string, event: object) => {
    let wait: Promise<unknown> = Promise.resolve()
    listeners[type]({ ...event, waitUntil: (p: Promise<unknown>) => (wait = p) })
    await wait
  }
  const push = (payload: unknown) => fire('push', { data: { json: () => payload, text: () => String(payload) } })
  /** Tocco sull'ultima notifica mostrata (o su un suo pulsante). */
  const click = (action = '') => {
    const last = shown[shown.length - 1]
    return fire('notificationclick', { action, notification: { tag: last.options.tag, close() {}, data: last.options.data } })
  }
  return { push, click, shown, closed, opened, focused, messages, requests }
}

const water = {
  title: '💧 È ora di bere',
  body: 'Finora 3 su 8',
  url: '/agenda?sezione=food',
  tag: 'water',
  actions: [
    { action: 'a0', title: '💧 Bevuto un bicchiere', token: 't0' },
    { action: 'a1', title: 'Altro', token: 't1' },
    { action: 'a2', title: 'Troppi', token: 't2' },
  ],
}

describe('service worker: notifiche push', () => {
  it('mostra testo, tag e al massimo due pulsanti, con i token fuori dalla vista', async () => {
    const sw = serviceWorker()
    await sw.push(water)
    expect(sw.shown).toEqual([
      {
        title: '💧 È ora di bere',
        options: expect.objectContaining({
          body: 'Finora 3 su 8',
          tag: 'water',
          renotify: true,
          actions: [{ action: 'a0', title: '💧 Bevuto un bicchiere' }, { action: 'a1', title: 'Altro' }],
          data: { url: '/agenda?sezione=food', tokens: { a0: 't0', a1: 't1' } },
        }),
      },
    ])
  })

  it('non apre mai indirizzi esterni', async () => {
    const sw = serviceWorker()
    await sw.push({ title: 'x', url: 'https://altro.example' })
    await sw.push({ title: 'x', url: '//altro.example/pagina' })
    expect(sw.shown.map((s) => s.options.data.url)).toEqual(['/', '/'])
  })

  it('al tocco l’app aperta cambia pagina da sola, senza ricaricarsi', async () => {
    const sw = serviceWorker([{ url: 'https://planner.example/finanze', answers: true }])
    await sw.push(water)
    await sw.click()
    expect(sw.focused).toEqual(['https://planner.example/finanze'])
    expect(sw.messages).toEqual([{ type: 'gp-open', url: '/agenda?sezione=food' }])
    expect(sw.opened).toEqual([])
  })

  it('se l’app aperta non risponde la porta all’indirizzo; se è chiusa la apre', async () => {
    const old = serviceWorker([{ url: 'https://planner.example/finanze' }])
    await old.push(water)
    await old.click()
    expect(old.opened).toEqual(['https://planner.example/agenda?sezione=food'])

    const closed = serviceWorker()
    await closed.push({ ...water, url: '/agenda/lista' })
    await closed.click()
    expect(closed.opened).toEqual(['https://planner.example/agenda/lista'])
  })

  it('pulsante: lo esegue il server, la notifica mostra l’esito e poi si chiude', async () => {
    const notice = { title: '💧 Segnato', body: '4 bicchieri su 8: ne mancano 4.', url: '/agenda?sezione=food', tag: 'water', close: true }
    const sw = serviceWorker([{ url: 'https://planner.example/agenda' }], async () => Response.json({ ok: true, notice }))
    await sw.push(water)
    await sw.click('a0')
    expect(sw.requests).toEqual([{ url: '/api/notifications/action', body: { token: 't0' } }])
    expect(sw.shown[1]).toEqual({ title: '💧 Segnato', options: expect.objectContaining({ body: notice.body, tag: 'water', silent: true, renotify: false, actions: [] }) })
    expect(sw.messages).toEqual([{ type: 'gp-refresh' }])
    expect(sw.closed).toEqual(['💧 Segnato'])
    expect(sw.opened).toEqual([])
  })

  it('pulsante non riuscito: lo dice, e toccando si apre l’app', async () => {
    const sw = serviceWorker([], async () => Response.json({ ok: false, message: 'Questo promemoria è scaduto: apri l’app per segnarlo.' }, { status: 401 }))
    await sw.push(water)
    await sw.click('a0')
    expect(sw.shown[1]).toEqual({
      title: 'Non sono riuscito a segnarlo',
      options: expect.objectContaining({ body: 'Questo promemoria è scaduto: apri l’app per segnarlo. Tocca per aprire l’app.', data: { url: '/agenda?sezione=food', tokens: {} } }),
    })
    expect(sw.closed).toEqual([])

    const offline = serviceWorker([], () => Promise.reject(new TypeError('offline')))
    await offline.push(water)
    await offline.click('a0')
    expect(offline.shown[1].options.body).toBe('Controlla la connessione. Tocca per aprire l’app.')
  })
})
