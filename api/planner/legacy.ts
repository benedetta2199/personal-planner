import { vercelHandler } from '../../server/vercel.js'
import { handlePlannerLegacy } from '../../server/plannerLegacy.js'

/** GET /api/planner/legacy — dati del planner delle versioni precedenti (foglio Google), per l'importazione nel database. */
export default vercelHandler(handlePlannerLegacy)
