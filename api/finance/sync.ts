import { vercelHandler } from '../../server/vercel.js'
import { handleFinanceSync } from '../../server/financeSync.js'

/** GET /api/finance/sync — legge Google Sheets e restituisce il dataset validato. */
export default vercelHandler(handleFinanceSync)
