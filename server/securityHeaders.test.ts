import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * La Content-Security-Policy di vercel.json autorizza gli script inline di index.html per hash:
 * se uno script cambia e l'hash non viene aggiornato, in produzione il browser lo blocca.
 */
const root = new URL('../', import.meta.url)
const vercel = JSON.parse(readFileSync(new URL('vercel.json', root), 'utf8')) as {
  headers: { source: string; headers: { key: string; value: string }[] }[]
}
const pageHeaders = vercel.headers.find((h) => h.source === '/(.*)')?.headers ?? []
const csp = pageHeaders.find((h) => h.key === 'Content-Security-Policy')?.value ?? ''
const directive = (name: string) => csp.split(';').map((d) => d.trim().split(/\s+/)).find(([n]) => n === name)?.slice(1) ?? []

describe('intestazioni di sicurezza (vercel.json)', () => {
  it('la CSP autorizza ogni script inline di index.html con il suo hash', () => {
    const html = readFileSync(new URL('index.html', root), 'utf8').replace(/\r\n/g, '\n')
    const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])
    expect(inline.length).toBeGreaterThan(0)
    for (const code of inline) {
      const hash = `'sha256-${createHash('sha256').update(code).digest('base64')}'`
      expect(directive('script-src'), `aggiorna script-src in vercel.json con ${hash}`).toContain(hash)
    }
  })

  it('niente script inline o eval generici', () => {
    expect(directive('script-src')).not.toContain("'unsafe-inline'")
    expect(directive('script-src')).not.toContain("'unsafe-eval'")
    expect(directive('object-src')).toEqual(["'none'"])
    expect(directive('frame-ancestors')).toEqual(["'none'"])
  })

  it('le API non finiscono mai in cache', () => {
    const api = vercel.headers.find((h) => h.source === '/api/(.*)')?.headers ?? []
    expect(api).toContainEqual({ key: 'Cache-Control', value: 'no-store' })
  })
})
