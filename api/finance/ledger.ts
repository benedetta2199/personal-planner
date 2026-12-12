import { vercelHandler } from '../../server/vercel.js'
import { handleLedger } from '../../server/ledgerSync.js'

/** POST /api/finance/ledger — salva voci e configurazione dell'app sul foglio Google del bilancio. */
export default vercelHandler(handleLedger)
