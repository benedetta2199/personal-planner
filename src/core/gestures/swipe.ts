/**
 * Swipe orizzontali con il dito, uguali in tutta l'app. Le zone si annidano e vince la più interna
 * che accetta la direzione del gesto:
 *   riga (es. task: → segna fatto)  ›  periodo (calendari, «‹ mese ›»)  ›  pagina (scheda accanto).
 * Così una riga che non ha azioni verso sinistra lascia passare lo swipe alla pagina.
 *
 * Un solo ascoltatore globale (pointer events, solo dito o penna) decide l'asse dopo pochi pixel:
 * se il movimento è verticale lascia scorrere la pagina, se è orizzontale lo consegna alla zona.
 * Non partono swipe da campi di testo, cursori, grafici (`canvas`), elementi con `data-no-swipe`,
 * dai bordi dello schermo (gesto «indietro» del telefono) né da dentro una barra che scorre in orizzontale.
 * Le zone dentro un <dialog> non passano il gesto a quelle fuori.
 */
import { nextTick, onBeforeUnmount, toValue, watch, type MaybeRefOrGetter } from 'vue'
import { createSwipeTracker, rubberBand, type SwipeDir, type SwipeTracker } from './swipeTracker'
import { follow, haptic, release, slideIn } from './motion'

export type { SwipeDir } from './swipeTracker'

export interface SwipeZone {
  /** La zona gestisce uno swipe in questa direzione (verso cui si muove il dito)? */
  accepts: (dir: SwipeDir) => boolean
  /** Distanza in px oltre la quale, lasciando, il gesto si conferma (predefinita 72). */
  threshold?: number | (() => number)
  start?: (dir: SwipeDir) => void
  /** `dx`: spostamento dall'inizio; `progress`: quota della soglia raggiunta nel verso del gesto (≥ 1 = si conferma). */
  move: (dx: number, progress: number) => void
  end: (commit: boolean, dir: SwipeDir) => void
}

const zones = new WeakMap<Element, SwipeZone>()

/** Dove un trascinamento orizzontale ha già un significato proprio. */
const IGNORE = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), canvas, [data-no-swipe]'
/** Fascia ai bordi dello schermo lasciata ai gesti del sistema (indietro / avanti). */
const EDGE = 16
const DEFAULT_THRESHOLD = 72

interface Gesture {
  pointer: number
  tracker: SwipeTracker
  chain: SwipeZone[]
  zone: SwipeZone | null
  dir: SwipeDir
  threshold: number
  armed: boolean
}
let active: Gesture | null = null

function scrollsHorizontally(el: Element): boolean {
  if (el.scrollWidth <= el.clientWidth + 1) return false
  const o = getComputedStyle(el).overflowX
  return o === 'auto' || o === 'scroll'
}

/** Zone attraversate dal punto toccato verso l'esterno, fino a un <dialog> o a una barra a scorrimento orizzontale. */
function zonesFrom(target: Element): SwipeZone[] {
  const out: SwipeZone[] = []
  for (let el: Element | null = target; el; el = el.parentElement) {
    const z = zones.get(el)
    if (z) out.push(z)
    if (el.tagName === 'DIALOG' || (el !== document.documentElement && scrollsHorizontally(el))) break
  }
  return out
}

function onDown(e: PointerEvent) {
  // Un secondo dito (zoom) annulla il gesto in corso; un nuovo primo dito ne chiude uno rimasto in sospeso.
  if (active) {
    finish(false)
    if (!e.isPrimary) return
  }
  if (e.pointerType === 'mouse' || !e.isPrimary) return
  const target = e.target
  if (!(target instanceof Element) || target.closest(IGNORE)) return
  if (e.clientX < EDGE || e.clientX > window.innerWidth - EDGE) return
  if (String(window.getSelection() ?? '')) return
  const chain = zonesFrom(target)
  if (!chain.length) return
  active = {
    pointer: e.pointerId,
    tracker: createSwipeTracker({ x: e.clientX, y: e.clientY, t: e.timeStamp }),
    chain,
    zone: null,
    dir: 'left',
    threshold: DEFAULT_THRESHOLD,
    armed: false,
  }
}

function onMove(e: PointerEvent) {
  const g = active
  if (!g || e.pointerId !== g.pointer) return
  const axis = g.tracker.move({ x: e.clientX, y: e.clientY, t: e.timeStamp })
  if (!g.zone) {
    if (axis === 'pending') return
    const dir = g.tracker.dir()
    const zone = axis === 'x' ? g.chain.find((z) => z.accepts(dir)) : undefined
    if (!zone) {
      active = null
      return
    }
    g.zone = zone
    g.dir = dir
    g.threshold = toValue(zone.threshold) ?? DEFAULT_THRESHOLD
    document.documentElement.classList.add('is-swiping')
    zone.start?.(dir)
  }
  const dx = g.tracker.dx
  const progress = Math.max(0, (g.dir === 'left' ? -dx : dx) / g.threshold)
  // Vibrazione leggera quando, lasciando, il gesto si conferma (e di nuovo se si torna oltre).
  if (progress >= 1 && !g.armed) haptic()
  g.armed = progress >= 1
  g.zone.move(dx, progress)
}

function finish(ok: boolean) {
  const g = active
  active = null
  if (!g?.zone) return
  document.documentElement.classList.remove('is-swiping')
  g.zone.end(ok && g.tracker.commits(g.threshold, g.dir === 'left' ? -1 : 1), g.dir)
  swallowClick()
}

/** Il dito che si alza dopo uno swipe non deve anche «cliccare» ciò che c'è sotto. */
function swallowClick() {
  const stop = (e: Event) => {
    e.stopPropagation()
    e.preventDefault()
  }
  window.addEventListener('click', stop, { capture: true, once: true })
  setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 350)
}

let installed = false
function install() {
  if (installed || typeof window === 'undefined') return
  installed = true
  const opts = { capture: true, passive: true }
  window.addEventListener('pointerdown', onDown, opts)
  window.addEventListener('pointermove', onMove, opts)
  window.addEventListener('pointerup', (e) => e.pointerId === active?.pointer && finish(true), opts)
  // Il browser ha preso il gesto (scorrimento, zoom) o l'app è passata in secondo piano.
  window.addEventListener('pointercancel', (e) => e.pointerId === active?.pointer && finish(false), opts)
  window.addEventListener('blur', () => finish(false))
}

/** Registra una zona di swipe su un elemento; restituisce la funzione per toglierla. */
export function registerSwipe(el: Element, zone: SwipeZone): () => void {
  install()
  zones.set(el, zone)
  return () => {
    if (zones.get(el) === zone) zones.delete(el)
  }
}

/** Zona di swipe su un elemento del componente (ref del template), attiva finché il componente è montato. */
export function useSwipe(target: MaybeRefOrGetter<HTMLElement | null | undefined>, zone: SwipeZone) {
  let off: (() => void) | null = null
  watch(
    () => toValue(target),
    (el) => {
      off?.()
      off = el ? registerSwipe(el, zone) : null
    },
    { immediate: true, flush: 'post' },
  )
  onBeforeUnmount(() => off?.())
}

/**
 * Swipe che cambia periodo (giorno, settimana, mese): a sinistra il successivo, a destra il precedente,
 * come sfogliare un calendario. Il contenuto segue il dito con un po' di resistenza e, cambiato il
 * periodo, rientra dal lato opposto.
 */
export function usePeriodSwipe(
  zone: MaybeRefOrGetter<HTMLElement | null | undefined>,
  content: MaybeRefOrGetter<HTMLElement | null | undefined>,
  go: { prev: () => void; next: () => void },
) {
  useSwipe(zone, {
    accepts: () => true,
    threshold: 64,
    move(dx, progress) {
      const el = toValue(content)
      if (el) follow(el, rubberBand(dx, 110), 1 - Math.min(progress, 1) * 0.25)
    },
    async end(commit, dir) {
      const el = toValue(content)
      if (!commit) {
        if (el) void release(el)
        return
      }
      if (dir === 'left') go.next()
      else go.prev()
      await nextTick()
      if (el) void slideIn(el, dir, 44)
    },
  })
}
