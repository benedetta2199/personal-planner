import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'
import { modules } from './modules'
import { useAuthStore } from './auth/authStore'
import { takeSwipeScroll } from './shell/usePageSwipe'

const moduleRoutes: RouteRecordRaw[] = modules.flatMap((m) =>
  m.status === 'active' && m.routes
    ? m.routes
    : [{ path: m.path, name: `planned-${m.id}`, component: () => import('./views/ComingSoonView.vue'), props: { moduleId: m.id }, meta: { title: m.label } }],
)

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/login', name: 'login', component: () => import('./views/LoginView.vue'), meta: { title: 'Accedi', public: true } },
    { path: '/', name: 'home', component: () => import('./views/HomeView.vue'), meta: { title: 'Home' } },
    ...moduleRoutes,
    { path: '/:pathMatch(.*)*', name: 'not-found', component: () => import('./views/NotFoundView.vue'), meta: { title: 'Pagina non trovata' } },
  ],
  scrollBehavior: (to, from, saved) => {
    // Dopo uno swipe tra pagine la posizione la sistema il gesto (shell/usePageSwipe.ts).
    if (takeSwipeScroll()) return false
    if (saved) return saved
    // Un'àncora (es. /#benessere): si scende alla sezione.
    if (to.hash) return { el: to.hash, top: 16 }
    // Cambia solo un parametro della stessa pagina (il giorno mostrato, il periodo dei task): si resta dove si è,
    // così sfogliando i giorni a metà del diario non si torna in cima.
    if (to.path === from.path) return false
    return { top: 0 }
  },
})

/** Senza token si viene mandati al login; dopo l'accesso si torna alla pagina richiesta. */
router.beforeEach((to) => {
  const auth = useAuthStore()
  if (to.meta.public) return auth.isAuthenticated && to.name === 'login' ? { name: 'home' } : true
  if (!auth.isAuthenticated) return { name: 'login', query: to.fullPath !== '/' ? { redirect: to.fullPath } : {} }
  return true
})

/** Titolo della scheda dal generale al particolare: «Growth Planner · Finanze · Investimenti». */
router.afterEach((to) => {
  const title = to.meta.title as string | undefined
  const mod = modules.find((m) => to.path === m.path || to.path.startsWith(`${m.path}/`))
  const parts = ['Growth Planner', mod?.label, title].filter((p, i, all): p is string => !!p && all.indexOf(p) === i)
  document.title = parts.join(' · ')
})
