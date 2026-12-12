import { vercelHandler } from '../../server/vercel.js'
import { handleFinanceLegacy } from '../../server/financeLegacy.js'

/** GET /api/finance/legacy — finanze delle versioni precedenti (fogli Google), per l'importazione nel database. */
export default vercelHandler(handleFinanceLegacy)
