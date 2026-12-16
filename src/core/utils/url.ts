/**
 * Indirizzo web normalizzato e sicuro da usare in un link: aggiunge «https://» se manca
 * e accetta solo http/https (niente `javascript:` o simili). Null se non valido.
 */
export function safeUrl(raw: string | null | undefined): string | null {
  const s = (raw ?? '').trim()
  if (!s) return null
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`
  try {
    const u = new URL(withScheme)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null
  } catch {
    return null
  }
}
