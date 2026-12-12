import { timingSafeEqual } from 'node:crypto'

/** Accesso negato: stato HTTP, codice e messaggio da restituire così come sono. */
export interface AccessDenied {
  status: 401 | 503
  code: 'unauthorized' | 'token_not_configured'
  message: string
}

/** Confronto a tempo costante: la durata non rivela quanti caratteri del token sono giusti. */
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

/**
 * Controlla il token di accesso dell'app (APP_ACCESS_TOKEN) nell'intestazione Authorization.
 * `notConfigured` è il messaggio da dare se il token non è impostato sul server; senza, un server
 * senza token lascia passare (endpoint di sola lettura, usabili anche in locale).
 * Restituisce null se l'accesso è consentito.
 */
export function checkAccess(env: Record<string, string | undefined>, authorization: string | undefined, notConfigured?: string): AccessDenied | null {
  const expected = env.APP_ACCESS_TOKEN?.trim()
  if (!expected) return notConfigured ? { status: 503, code: 'token_not_configured', message: notConfigured } : null
  const provided = authorization?.replace(/^Bearer\s+/i, '').trim() ?? ''
  if (!provided || !safeEqual(provided, expected)) return { status: 401, code: 'unauthorized', message: 'Token di accesso mancante o non valido.' }
  return null
}
