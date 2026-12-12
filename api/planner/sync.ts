import { vercelHandler } from '../../server/vercel.js'
import { handlePlannerSync } from '../../server/plannerSync.js'

/** POST /api/planner/sync — salva e rilegge Agenda, Obiettivi, Abitudini e Diario sul foglio Google. */
export default vercelHandler(handlePlannerSync)
