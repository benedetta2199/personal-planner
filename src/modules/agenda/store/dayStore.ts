import { defineStore } from 'pinia'
import { computed } from 'vue'
import { persistedState } from '@/core/utils/persisted'
import type { IsoDay } from '@/core/utils/dates'
import {
  blankEntry,
  compactEntry,
  defaultCategories,
  FALLBACK_EMOJI,
  findCategory,
  isEmptyEntry,
  normalizeCatalog,
  normalizeEntry,
  type Category,
  type CategoryCatalog,
  type CategorySection,
  type DayEntry,
} from '../domain/daylog'

export interface DayData {
  version: 1
  entries: Record<IsoDay, DayEntry>
  /** Categorie (nome + icona) di allenamento, brain, cura di sé e solidarietà. */
  categories: CategoryCatalog
}

/** Pagine complete (anche quelle del vecchio Diario, senza i campi del benessere) e catalogo delle categorie. */
export function normalizeDayData(raw: { entries?: unknown; categories?: unknown }): DayData {
  const entries: Record<IsoDay, DayEntry> = {}
  if (raw.entries && typeof raw.entries === 'object') {
    for (const [date, e] of Object.entries(raw.entries as Record<string, unknown>)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(date) && e && typeof e === 'object') entries[date] = normalizeEntry({ ...(e as object), date })
    }
  }
  return { version: 1, entries, categories: normalizeCatalog(raw.categories, Object.values(entries)) }
}

/**
 * Pagine del giorno dell'agenda: diario e parametri del benessere.
 * Stessa chiave (e stesso modulo sul foglio Google) del vecchio Diario: le pagine già scritte restano.
 */
export const useDayStore = defineStore('journal', () => {
  const { state, saveFailed } = persistedState<DayData>('gp.journal.v1', () => ({ version: 1, entries: {}, categories: defaultCategories() }), normalizeDayData)

  const entries = computed(() => Object.values(state.value.entries).sort((a, b) => b.date.localeCompare(a.date)))
  const get = (d: IsoDay): DayEntry | null => state.value.entries[d] ?? null
  const blank = blankEntry

  function save(e: DayEntry) {
    if (isEmptyEntry(e)) delete state.value.entries[e.date]
    else state.value.entries[e.date] = { ...compactEntry(e), updatedAt: new Date().toISOString() }
  }
  function remove(d: IsoDay) {
    delete state.value.entries[d]
  }

  const allTags = computed(() => [...new Set(entries.value.flatMap((e) => e.tags))].sort((a, b) => a.localeCompare(b, 'it')))

  // ---- Categorie ------------------------------------------------------------------
  const categories = (s: CategorySection): Category[] => state.value.categories[s]
  /** Icona di una categoria; per quelle eliminate o mai salvate, l'icona generica della sezione. */
  const categoryEmoji = (s: CategorySection, name: string) => findCategory(state.value.categories[s], name)?.emoji ?? FALLBACK_EMOJI[s]
  /** Aggiunge (se non c'è già) e restituisce il nome com'è scritto nel catalogo. */
  function addCategory(s: CategorySection, name: string, emoji: string): string {
    const n = name.trim().slice(0, 40)
    const found = findCategory(state.value.categories[s], n)
    if (found) return found.name
    state.value.categories[s].push({ name: n, emoji: emoji.trim() || FALLBACK_EMOJI[s] })
    return n
  }
  /** Toglie la categoria dalle proposte; le pagine passate che la usano restano com'erano. */
  function removeCategory(s: CategorySection, name: string) {
    state.value.categories[s] = state.value.categories[s].filter((c) => c !== findCategory(state.value.categories[s], name))
  }
  function setCategoryEmoji(s: CategorySection, name: string, emoji: string) {
    const c = findCategory(state.value.categories[s], name)
    if (c && emoji.trim()) c.emoji = emoji.trim()
  }

  return { state, saveFailed, entries, get, blank, save, remove, allTags, categories, categoryEmoji, addCategory, removeCategory, setCategoryEmoji }
})
