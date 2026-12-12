import { vercelHandler } from '../../server/vercel.js'
import { handlePayrollLegacy } from '../../server/payrollLegacy.js'

/** GET /api/finance/payroll-legacy — cedolini dei fogli busta_paga_<anno>, per l'importazione nel database. */
export default vercelHandler(handlePayrollLegacy)
