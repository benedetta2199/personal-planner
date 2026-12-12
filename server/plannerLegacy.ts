import { checkAccess } from './access.js'
import { appsScriptFromEnv } from './appsScript.js'
import { googleId, SheetsError } from './googleSheets.js'

/**
 * Dati di Agenda, Obiettivi, Abitudini e Diario salvati dalle versioni precedenti dell'app nella
 * scheda nascosta «_planner_moduli» del foglio PLANNER_SHEET_ID. Servono solo per l'importazione
 * nel database al primo avvio della nuova versione: in sola lettura, il foglio non viene toccato.
 *
 *   GET /api/planner/legacy → { ok, modules: { <id>: { updatedAt, data } } }
 *
 * Senza foglio o senza ponte Apps Script risponde senza moduli (niente da importare).
 */

export const DATA_TAB = '_planner_moduli'
export const MODULE_IDS = ['agenda', 'goals', 'habits', 'journal']

export interface StoredModule {
  updatedAt: string
  data: Record<string, unknown>
}

export type LegacyBody = { ok: true; modules: Record<string, StoredModule> } | { ok: false; code: string; message: string }

export interface LegacyRequest {
  method: string
  authorization?: string
  env: Record<string, string | undefined>
  fetchImpl?: typeof fetch
}

const fail = (status: number, code: string, message: string) => ({ status, body: { ok: false as const, code, message } })
const ok = (modules: Record<string, StoredModule>) => ({ status: 200, body: { ok: true as const, modules } })
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Copia completa scritta dalla vecchia app: prima cella con i metadati, poi il JSON a blocchi. */
export function parseStore(rows: unknown[][]): Record<string, StoredModule> {
  const meta = rows[0]?.[0]
  if (typeof meta !== 'string' || !meta.startsWith('{')) return {}
  let parsed: { modules?: unknown }
  try {
    const { chunks } = JSON.parse(meta) as { chunks: number }
    parsed = JSON.parse(rows.slice(1, 1 + chunks).map((r) => String(r[0] ?? '')).join('')) as { modules?: unknown }
  } catch {
    throw new SheetsError('data_corrupted', `La scheda «${DATA_TAB}» del foglio non è leggibile.`, 502)
  }
  const out: Record<string, StoredModule> = {}
  if (isObject(parsed.modules)) {
    for (const [id, m] of Object.entries(parsed.modules)) {
      if (MODULE_IDS.includes(id) && isObject(m) && typeof m.updatedAt === 'string' && isObject(m.data)) out[id] = { updatedAt: m.updatedAt, data: m.data }
    }
  }
  return out
}

export async function handlePlannerLegacy(req: LegacyRequest): Promise<{ status: number; body: LegacyBody }> {
  if (req.method !== 'GET') return fail(405, 'method_not_allowed', 'Metodo non consentito.')
  const denied = checkAccess(req.env, req.authorization, 'Configura APP_ACCESS_TOKEN per leggere i dati del planner.')
  if (denied) return fail(denied.status, denied.code, denied.message)

  try {
    const bridge = appsScriptFromEnv(req.env, req.fetchImpl)
    const sheetId = googleId(req.env.PLANNER_SHEET_ID)
    if (!bridge || !sheetId) return ok({})
    const { rows } = await bridge.call<{ rows: unknown[][] }>('table.read', { spreadsheetId: sheetId, tab: DATA_TAB })
    return ok(parseStore(rows))
  } catch (e) {
    // Scheda mai creata: niente da importare. (Il ponte risponde «Scheda non trovata» con un codice generico.)
    if (e instanceof SheetsError && (e.code === 'not_found' || /scheda non trovata|not found/i.test(e.message))) return ok({})
    if (e instanceof SheetsError) return fail(e.status, e.code, e.message)
    console.error('[planner-legacy]', e)
    return fail(500, 'internal', 'Errore interno durante la lettura del foglio del planner.')
  }
}
