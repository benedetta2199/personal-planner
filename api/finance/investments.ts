import { vercelHandler } from '../../server/vercel.js'
import { handleInvestments } from '../../server/investmentSheets.js'

/** GET/PUT/DELETE /api/finance/investments — strumenti di investimento sul Google Sheet dedicato. */
export default vercelHandler(handleInvestments)
