import type { AppModule } from '@/app/modules'
import { dashboardTabs, financeRoutes, financeTabs, manageTabs } from './routes'

export const financeModule: AppModule = {
  id: 'finance',
  label: 'Finanze',
  description: 'Conti, entrate, uscite, investimenti e patrimonio',
  icon: 'wallet',
  path: '/finanze',
  status: 'active',
  routes: financeRoutes,
  sections: [...financeTabs, { name: 'finance-manage', label: 'Gestione', icon: 'gear' }],
  // Mese → le pagine della Panoramica → Investimenti; la Gestione (ingranaggio) si sfoglia a parte.
  swipe: [
    financeTabs.flatMap((t) =>
      t.name === 'finance-dashboard' ? dashboardTabs.map((d) => ({ name: d.name, label: d.label, group: t.label })) : [{ name: t.name, label: t.label }],
    ),
    manageTabs.map((t) => ({ name: t.name, label: t.label, group: 'Gestione' })),
  ],
}
