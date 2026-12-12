import { checkAccess } from './access.js'
import { SheetsError } from './googleSheets.js'
import { DriveError } from './googleDrive.js'
import {
  decodePayrollPdf,
  PayrollDuplicateError,
  PayrollSheetError,
  savePayroll,
  validatePayrollRecord,
  type PayrollExistingRow,
  type PayrollSaveOutcome,
} from './payrollSheets.js'

/**
 * POST /api/finance/payroll { record, pdf?, overwrite? }
 * Copia su Google Drive un cedolino già salvato nel database: PDF nella cartella dell'anno e riga
 * nel foglio busta_paga_<anno>. Doppioni e cedolino precedente si controllano nel database (app).
 */

export interface PayrollSaveRequest {
  method: string
  authorization?: string
  env: Record<string, string | undefined>
  body: unknown
}

export type PayrollSaveBody =
  | ({ ok: true; recordKey: string } & PayrollSaveOutcome)
  | { ok: false; code: string; message: string; existing?: PayrollExistingRow; sheetUrl?: string }

export interface PayrollSaveResponse {
  status: number
  body: PayrollSaveBody
}

const fail = (status: number, code: string, message: string): PayrollSaveResponse => ({
  status,
  body: { ok: false, code, message },
})

export async function handlePayrollSave(request: PayrollSaveRequest): Promise<PayrollSaveResponse> {
  if (request.method !== 'POST') return fail(405, 'method_not_allowed', 'Metodo non consentito.')
  const denied = checkAccess(request.env, request.authorization, 'Configura APP_ACCESS_TOKEN prima di abilitare il salvataggio dei cedolini.')
  if (denied) return fail(denied.status, denied.code, denied.message)

  const body = request.body && typeof request.body === 'object'
    ? (request.body as { record?: unknown; pdf?: unknown; overwrite?: unknown })
    : {}
  const record = validatePayrollRecord(body.record)

  if (!record || record.netPay === null || record.netPay <= 0) {
    return fail(400, 'invalid_record', 'Cedolino non valido: servono periodo, tipo busta e netto in busta positivo.')
  }
  // Il PDF è facoltativo, ma se presente deve essere integro e corrispondere al record.
  const pdf = body.pdf === undefined || body.pdf === null ? null : decodePayrollPdf(body.pdf, record.sourceHash)
  if (body.pdf && !pdf) {
    return fail(400, 'invalid_pdf', 'PDF non valido: deve essere un PDF di massimo 3 MB e corrispondere al cedolino letto.')
  }

  try {
    const outcome = await savePayroll(request.env, record, pdf, { overwrite: body.overwrite === true })
    return { status: 200, body: { ok: true, recordKey: record.recordKey, ...outcome } }
  } catch (error) {
    return toFailure(error)
  }
}

function toFailure(error: unknown): PayrollSaveResponse {
  if (error instanceof PayrollDuplicateError) {
    return { status: 409, body: { ok: false, code: error.code, message: error.message, existing: error.existing, sheetUrl: error.sheetUrl } }
  }
  if (error instanceof PayrollSheetError || error instanceof DriveError || error instanceof SheetsError) {
    return fail(error.status, error.code, error.message)
  }
  console.error('[payroll-save]', error)
  return fail(500, 'internal', 'Errore interno durante il salvataggio del cedolino.')
}
