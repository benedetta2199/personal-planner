import type { AppModule } from '@/app/modules'
import type { RouteRecordRaw } from 'vue-router'
import { agendaSections, agendaTabs } from './sections'

const routes: RouteRecordRaw[] = [
  {
    path: '/agenda',
    component: () => import('./views/AgendaLayout.vue'),
    children: [
      { path: '', name: 'agenda-today', component: () => import('./views/DayView.vue'), meta: { title: 'Oggi' } },
      { path: 'calendario', name: 'agenda-calendar', component: () => import('./views/CalendarView.vue'), meta: { title: 'Calendario' } },
      { path: 'lista', name: 'agenda-tasks', component: () => import('./views/TasksView.vue'), meta: { title: 'Lista' } },
      // Prima Task ed Eventi erano due pagine: ora sono la Lista, con il filtro sul tipo.
      { path: 'task', redirect: (to) => ({ name: 'agenda-tasks', query: { ...to.query, tipo: 'task' } }) },
      { path: 'eventi', redirect: { name: 'agenda-tasks', query: { tipo: 'eventi', period: 'month' } } },
      { path: 'diario', name: 'agenda-journal', component: () => import('./views/JournalView.vue'), meta: { title: 'Diario' } },
      // Il riepilogo del benessere ora è nella Home.
      { path: 'benessere', name: 'agenda-wellbeing', redirect: { name: 'home', hash: '#benessere' } },
      { path: 'traguardi', name: 'agenda-rewards', component: () => import('./views/RewardsView.vue'), meta: { title: 'Traguardi' } },
      { path: 'scadenze', name: 'agenda-commitments', component: () => import('./views/CommitmentsView.vue'), meta: { title: 'Gestisci gli impegni' } },
      { path: 'obiettivi', name: 'goals', component: () => import('@/modules/goals/GoalsView.vue'), props: { embedded: true }, meta: { title: 'Obiettivi' } },
      { path: 'abitudini', name: 'habits', component: () => import('@/modules/habits/HabitsView.vue'), props: { embedded: true }, meta: { title: 'Abitudini' } },
    ],
  },
  // Indirizzi delle versioni precedenti (pagine separate)
  { path: '/obiettivi', redirect: { name: 'goals' } },
  { path: '/abitudini', redirect: { name: 'habits' } },
  { path: '/diario', redirect: (to) => ({ name: to.query.nuovo !== undefined ? 'agenda-today' : 'agenda-journal', query: to.query }) },
]

/** Agenda: giornata, pianificazione (calendario, lista, impegni), benessere e crescita in un'unica pagina divisa in schede (vedi sections.ts). */
export const agendaModule: AppModule = {
  id: 'agenda',
  label: 'Agenda',
  description: 'Giornata, benessere, diario, task, eventi, scadenze, obiettivi e abitudini',
  icon: 'calendar',
  path: '/agenda',
  status: 'active',
  routes,
  sections: agendaSections,
  // Tutte le pagine delle quattro schede, nell'ordine delle schede e delle sotto-schede (Traguardi compreso, in fondo).
  swipe: [agendaTabs.flatMap((t) => t.pages.map((p) => ({ name: p.name, label: p.label, group: t.pages.length > 1 ? t.label : undefined })))],
}
