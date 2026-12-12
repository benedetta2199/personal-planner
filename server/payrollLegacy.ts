import { checkAccess } from './access.js'
import { googleId, SheetsError } from './googleSheets.js'
import { DriveError } from './googleDrive.js'
import { PayrollSheetError, readPayrollYear, type LegacyPayslip } from './payrollSheets.js'

/**
 * Cedolini già salvati nei fogli busta_paga_<anno> su Drive, per l'importazione una tantum nel database.
 *
 *   GET /api/finance/payroll-legacy?years=2025,2026 → { ok, payslips }
 *
 * L'app chiede solo gli anni in cui ci sono stipendi tra i movimenti: lì le cartelle esistono già,
 * quindi la lettura non crea niente. Senza cartella Drive configurata risponde senza cedolini.
 */

export interface PayrollLegacyRequest {
  method: string
  authorization?: string
  env: Record<string, string | undefined>
  query: URLSearchParams
}

export type PayrollLegacyBody = { ok: true; payslips: LegacyPayslip[] } | { ok: false; code: string; message: string }

const fail = (status: number, code: string, message: string) => ({ status, body: { ok: false as const, code, message } })

/** Anni richiesti: al massimo 10, tra il 2000 e l'anno prossimo. */
export function parseYears(raw: string | null, now = new Date()): number[] {
  const max = now.getFullYear() + 1
  const years = (raw ?? '')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((y) => Number.isInteger(y) && y >= 2000 && y <= max)
  return [...new Set(years)].sort().slice(0, 10)
}

export async function handlePayrollLegacy(req: PayrollLegacyRequest): Promise<{ status: number; body: PayrollLegacyBody }> {
  if (req.method !== 'GET') return fail(405, 'method_not_allowed', 'Metodo non consentito.')
  const denied = checkAccess(req.env, req.authorization, 'Configura APP_ACCESS_TOKEN per leggere i cedolini.')
  if (denied) return fail(denied.status, denied.code, denied.message)
  if (!googleId(req.env.GOOGLE_DRIVE_ROOT_FOLDER_ID)) return { status: 200, body: { ok: true, payslips: [] } }

  try {
    const payslips: LegacyPayslip[] = []
    for (const year of parseYears(req.query.get('years'))) payslips.push(...(await readPayrollYear(req.env, year)).payslips)
    return { status: 200, body: { ok: true, payslips } }
  } catch (e) {
    if (e instanceof PayrollSheetError || e instanceof DriveError || e instanceof SheetsError) return fail(e.status, e.code, e.message)
    console.error('[payroll-legacy]', e)
    return fail(500, 'internal', 'Errore interno durante la lettura dei cedolini.')
  }
}
