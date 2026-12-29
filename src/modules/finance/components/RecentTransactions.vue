<script setup lang="ts">
/**
 * Ultime transazioni (dalla più recente), con filtri come nella pagina Mese più il periodo.
 * Se ne mostrano N alla volta (30 di default, scelta ricordata): «Vedi altre» ne carica altre N.
 * Un click su una riga apre la voce in modifica.
 */
import { computed, ref, watch } from 'vue'
import UiIcon from '@/core/ui/UiIcon.vue'
import UiButton from '@/core/ui/UiButton.vue'
import UiSegmented from '@/core/ui/UiSegmented.vue'
import { formatDate, formatMoney, formatMonth, todayIso, formatInteger } from '@/core/utils/format'
import { readJson, writeJson } from '@/core/utils/storage'
import { activeFilterCount, defaultFilters, isSavebackOp, matchesFilters, resolvePeriod, toBase, type FinanceFilters, type Operation } from '../domain'
import { useFinanceStore } from '../store/financeStore'
import TxRow from './TxRow.vue'
import TxFilters from './TxFilters.vue'
import TxFilterButton from './TxFilterButton.vue'
import EntryDialog from './EntryDialog.vue'
import { prefillFrom, type EntryPrefill } from '../store/ledgerStore'
import InstrumentDialog from './InstrumentDialog.vue'

const store = useFinanceStore()
const dataset = computed(() => store.dataset)
const cur = computed(() => dataset.value.baseCurrency)
const today = todayIso()

// ---- Quante transazioni mostrare -------------------------------------------
const PAGE_KEY = 'gp.finance.recentTx.pageSize'
/** 0 = tutte. */
const PAGE_SIZES = [30, 50, 100, 200, 0] as const
const saved = readJson<number>(PAGE_KEY)
const pageSize = ref<number>(PAGE_SIZES.includes(saved as (typeof PAGE_SIZES)[number]) ? saved! : 30)
const limit = ref(pageSize.value)
watch(pageSize, (v) => {
  writeJson(PAGE_KEY, v)
  limit.value = v
})

// ---- Filtri ----------------------------------------------------------------
const kind = ref<'all' | 'expense' | 'income' | 'transfer'>('all')
const showFilters = ref(false)
const initialFilters = (): FinanceFilters => ({ ...defaultFilters(), period: 'all' })
const filters = ref<FinanceFilters>(initialFilters())
const filterCount = computed(() => activeFilterCount(filters.value) + (filters.value.period !== 'all' ? 1 : 0))
function resetFilters() {
  filters.value = initialFilters()
}
// Cambiando i filtri si riparte dalle prime N.
watch([filters, kind], () => (limit.value = pageSize.value), { deep: true })

const range = computed(() => resolvePeriod(filters.value, today))
/** Movimenti che rispettano i filtri, dal più recente (i movimenti del dataset sono in ordine crescente). */
const matching = computed(() => {
  const ops = dataset.value.operations
  const out: Operation[] = []
  for (let i = ops.length - 1; i >= 0; i--) {
    const o = ops[i]
    if ((kind.value === 'all' || o.kind === kind.value) && matchesFilters(o, filters.value, range.value)) out.push(o)
  }
  return out
})
const shown = computed(() => (pageSize.value ? matching.value.slice(0, limit.value) : matching.value))
const remaining = computed(() => matching.value.length - shown.value.length)
const nextBatch = computed(() => Math.min(pageSize.value, remaining.value))
function showMore() {
  limit.value += pageSize.value
}

const base = (op: Operation) => toBase(dataset.value, op.amount, op.currency) ?? 0
/** Effetto sui flussi: + entrate, − uscite, 0 trasferimenti e saveback (acquisto di quote neutro). */
const signed = (op: Operation) => (isSavebackOp(op) ? 0 : op.kind === 'income' ? base(op) : op.kind === 'expense' ? -base(op) : 0)
const netText = (v: number) => (v > 0 ? `+${formatMoney(v, cur.value)}` : v < 0 ? `−${formatMoney(-v, cur.value)}` : '')

/** Totali di tutti i movimenti filtrati (non solo quelli mostrati). */
const totals = computed(() => {
  let inc = 0
  let out = 0
  for (const o of matching.value) {
    if (isSavebackOp(o)) continue
    if (o.kind === 'income') inc += base(o)
    else if (o.kind === 'expense') out += base(o)
  }
  return { inc, out }
})

const groups = computed(() => {
  const map = new Map<string, Operation[]>()
  for (const op of shown.value) {
    const list = map.get(op.date) ?? []
    list.push(op)
    map.set(op.date, list)
  }
  return [...map.entries()].map(([date, ops]) => ({ date, ops, net: ops.reduce((s, o) => s + signed(o), 0) }))
})

const dayFmt = new Intl.DateTimeFormat('it-IT', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const dayFmtYear = new Intl.DateTimeFormat('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
function dayLabel(iso: string) {
  if (iso === today) return 'Oggi'
  const [y, m, d] = iso.split('-').map(Number)
  const fmt = iso.slice(0, 4) === today.slice(0, 4) ? dayFmt : dayFmtYear
  const s = fmt.format(new Date(Date.UTC(y, m - 1, d)))
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** Descrizione del periodo scelto (vuota se «tutto lo storico»). */
const periodLabel = computed(() => {
  const f = filters.value
  if (f.period === 'all') return ''
  if (f.period === 'year' && f.year) return `Anno ${f.year}`
  if (f.period === 'specificMonth' && f.year && f.month) return formatMonth(`${f.year}-${String(f.month).padStart(2, '0')}`, 'long')
  const { from, to } = range.value
  if (!from && !to) return ''
  return `${from ? formatDate(from) : 'inizio'} → ${to ? formatDate(to) : 'oggi'}`
})

// ---- Modifica voce ---------------------------------------------------------
const dialogOpen = ref(false)
const selected = ref<Operation | null>(null)
const prefill = ref<EntryPrefill | null>(null)
function openOp(op: Operation) {
  prefill.value = null
  selected.value = op
  dialogOpen.value = true
}
/** «Duplica» dal menu contestuale: nuova voce già compilata come quella. */
function duplicate(op: Operation) {
  selected.value = null
  prefill.value = prefillFrom(op)
  dialogOpen.value = true
}
const insOpen = ref(false)
const insCat = ref('')
const insSub = ref('')
function askInstrument(category: string, sub: string) {
  insCat.value = category
  insSub.value = sub
  insOpen.value = true
}
const toast = ref<string | null>(null)
let toastTimer: number | undefined
function onSaved(op: Operation | null) {
  toast.value = op ? 'Voce aggiunta' : 'Modifiche salvate'
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => (toast.value = null), 2500)
}
</script>

<template>
  <section class="panel rt" aria-labelledby="rt-title">
    <header class="panel__head">
      <h2 id="rt-title" class="panel__title"><span class="icon-chip"><UiIcon name="list" /></span>Transazioni</h2>
      <label class="rt__size">
        <span class="muted small">Mostra</span>
        <select v-model.number="pageSize" class="input" aria-label="Transazioni visibili alla volta">
          <option v-for="n in PAGE_SIZES" :key="n" :value="n">{{ n ? `${n} alla volta` : 'Tutte' }}</option>
        </select>
      </label>
    </header>

    <div class="rt__bar">
      <UiSegmented
        v-model="kind"
        label="Tipo di movimento"
        class="rt__kinds"
        :options="[
          { value: 'all', label: 'Tutti' },
          { value: 'expense', label: 'Uscite' },
          { value: 'income', label: 'Entrate' },
          { value: 'transfer', label: 'Trasferimenti' },
        ]"
      />
      <TxFilterButton v-model:open="showFilters" :count="filterCount" controls="rt-filters" />
    </div>

    <TxFilters
      id="rt-filters"
      v-model:open="showFilters"
      v-model:filters="filters"
      with-period
      :dataset="dataset"
      :shown="matching.length"
      :total="dataset.operations.length"
      :count="filterCount"
      @reset="resetFilters"
    />

    <p class="rt__summary small">
      <span v-if="periodLabel" class="rt__chip">{{ periodLabel }}</span>
      <span class="muted">{{ formatInteger(matching.length) }} {{ matching.length === 1 ? 'movimento' : 'movimenti' }}</span>
      <span v-if="totals.inc" class="num pos">+{{ formatMoney(totals.inc, cur) }}</span>
      <span v-if="totals.out" class="num neg">−{{ formatMoney(totals.out, cur) }}</span>
    </p>

    <div class="rt__list">
      <p v-if="!groups.length" class="muted small rt__empty">
        {{ filterCount || kind !== 'all' ? 'Nessun movimento corrisponde ai filtri.' : 'Nessun movimento registrato.' }}
      </p>
      <section v-for="g in groups" :key="g.date" class="rt__day">
        <header class="rt__dayhead">
          <span>{{ dayLabel(g.date) }}</span>
          <span class="num" :class="g.net > 0 ? 'pos' : 'neg'">{{ netText(g.net) }}</span>
        </header>
        <ul>
          <li v-for="op in g.ops" :key="op.id"><TxRow :op="op" @open="openOp" @duplicate="duplicate" /></li>
        </ul>
      </section>
    </div>

    <footer v-if="matching.length" class="rt__foot">
      <span class="muted small">Mostrate {{ formatInteger(shown.length) }} di {{ formatInteger(matching.length) }}</span>
      <UiButton v-if="remaining > 0" size="sm" icon="chevron" @click="showMore">
        Vedi altre {{ formatInteger(nextBatch) }}
      </UiButton>
    </footer>

    <EntryDialog :open="dialogOpen" :operation="selected" :default-date="today" :prefill="prefill" @close="dialogOpen = false" @saved="onSaved" @needs-instrument="askInstrument" />
    <InstrumentDialog :open="insOpen" :category="insCat" :subcategory="insSub" @close="insOpen = false" />
    <div v-if="toast" class="rt__toast" role="status">{{ toast }}</div>
  </section>
</template>

<style scoped>
.rt { display: flex; flex-direction: column; gap: 14px; }
.rt > .panel__head { margin-bottom: 0; }
.rt__size { display: inline-flex; align-items: center; gap: 8px; }
.rt__size .input { width: auto; padding-top: 6px; padding-bottom: 6px; }
.rt__bar { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
.rt__summary { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; }
.rt__summary .num { font-weight: 600; }
.rt__chip { padding: 2px 10px; border-radius: 999px; background: var(--brand-soft); color: var(--on-brand); font-weight: 500; }
.rt__list { display: flex; flex-direction: column; gap: 14px; max-height: 640px; overflow-y: auto; padding-right: 4px; }
.rt__empty { padding: 28px 0; text-align: center; }
.rt__day ul { list-style: none; margin: 0; padding: 0; }
.rt__dayhead {
  display: flex; justify-content: space-between; align-items: center; gap: 8px;
  font-size: 0.8rem; color: var(--text-muted); padding: 0 6px 6px; border-bottom: 1px solid var(--border); margin-bottom: 4px;
}
.rt__foot { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; padding-top: 4px; border-top: 1px solid var(--border); }
.rt__toast {
  position: fixed; left: 50%; bottom: 28px; transform: translateX(-50%); z-index: 60;
  background: var(--ink); color: var(--brand); padding: 10px 20px; border-radius: 999px; font-weight: 500; box-shadow: var(--shadow-pop);
}
@media (max-width: 640px) {
  .rt__kinds { flex: 1; display: flex; }
  .rt__kinds :deep(.seg__opt) { flex: 1; padding: 6px 8px; }
  .rt__toast { bottom: calc(150px + env(safe-area-inset-bottom)); }
}
</style>
