/**
 * Swipe sul contenuto per passare alla pagina accanto (ordine in `swipePages.ts`).
 *
 * Si muove solo la parte che cambia: la vista più esterna diversa tra le due pagine. Da «Mese» a
 * «Panoramica» scorre il contenuto sotto le schede delle finanze, mentre intestazione e schede restano
 * ferme e l'indicatore della scheda scivola sulla nuova. Durante il gesto un'etichetta al bordo dice
 * dove si arriva; lasciando oltre la soglia il contenuto esce, la pagina cambia e la nuova entra dal
 * lato opposto. Ai capi della fila il contenuto oppone resistenza e torna a posto.
 */
import { nextTick, reactive, type Ref } from 'vue'
import { isNavigationFailure, useRoute, useRouter, type RouteLocationMatched } from 'vue-router'
import { useSwipe, type SwipeDir } from '@/core/gestures/swipe'
import { rubberBand } from '@/core/gestures/swipeTracker'
import { clear, follow, release, slideIn, slideOut } from '@/core/gestures/motion'
import { modules } from '../modules'
import { buildStrips, neighborsIn, type SwipeTarget } from './swipePages'

export interface SwipeHint {
  /** Bordo da cui compare l'etichetta (null = nascosta). */
  side: 'left' | 'right' | null
  label: string
  caption: string
  /** Quota della soglia raggiunta (≥ 1: lasciando si cambia pagina). */
  progress: number
}

const strips = buildStrips(modules)

let keepScroll = false
/**
 * Per lo scrollBehavior del router: dopo uno swipe la posizione non torna in cima,
 * la sistema il gesto (la nuova pagina parte da dove inizia il contenuto cambiato).
 */
export function takeSwipeScroll(): boolean {
  const keep = keepScroll
  keepScroll = false
  return keep
}

export function usePageSwipe(zone: Ref<HTMLElement | null>, page: Ref<HTMLElement | null>) {
  const route = useRoute()
  const router = useRouter()
  const hint = reactive<SwipeHint>({ side: null, label: '', caption: '', progress: 0 })

  let busy = false
  let to: SwipeTarget | null = null
  let el: HTMLElement | null = null
  let depth = -1

  const viewEl = (matched: RouteLocationMatched[], d: number): HTMLElement | null => {
    const inst = matched[d]?.instances.default as { $el?: unknown } | null | undefined
    return inst?.$el instanceof HTMLElement ? inst.$el : null
  }
  /** Ben visibile: muoverla deve dare un riscontro a chi guarda. */
  const onScreen = (node: HTMLElement) => {
    const r = node.getBoundingClientRect()
    return r.bottom > 120 && r.top < window.innerHeight - 160
  }

  /** Elemento da muovere: la vista che cambia o, se è fuori schermo, quella che la contiene. */
  function moving(target: string | null): { el: HTMLElement | null; depth: number } {
    const cur = route.matched
    let d = cur.length - 1
    if (target) {
      const next = router.resolve({ name: target }).matched
      d = 0
      while (d < cur.length && d < next.length && cur[d] === next[d]) d++
    }
    for (; d >= 0; d--) {
      const node = viewEl(cur, d)
      if (node && onScreen(node)) return { el: node, depth: d }
    }
    return { el: page.value, depth: -1 }
  }

  useSwipe(zone, {
    accepts: () => !busy,
    threshold: () => Math.min(120, window.innerWidth * 0.3),
    start(dir: SwipeDir) {
      const n = neighborsIn(strips, String(route.name ?? ''))
      to = dir === 'left' ? n.next : n.prev
      ;({ el, depth } = moving(to?.name ?? null))
      if (to) Object.assign(hint, { side: dir === 'left' ? 'right' : 'left', label: to.label, caption: to.caption, progress: 0 })
    },
    move(dx, progress) {
      if (!el) return
      if (!to) return follow(el, rubberBand(dx, 36))
      follow(el, rubberBand(dx, 160), 1 - Math.min(progress, 1) * 0.3)
      hint.progress = progress
    },
    async end(commit, dir) {
      hint.side = null
      const from = el
      const target = to
      el = null
      to = null
      if (!from) return
      if (!commit || !target) return void release(from)

      busy = true
      try {
        // Prima esce il contenuto, poi cambia la pagina: una pagina già caricata non compare ferma per un istante.
        await slideOut(from, dir)
        keepScroll = true
        const result = await router.push({ name: target.name })
        await nextTick()
        if (isNavigationFailure(result)) {
          await slideIn(from, dir === 'left' ? 'right' : 'left')
          return
        }
        const next = (depth >= 0 ? viewEl(router.currentRoute.value.matched, depth) : null) ?? page.value
        if (from !== next) clear(from)
        if (!next) return
        // Se si era scesi oltre l'inizio del contenuto cambiato, la nuova pagina si mostra dal suo inizio.
        const top = next.getBoundingClientRect().top
        if (top < 0) window.scrollTo(0, window.scrollY + top - 12)
        await slideIn(next, dir)
      } finally {
        keepScroll = false
        busy = false
      }
    },
  })

  return hint
}
