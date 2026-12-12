import { vercelHandler } from '../../server/vercel.js'
import { handleQuotes } from '../../server/quotes.js'

/** GET /api/finance/quotes — quotazioni giornaliere e ricerca ticker. */
export default vercelHandler(handleQuotes)
