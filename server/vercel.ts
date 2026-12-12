import type { VercelRequest, VercelResponse } from '@vercel/node'

/** Dati di una richiesta, indipendenti dal runtime (funzione Vercel o dev server di Vite). */
export interface ApiContext {
  method: string
  authorization?: string
  env: Record<string, string | undefined>
  query: URLSearchParams
  body: unknown
}

export interface ApiResult {
  status: number
  body: unknown
}

/**
 * Funzione Vercel a partire da un gestore di `server/`: legge metodo, token, query e corpo,
 * risponde in JSON senza cache. In sviluppo il dev server di Vite chiama la stessa funzione
 * passando le variabili del file .env come terzo argomento (vedi vite.config.ts).
 */
export function vercelHandler(run: (ctx: ApiContext) => Promise<ApiResult>) {
  return async (req: VercelRequest, res: VercelResponse, env: Record<string, string | undefined> = process.env) => {
    let result: ApiResult
    try {
      const query = new URLSearchParams()
      for (const [k, v] of Object.entries(req.query ?? {})) query.set(k, Array.isArray(v) ? v.join(',') : String(v))
      result = await run({ method: req.method ?? 'GET', authorization: req.headers.authorization, env, query, body: req.body })
    } catch (e) {
      console.error('[api]', e)
      result = { status: 500, body: { ok: false, code: 'internal', message: 'Errore interno del server.' } }
    }
    res.setHeader('Cache-Control', 'no-store')
    res.status(result.status).json(result.body)
  }
}
