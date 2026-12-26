import { defineStore } from 'pinia'
import { computed } from 'vue'
import { syncedState } from '@/core/db/tableSync'
import { daySync } from './daySync'
export type { DayData } from './daySync'
import type { IsoDay } from '@/core/utils/dates'
import { blankEntry, compactEntry, FALLBACK_EMOJI, findCategory, isEmptyEntry, type Category, type CategorySection, type DayEntry } from '../domain/daylog'

/**
 * Pagine del giorno dell'agenda: diario e parametri del benessere.
 * Salvate nel database; al primo avvio si importano le pagine scritte con le versioni precedenti.
 */
export const useDayStore = defineStore('journal', () => {
  /** Salvate nel database (tabella day_entries, categorie e preferiti in user_settings), con una copia compressa nel browser. */
  const { state, saveFailed } = syncedState(daySync)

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

  // ---- Gratitudine: motivi preferiti (stellina nel diario) -----------------------------
  const gratitudeFavorites = computed(() => state.value.gratitudeFavorites ?? [])
  const favKey = (text: string) => text.trim().toLowerCase()
  const isFavorite = (text: string) => !!favKey(text) && gratitudeFavorites.value.some((f) => favKey(f) === favKey(text))
  /** Mette o toglie un motivo di gratitudine dai preferiti (maiuscole/minuscole ignorate). */
  function toggleFavorite(text: string) {
    const t = text.trim().slice(0, 200)
    if (!t) return
    const list = gratitudeFavorites.value
    state.value.gratitudeFavorites = isFavorite(t) ? list.filter((f) => favKey(f) !== favKey(t)) : [...list, t]
  }

  return { state, saveFailed, entries, get, blank, save, remove, allTags, categories, categoryEmoji, addCategory, removeCategory, setCategoryEmoji, gratitudeFavorites, isFavorite, toggleFavorite }
})
