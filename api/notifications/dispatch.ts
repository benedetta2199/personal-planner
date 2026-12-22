import { vercelHandler } from '../../server/vercel.js'
import { handleNotifyDispatch } from '../../server/notifications.js'

/** POST /api/notifications/dispatch — chiamato da pg_cron (Supabase) ogni pochi minuti: invia i promemoria dovuti. */
export default vercelHandler((ctx) => handleNotifyDispatch(ctx))
