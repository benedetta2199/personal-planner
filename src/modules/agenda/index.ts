import type { AppModule } from '@/app/modules'
import type { RouteRecordRaw } from 'vue-router'
import { agendaSections, agendaTabs } from './sections'

const routes: RouteRecordRaw[] = [
  {
    path: '/agenda',
    component: () => import('./views/AgendaLayout.vue'),
    children: [
      { path: '', name: 'agenda-today', component: () => import('./views/DayView.vue'), meta: { title: 'Oggi' } },
      { path: 'task', name: 'agenda-tasks', component: () => import('./views/TasksView.vue'), meta: { title: 'Task' } },
      { path: 'eventi', name: 'agenda-events', component: () => import('./views/EventsView.vue'), meta: { title: 'Eventi' } },
      { path: 'calendario', name: 'agenda-calendar', component: () => import('./views/CalendarView.vue'), meta: { title: 'Calendario' } },
      { path: 'diario', name: 'agenda-journal', component: () => import('./views/JournalView.vue'), meta: { title: 'Diario' } },
      { path: 'benessere', name: 'agenda-wellbeing', component: () => import('./views/WellbeingView.vue'), meta: { title: 'Benessere' } },
      { path: 'traguardi', name: 'agenda-rewards', component: () => import('./views/RewardsView.vue'), meta: { title: 'Traguardi' } },
      { path: 'scadenze', name: 'agenda-commitments', component: () => import('./views/CommitmentsView.vue'), meta: { title: 'Tutti gli impegni' } },
      { path: 'obiettivi', name: 'goals', component: () => import('@/modules/goals/GoalsView.vue'), props: { embedded: true }, meta: { title: 'Obiettivi' } },
      { path: 'abitudini', name: 'habits', component: () => import('@/modules/habits/HabitsView.vue'), props: { embedded: true }, meta: { title: 'Abitudini' } },
    ],
  },
  // Indirizzi delle versioni precedenti (pagine separate)
  { path: '/obiettivi', redirect: { name: 'goals' } },
  { path: '/abitudini', redirect: { name: 'habits' } },
  { path: '/diario', redirect: (to) => ({ name: to.query.nuovo !== undefined ? 'agenda-today' : 'agenda-journal', query: to.query }) },
]

/** Agenda: giornata (impegni, benessere, diario), task, eventi, scadenze, obiettivi e abitudini in un'unica pagina divisa in sotto-sezioni. */
export const agendaModule: AppModule = {
  id: 'agenda',
  label: 'Agenda',
  description: 'Giornata, benessere, diario, task, eventi, scadenze, obiettivi e abitudini',
  icon: 'calendar',
  path: '/agenda',
  status: 'active',
  routes,
  sections: agendaSections,
  // Tutte le pagine delle quattro schede, nell'ordine delle schede e delle sotto-schede.
  swipe: [agendaTabs.flatMap((t) => t.pages.map((p) => ({ name: p.name, label: p.label, group: t.pages.length > 1 ? t.label : undefined })))],
}
