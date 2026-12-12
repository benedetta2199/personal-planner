import { vercelHandler } from '../../server/vercel.js'
import { handlePayrollSave } from '../../server/payrollSync.js'

/** POST /api/finance/payroll — salva il cedolino confermato nel foglio annuale e il PDF nella cartella Drive. */
export default vercelHandler(handlePayrollSave)
