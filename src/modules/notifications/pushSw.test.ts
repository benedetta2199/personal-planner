import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

/** public/push-sw.js eseguito con un service worker finto: eventi «push» e «notificationclick». */
function serviceWorker(windows: { url: string }[] = []) {
  const listeners: Record<string, (e: unknown) => void> = {}
  const shown: { title: string; options: { body: string; tag?: string; data: { url: string } } }[] = []
  const opened: string[] = []
  const focused: string[] = []
  const self = {
    location: { origin: 'https://planner.example' },
    addEventListener: (type: string, fn: (e: unknown) => void) => (listeners[type] = fn),
    registration: { showNotification: async (title: string, options: (typeof shown)[number]['options']) => void shown.push({ title, options }) },
    clients: {
      matchAll: async () => windows.map((w) => ({ ...w, focus: async () => void focused.push(w.url), navigate: async (u: string) => void opened.push(u) })),
      openWindow: async (u: string) => void opened.push(u),
    },
  }
  runInNewContext(readFileSync(new URL('../../../public/push-sw.js', import.meta.url), 'utf8'), { self, URL })
  const fire = async (type: string, event: object) => {
    let wait: Promise<unknown> = Promise.resolve()
    listeners[type]({ ...event, waitUntil: (p: Promise<unknown>) => (wait = p) })
    await wait
  }
  const push = (payload: unknown) => fire('push', { data: { json: () => payload, text: () => String(payload) } })
  const click = (url: string) => fire('notificationclick', { notification: { close() {}, data: { url } } })
  return { push, click, shown, opened, focused }
}

describe('service worker: notifiche push', () => {
  it('mostra titolo, testo e tag del messaggio', async () => {
    const sw = serviceWorker()
    await sw.push({ title: '💧 È ora di bere', body: 'Finora 3 su 8', url: '/agenda', tag: 'water' })
    expect(sw.shown).toEqual([{ title: '💧 È ora di bere', options: expect.objectContaining({ body: 'Finora 3 su 8', tag: 'water', renotify: true, data: { url: '/agenda' } }) }])
  })

  it('non apre mai indirizzi esterni', async () => {
    const sw = serviceWorker()
    await sw.push({ title: 'x', url: 'https://altro.example' })
    await sw.push({ title: 'x', url: '//altro.example/pagina' })
    expect(sw.shown.map((s) => s.options.data.url)).toEqual(['/', '/'])
  })

  it('al tocco porta in primo piano l’app aperta, o la apre', async () => {
    const open = serviceWorker([{ url: 'https://planner.example/finanze' }])
    await open.click('/agenda')
    expect(open.focused).toEqual(['https://planner.example/finanze'])
    expect(open.opened).toEqual(['https://planner.example/agenda'])

    const closed = serviceWorker()
    await closed.click('/agenda/lista')
    expect(closed.opened).toEqual(['https://planner.example/agenda/lista'])
  })
})
