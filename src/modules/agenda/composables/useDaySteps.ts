import { computed, inject, nextTick, provide, ref, watch, type ComputedRef, type InjectionKey, type Ref } from 'vue'
import { useMediaQuery } from '@/core/utils/useMediaQuery'
import { prefersReducedMotion } from '@/core/gestures/motion'
import type { IsoDay } from '@/core/utils/dates'
import { SECTIONS, type SectionId } from '../domain/daylog'

/**
 * Check-in a passi sugli schermi a una colonna (telefono, tablet in verticale): le sezioni della giornata diventano
 * una fisarmonica, una aperta alla volta e le altre chiuse in una riga con il riepilogo; «Avanti» apre la prossima
 * ancora da compilare. Sugli schermi larghi più sezioni possono stare aperte insieme.
 * In entrambi i casi, aprendo un giorno le sezioni già compilate partono chiuse (resta visibile il riepilogo).
 *
 * Sul telefono (`sheet`) ogni sezione è una piccola card: toccandola si apre un pannello dal basso per compilarla o
 * leggerla, una alla volta; aprendo un giorno non si apre niente da solo.
 *
 * Le sezioni «in pagina» (`inline`, il diario) non diventano card né entrano nella fisarmonica: restano nella pagina
 * con la loro riga, aperte se ancora da compilare quando si apre il giorno, e si chiudono solo toccandone la riga
 * (o passando alla sezione successiva con la freccia).
 *
 * La pagina del giorno lo crea con `provideDaySteps`; ogni `DaySection` lo legge con `useDaySteps`.
 */
export interface DaySteps {
  /** Vero sugli schermi stretti: le sezioni si aprono una alla volta. */
  active: Ref<boolean>
  /** Vero sul telefono: ogni sezione si apre in un pannello dal basso. */
  sheet: Ref<boolean>
  /** Sezione aperta (null = tutte chiuse). */
  open: Ref<SectionId | null>
  /** Sezioni «in pagina» aperte (schermi stretti). */
  pinned: Ref<Set<SectionId>>
  /** Vero se la sezione resta nella pagina anche sul telefono. */
  isInline(id: SectionId): boolean
  /** Sezioni nell'ordine in cui compaiono nella pagina (sul telefono può essere diverso). */
  order: ComputedRef<Section[]>
  /** Schermi larghi: sezioni aperte (all'apertura del giorno, quelle non ancora compilate). */
  expanded: Ref<Set<SectionId>>
  /** Vero se la sezione è aperta, secondo la modalità dello schermo. */
  isOpen(id: SectionId): boolean
  /** Apre o chiude una sezione toccandone la riga. */
  toggle(id: SectionId): void
  /** Prossima sezione da compilare dopo `id` (ricominciando dall'inizio), null se sono tutte compilate. */
  nextOf(id: SectionId): Section | null
  /** Apre la prossima da compilare, o chiude tutto se non ce ne sono più. */
  advance(id: SectionId): void
  /** Porta in vista una sezione (e la apre, sugli schermi stretti). */
  show(id: SectionId): void
  /** Chiude la sezione aperta (pannello del telefono). */
  close(): void
}

/** Stessa soglia della pagina del giorno, che sotto i 1000 px va su una colonna sola. */
export const STEPS_MEDIA = '(max-width: 1000px)'
/** Stesso punto di passaggio del layout mobile dell'app (App.vue) e dei pannelli dal basso (UiDialog). */
export const SHEET_MEDIA = '(max-width: 640px)'

const KEY: InjectionKey<DaySteps> = Symbol('daySteps')
type Section = (typeof SECTIONS)[number]

export function provideDaySteps(date: Ref<IsoDay>, filled: Ref<Set<SectionId>>, opts: { inline?: SectionId[]; sheetOrder?: SectionId[] } = {}): DaySteps {
  const active = useMediaQuery(STEPS_MEDIA)
  const sheet = useMediaQuery(SHEET_MEDIA)
  const byId = (id: SectionId) => SECTIONS.find((s) => s.id === id)!
  const order = computed<Section[]>(() => (sheet.value && opts.sheetOrder ? opts.sheetOrder.map(byId) : [...SECTIONS]))
  const inline = new Set<SectionId>(opts.inline ?? [])
  const isInline = (id: SectionId) => inline.has(id)
  /** Sul telefono nessun pannello si apre da solo; le sezioni in pagina hanno il loro stato. */
  const firstToFill = () => (sheet.value ? null : (SECTIONS.find((s) => !filled.value.has(s.id) && !inline.has(s.id))?.id ?? null))
  const toFill = () => new Set(SECTIONS.filter((s) => !filled.value.has(s.id)).map((s) => s.id))
  const inlineToFill = () => new Set([...inline].filter((id) => !filled.value.has(id)))
  const open = ref<SectionId | null>(firstToFill())
  const expanded = ref<Set<SectionId>>(toFill())
  const pinned = ref<Set<SectionId>>(inlineToFill())
  // Un altro giorno: si riparte dalla sua prima sezione da compilare (dopo che la bozza del giorno è stata caricata).
  watch(date, () => {
    open.value = firstToFill()
    expanded.value = toFill()
    pinned.value = inlineToFill()
  }, { flush: 'post' })
  const isOpen = (id: SectionId) => (!active.value ? expanded.value.has(id) : inline.has(id) ? pinned.value.has(id) : open.value === id)
  function setPinned(id: SectionId, on: boolean) {
    const next = new Set(pinned.value)
    if (on) next.add(id)
    else next.delete(id)
    pinned.value = next
  }

  async function scrollTo(id: SectionId) {
    if (sheet.value && !inline.has(id)) return
    await nextTick()
    document.getElementById(`sec-${id}`)?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' })
  }
  function nextOf(id: SectionId) {
    const list = order.value
    const i = list.findIndex((s) => s.id === id)
    return [...list.slice(i + 1), ...list.slice(0, i)].find((s) => !filled.value.has(s.id)) ?? null
  }
  function toggle(id: SectionId) {
    if (!active.value) {
      const next = new Set(expanded.value)
      if (!next.delete(id)) next.add(id)
      expanded.value = next
      return
    }
    if (inline.has(id)) return setPinned(id, !pinned.value.has(id))
    open.value = open.value === id ? null : id
    // Chiudendosi, la sezione aperta sopra fa salire quella toccata: la si riporta in vista.
    if (open.value) void scrollTo(id)
  }
  function show(id: SectionId) {
    if (active.value && inline.has(id)) {
      // Sul telefono si chiude l'eventuale pannello aperto e si porta in vista la sezione nella pagina.
      if (sheet.value) open.value = null
      setPinned(id, true)
    } else if (active.value) open.value = id
    else if (!expanded.value.has(id)) expanded.value = new Set([...expanded.value, id])
    void scrollTo(id)
  }
  function advance(id: SectionId) {
    const next = nextOf(id)
    // Una sezione in pagina si chiude passando alla successiva.
    if (active.value && inline.has(id)) setPinned(id, false)
    if (next) return show(next.id)
    open.value = null
    void scrollTo(id)
  }
  function close() {
    open.value = null
  }

  const steps: DaySteps = { active, sheet, open, pinned, isInline, order, expanded, isOpen, toggle, nextOf, advance, show, close }
  provide(KEY, steps)
  return steps
}

/** Il check-in a passi della pagina del giorno, se la sezione è dentro di essa (altrimenti null). */
export const useDaySteps = () => inject(KEY, null)
