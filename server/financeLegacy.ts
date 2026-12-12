import { checkAccess } from './access.js'
import { handleFinanceSync } from './financeSync.js'
import { handleLedger } from './ledgerSync.js'
import { handleInvestments } from './investmentSheets.js'
import type { FinanceDataset } from '../src/modules/finance/domain/types.js'
import type { CloudConfig, InvestmentConfig } from '../src/modules/finance/domain/ledger.js'

/**
 * Finanze salvate dalle versioni precedenti dell'app, per l'importazione una tantum nel database.
 * In sola lettura:
 *  - dataset del foglio del bilancio (Entrate, Uscite, Transazioni, Conti, Valute);
 *  - configurazione dell'app nella scheda nascosta «_planner» (conti, categorie, PAC, strumenti);
 *  - strumenti del foglio degli investimenti (scheda «Strumenti»).
 *
 *   GET /api/finance/legacy → { ok, sheet, config, instruments }
 *
 * Una parte non configurata manca (null o vuota). Ogni altro errore sul bilancio o sulla
 * configurazione blocca la risposta: l'importazione non deve partire con dati incompleti
 * (verrà ritentata). Gli strumenti sono anche nella configurazione: un loro errore non blocca.
 */

/** Codici che indicano «questa parte non esiste», non un guasto. */
const NOT_CONFIGURED = new Set(['not_configured', 'bridge_required'])

export interface LegacyRequest {
  method: string
  authorization?: string
  env: Record<string, string | undefined>
  fetchImpl?: typeof fetch
}

export type FinanceLegacyBody =
  | {
      ok: true
      sheet: FinanceDataset | null
      config: { config: CloudConfig; updatedAt: string | null } | null
      instruments: { category: string; subcategory: string; instrument: InvestmentConfig }[]
    }
  | { ok: false; code: string; message: string }

const fail = (status: number, code: string, message: string) => ({ status, body: { ok: false as const, code, message } })

export async function handleFinanceLegacy(req: LegacyRequest): Promise<{ status: number; body: FinanceLegacyBody }> {
  if (req.method !== 'GET') return fail(405, 'method_not_allowed', 'Metodo non consentito.')
  const denied = checkAccess(req.env, req.authorization, 'Configura APP_ACCESS_TOKEN per leggere le finanze.')
  if (denied) return fail(denied.status, denied.code, denied.message)
  const { authorization, env } = req

  const sheetRes = await handleFinanceSync({ method: 'GET', authorization, env })
  let sheet: FinanceDataset | null = null
  if (sheetRes.body.ok) sheet = sheetRes.body.dataset
  else if (!NOT_CONFIGURED.has(sheetRes.body.code)) return fail(sheetRes.status, sheetRes.body.code, `Foglio del bilancio: ${sheetRes.body.message}`)

  const cfgRes = await handleLedger({ method: 'POST', authorization, env, body: { action: 'config.get' }, fetchImpl: req.fetchImpl })
  let config: { config: CloudConfig; updatedAt: string | null } | null = null
  if (cfgRes.body.ok && 'config' in cfgRes.body) config = cfgRes.body.config ? { config: cfgRes.body.config as CloudConfig, updatedAt: cfgRes.body.updatedAt } : null
  else if (!cfgRes.body.ok && !NOT_CONFIGURED.has(cfgRes.body.code)) return fail(cfgRes.status, cfgRes.body.code, `Configurazione salvata sul foglio: ${cfgRes.body.message}`)

  const invRes = await handleInvestments({ method: 'GET', authorization, env, query: new URLSearchParams(), body: null, fetchImpl: req.fetchImpl })
  const instruments = invRes.body.ok && 'instruments' in invRes.body ? invRes.body.instruments.map(({ category, subcategory, instrument }) => ({ category, subcategory, instrument })) : []

  return { status: 200, body: { ok: true, sheet, config, instruments } }
}
