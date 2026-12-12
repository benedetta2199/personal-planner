import { vercelHandler } from '../../server/vercel.js'
import { handleAuthCheck } from '../../server/auth.js'

/** POST /api/auth/check — verifica il token di accesso inserito nella pagina di login (e apre la sessione del database). */
export default vercelHandler(handleAuthCheck)
