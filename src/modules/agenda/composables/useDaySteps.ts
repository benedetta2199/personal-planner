import { inject, nextTick, provide, ref, watch, type InjectionKey, type Ref } from 'vue'
import { useMediaQuery } from '@/core/utils/useMediaQuery'
import { prefersReducedMotion } from '@/core/gestures/motion'
import type { IsoDay } from '@/core/utils/dates'
import { SECTIONS, type SectionId } from '../domain/daylog'

/**
 * Check-in a passi sugli schermi a una colonna (telefono, tablet in verticale): le sezioni della giornata diventano
 * una fisarmonica, una aperta alla volta e le altre chiuse in una riga con il riepilogo; «Avanti» apre la prossima
 * ancora da compilare. Sugli schermi larghi le sezioni restano tutte aperte, come prima.
 *
 * La pagina del giorno lo crea con `provideDaySteps`; ogni `DaySection` lo legge con `useDaySteps`.
 */
export interface DaySteps {
  /** Vero sugli schermi stretti: le sezioni si aprono una alla volta. */
  active: Ref<boolean>
  /** Sezione aperta (null = tutte chiuse). */
  open: Ref<SectionId | null>
  /** Apre o chiude una sezione toccandone la riga. */
  toggle(id: SectionId): void
  /** Prossima sezione da compilare dopo `id` (ricominciando dall'inizio), null se sono tutte compilate. */
  nextOf(id: SectionId): (typeof SECTIONS)[number] | null
  /** Apre la prossima da compilare, o chiude tutto se non ce ne sono più. */
  advance(id: SectionId): void
  /** Porta in vista una sezione (e la apre, sugli schermi stretti). */
  show(id: SectionId): void
}

/** Stessa soglia della pagina del giorno, che sotto i 1000 px va su una colonna sola. */
export const STEPS_MEDIA = '(max-width: 1000px)'

const KEY: InjectionKey<DaySteps> = Symbol('daySteps')

export function provideDaySteps(date: Ref<IsoDay>, filled: Ref<Set<SectionId>>): DaySteps {
  const active = useMediaQuery(STEPS_MEDIA)
  const firstToFill = () => SECTIONS.find((s) => !filled.value.has(s.id))?.id ?? null
  const open = ref<SectionId | null>(firstToFill())
  // Un altro giorno: si riparte dalla sua prima sezione da compilare (dopo che la bozza del giorno è stata caricata).
  watch(date, () => (open.value = firstToFill()), { flush: 'post' })

  async function scrollTo(id: SectionId) {
    await nextTick()
    document.getElementById(`sec-${id}`)?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' })
  }
  function nextOf(id: SectionId) {
    const i = SECTIONS.findIndex((s) => s.id === id)
    const order = [...SECTIONS.slice(i + 1), ...SECTIONS.slice(0, i)]
    return order.find((s) => !filled.value.has(s.id)) ?? null
  }
  function toggle(id: SectionId) {
    open.value = open.value === id ? null : id
    // Chiudendosi, la sezione aperta sopra fa salire quella toccata: la si riporta in vista.
    if (open.value) void scrollTo(id)
  }
  function show(id: SectionId) {
    if (active.value) open.value = id
    void scrollTo(id)
  }
  function advance(id: SectionId) {
    const next = nextOf(id)
    if (next) return show(next.id)
    open.value = null
    void scrollTo(id)
  }

  const steps: DaySteps = { active, open, toggle, nextOf, advance, show }
  provide(KEY, steps)
  return steps
}

/** Il check-in a passi della pagina del giorno, se la sezione è dentro di essa (altrimenti null). */
export const useDaySteps = () => inject(KEY, null)
