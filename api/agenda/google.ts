import { vercelHandler } from '../../server/vercel.js'
import { handleGoogleCalendar } from '../../server/googleCalendar.js'

/** GET /api/agenda/google — eventi dei tuoi calendari Google; POST — allinea il calendario «Growth Planner» agli impegni. */
export default vercelHandler((ctx) => handleGoogleCalendar(ctx))
