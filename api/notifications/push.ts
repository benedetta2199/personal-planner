import { vercelHandler } from '../../server/vercel.js'
import { handleNotifyPush } from '../../server/notifications.js'

/** GET /api/notifications/push — chiave pubblica per iscrivere il dispositivo; POST — notifica di prova. */
export default vercelHandler((ctx) => handleNotifyPush(ctx))
