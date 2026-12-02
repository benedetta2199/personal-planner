<script setup lang="ts">
/**
 * Pannello filtri delle transazioni (ricerca, conto, tipologia, categoria, sotto-categoria, valuta
 * e, se richiesto, periodo). In linea su desktop, in una finestra su mobile.
 * I filtri sono locali a chi lo usa: non toccano i filtri globali delle altre pagine.
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import UiDialog from '@/core/ui/UiDialog.vue'
import UiIcon from '@/core/ui/UiIcon.vue'
import UiButton from '@/core/ui/UiButton.vue'
import UiMultiSelect, { type SelectOption } from '@/core/ui/UiMultiSelect.vue'
import { todayIso, formatInteger } from '@/core/utils/format'
import { FLOW_TYPES, splitSubKey, subKey, type FinanceDataset, type FinanceFilters, type FlowType, type PeriodPreset } from '../domain'
import { CARD_THEME_META, FLOW_META } from '../presentation'
import { useLedgerStore } from '../store/ledgerStore'
import { categoryIcon } from '../categoryIcons'

const props = withDefaults(
  defineProps<{
    dataset: FinanceDataset
    /** Id del pannello (per `aria-controls` del pulsante che lo apre). */
    id: string
    shown: number
    total: number
    /** Numero di filtri attivi: abilita «Reimposta». */
    count: number
    withPeriod?: boolean
  }>(),
  { withPeriod: false },
)
const open = defineModel<boolean>('open', { required: true })
const filters = defineModel<FinanceFilters>('filters', { required: true })
const emit = defineEmits<{ reset: [] }>()

/** Su mobile i filtri si aprono in una finestra invece che in linea. */
const mobileMedia = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(max-width: 640px)') : null
const isMobile = ref(mobileMedia?.matches ?? false)
const onMobileChange = (e: MediaQueryListEvent) => (isMobile.value = e.matches)
mobileMedia?.addEventListener('change', onMobileChange)
onBeforeUnmount(() => mobileMedia?.removeEventListener('change', onMobileChange))

const ledger = useLedgerStore()
const allOps = computed(() => props.dataset.operations)
/** Colore del pallino: quello della carta del conto (come nel modulo di inserimento). */
function accountCardBg(name: string) {
  const cfg = ledger.state.config.accounts.find((a) => a.name === name)
  return cfg ? CARD_THEME_META[cfg.cardTheme].bg : 'var(--surface-2)'
}
const accountOptions = computed<SelectOption[]>(() =>
  props.dataset.accounts.map((a) => ({
    value: a.name,
    label: a.name,
    group: a.type === 'investment' ? 'Investimenti' : 'Liquidità',
    swatch: accountCardBg(a.name),
  })),
)
const flowOptions: SelectOption[] = FLOW_TYPES.map((t) => ({ value: t, label: FLOW_META[t].label, swatch: FLOW_META[t].swatch }))
const categoryOptions = computed<SelectOption[]>(() => {
  /** Tipo della categoria (entrata/uscita) dedotto dai movimenti, per scegliere l'icona giusta. */
  const kinds = new Map<string, 'income' | 'expense'>()
  for (const o of allOps.value) if (o.category && !kinds.has(o.category) && o.kind !== 'transfer') kinds.set(o.category, o.kind)
  return [...new Set(allOps.value.map((o) => o.category).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'it'))
    .map((c) => ({ value: c, label: c, emoji: categoryIcon(ledger.state.config, c, kinds.get(c)) }))
})
const subcategoryOptions = computed<SelectOption[]>(() => {
  const keys = new Set<string>()
  for (const o of allOps.value) if (o.subcategory) keys.add(subKey(o.category, o.subcategory))
  return [...keys]
    .map((k) => ({ key: k, ...splitSubKey(k) }))
    .filter((s) => !filters.value.categories.length || filters.value.categories.includes(s.category))
    .sort((a, b) => a.category.localeCompare(b.category, 'it') || a.subcategory.localeCompare(b.subcategory, 'it'))
    .map((s) => ({ value: s.key, label: s.subcategory, group: s.category }))
})
const currencyOptions = computed<SelectOption[]>(() => {
  const set = new Set<string>()
  for (const o of allOps.value) {
    set.add(o.currency)
    if (o.kind === 'transfer') set.add(o.toCurrency)
  }
  return [...set].sort().map((c) => ({ value: c, label: c }))
})
const flowTypes = computed({
  get: () => filters.value.flowTypes as string[],
  set: (v: string[]) => (filters.value.flowTypes = v as FlowType[]),
})
// Se cambiano le categorie scelte, scarta le sotto-categorie non più compatibili.
watch(
  () => filters.value.categories,
  (cats) => {
    if (cats.length) filters.value.subcategories = filters.value.subcategories.filter((k) => cats.includes(splitSubKey(k).category))
  },
)

// ---- Periodo ---------------------------------------------------------------
const today = todayIso()
const periods: { value: PeriodPreset; label: string }[] = [
  { value: 'all', label: 'Tutto lo storico' },
  { value: 'month', label: 'Mese corrente' },
  { value: '3m', label: 'Ultimi 3 mesi' },
  { value: '6m', label: 'Ultimi 6 mesi' },
  { value: '12m', label: 'Ultimi 12 mesi' },
  { value: 'ytd', label: 'Da inizio anno' },
  { value: 'lastYear', label: 'Anno scorso' },
  { value: 'year', label: 'Anno specifico' },
  { value: 'specificMonth', label: 'Mese specifico' },
  { value: 'custom', label: 'Intervallo di date…' },
]
const yearOptions = computed(() => {
  const years = new Set(allOps.value.map((o) => Number(o.date.slice(0, 4))))
  years.add(Number(today.slice(0, 4)))
  if (filters.value.year) years.add(filters.value.year)
  return [...years].sort((a, b) => b - a)
})
const monthOptions = Array.from({ length: 12 }, (_, i) => ({
  value: i + 1,
  label: new Intl.DateTimeFormat('it-IT', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, i, 1))),
}))
const period = computed({
  get: () => filters.value.period,
  set: (p: PeriodPreset) => {
    const f = filters.value
    f.period = p
    if ((p === 'year' || p === 'specificMonth') && !f.year) f.year = Number(today.slice(0, 4))
    if (p === 'specificMonth' && !f.month) f.month = Number(today.slice(5, 7))
  },
})
</script>

<template>
  <component
    :is="isMobile ? UiDialog : 'div'"
    v-if="open || isMobile"
    v-bind="isMobile ? { open, title: 'Filtra transazioni', width: 480 } : {}"
    @close="open = false"
  >
    <div :id="id" class="txf" :class="{ 'txf--sheet': isMobile }" role="search" aria-label="Filtra transazioni">
      <div v-if="withPeriod" class="txf__period">
        <label class="txf__field">
          <span class="txf__label">Periodo</span>
          <select v-model="period" class="input">
            <option v-for="p in periods" :key="p.value" :value="p.value">{{ p.label }}</option>
          </select>
        </label>
        <label v-if="filters.period === 'year' || filters.period === 'specificMonth'" class="txf__field">
          <span class="txf__label">Anno</span>
          <select v-model.number="filters.year" class="input">
            <option v-for="y in yearOptions" :key="y" :value="y">{{ y }}</option>
          </select>
        </label>
        <label v-if="filters.period === 'specificMonth'" class="txf__field">
          <span class="txf__label">Mese</span>
          <select v-model.number="filters.month" class="input">
            <option v-for="mo in monthOptions" :key="mo.value" :value="mo.value">{{ mo.label }}</option>
          </select>
        </label>
        <template v-if="filters.period === 'custom'">
          <label class="txf__field">
            <span class="txf__label">Dal</span>
            <input v-model="filters.from" class="input" type="date" :max="filters.to || undefined" />
          </label>
          <label class="txf__field">
            <span class="txf__label">Al</span>
            <input v-model="filters.to" class="input" type="date" :min="filters.from || undefined" />
          </label>
        </template>
      </div>
      <label class="txf__field">
        <span class="txf__label">Cerca</span>
        <span class="txf__search-wrap">
          <UiIcon name="search" :size="15" class="txf__search-icon" />
          <input v-model.trim="filters.search" class="input" type="search" placeholder="Descrizione, categoria, conto…" />
        </span>
      </label>
      <div class="txf__grid">
        <UiMultiSelect v-model="filters.accounts" label="Conto" :options="accountOptions" placeholder="Tutti i conti" />
        <UiMultiSelect v-model="flowTypes" label="Tipologia" :options="flowOptions" placeholder="Tutte" />
        <UiMultiSelect v-model="filters.categories" label="Categoria" :options="categoryOptions" placeholder="Tutte" />
        <UiMultiSelect v-model="filters.subcategories" label="Sotto-categoria" :options="subcategoryOptions" placeholder="Tutte" />
        <UiMultiSelect v-model="filters.currencies" label="Valuta" :options="currencyOptions" placeholder="Tutte" />
      </div>
      <div class="txf__actions">
        <span class="muted small">{{ formatInteger(shown) }} di {{ formatInteger(total) }} movimenti</span>
        <UiButton variant="ghost" size="sm" icon="close" :disabled="!count" @click="emit('reset')">Reimposta</UiButton>
      </div>
      <UiButton v-if="isMobile" class="txf__apply" @click="open = false">Mostra {{ formatInteger(shown) }} movimenti</UiButton>
    </div>
  </component>
</template>

<style scoped>
.txf { display: flex; flex-direction: column; gap: 12px; padding: 14px; border-radius: 18px; background: var(--surface-2); }
.txf__field { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.txf__label { font-size: 0.75rem; color: var(--text-muted); font-weight: 500; }
.txf__period { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 10px; }
.txf__search-wrap { position: relative; display: flex; }
.txf__search-wrap .input { width: 100%; padding-left: 30px; }
.txf__search-icon { position: absolute; left: 9px; top: 50%; transform: translateY(-50%); color: var(--text-muted); }
.txf__grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 10px; }
.txf__actions { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
/* Nella finestra mobile: niente riquadro, controlli in colonna. */
.txf--sheet { padding: 0; background: none; border-radius: 0; }
.txf--sheet .txf__grid, .txf--sheet .txf__period { grid-template-columns: minmax(0, 1fr); }
.txf__apply { width: 100%; justify-content: center; }
</style>
