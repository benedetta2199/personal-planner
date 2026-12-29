import { vercelHandler } from '../../server/vercel.js'
import { handleNotifyAction } from '../../server/notifications.js'

/** POST /api/notifications/action — pulsante di una notifica (bicchiere d'acqua, task fatto), dal service worker. */
export default vercelHandler((ctx) => handleNotifyAction(ctx))
