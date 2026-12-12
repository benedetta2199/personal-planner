import type { RouteRecordRaw } from 'vue-router'
import type { IconName } from '@/core/ui/icons'
import { financeModule } from '@/modules/finance'
import { agendaModule } from '@/modules/agenda'

/** Una pagina nella fila dello swipe: nome della route, etichetta e scheda che la raccoglie. */
export interface SwipePage {
  name: string
  label: string
  /** Scheda di primo livello che contiene la pagina (es. «Panoramica» per «Annuale»). */
  group?: string
}

/**
 * Contratto di un modulo della piattaforma. Per aggiungere un modulo:
 * 1. crea `src/modules/<nome>/` con domain/, data/, store/, components/, views/
 * 2. esporta un `AppModule` da `src/modules/<nome>/index.ts`
 * 3. registralo qui sotto: navigazione e route vengono generate automaticamente.
 */
export interface AppModule {
  id: string
  label: string
  description: string
  icon: IconName
  path: string
  status: 'active' | 'planned'
  routes?: RouteRecordRaw[]
  /** Sezioni raggiungibili direttamente dal sottomenu della barra laterale (nome della route). */
  sections?: { name: string; label: string; icon: IconName; group?: string }[]
  /**
   * Pagine che si sfogliano con lo swipe su mobile, nell'ordine in cui compaiono nei menu.
   * La prima fila continua quella della Home e degli altri moduli (come la barra in basso);
   * le altre (es. Gestione) restano a sé.
   */
  swipe?: SwipePage[][]
}

const planned = (id: string, label: string, icon: IconName, description: string): AppModule => ({
  id,
  label,
  icon,
  description,
  path: `/${id}`,
  status: 'planned',
})

export const modules: AppModule[] = [financeModule, agendaModule]

/** Segnaposto per moduli futuri: `planned('id', 'Etichetta', 'icona', 'Descrizione')`. */
export { planned }
