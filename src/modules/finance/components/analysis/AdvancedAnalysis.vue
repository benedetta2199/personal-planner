<script setup lang="ts">
/**
 * «Analisi avanzata portafoglio»: confronto con il mercato, scenari economici e
 * correlazione tra i titoli, raccolti in un'unica sezione chiusa di default.
 * Da chiusa mostra i tre numeri chiave; da aperta ha una scheda per analisi e il
 * selettore Semplice / Dettagliata (le informazioni avanzate si vedono a richiesta).
 */
import { computed, ref, watch } from 'vue'
import UiIcon from '@/core/ui/UiIcon.vue'
import UiSegmented from '@/core/ui/UiSegmented.vue'
import type { IconName } from '@/core/ui/icons'
import { readJson, writeJson } from '@/core/utils/storage'
import { numberFormat, todayIso } from '@/core/utils/format'
import { BENCHMARKS, compareWithBenchmark, computeCorrelationMatrix, simulateScenarios, type AssetClass, type BenchmarkHolding, type PositionGroup, type QuoteSeries } from '../../domain'
import BenchmarkPanel from './BenchmarkPanel.vue'
import ScenarioPanel, { type ScenarioItem } from './ScenarioPanel.vue'
import CorrelationPanel, { type CorrelationItem } from './CorrelationPanel.vue'

const props = defineProps<{
  holdings: BenchmarkHolding[]
  excluded: string[]
  coverage: number
  groups: PositionGroup[]
  currentValue: number
  currency: string
  quote: QuoteSeries | null
  quoteError: string | null
  loading: boolean
  scenarioItems: ScenarioItem[]
  correlationItems: CorrelationItem[]
}>()
const benchmark = defineModel<string>('benchmark', { required: true })
const emit = defineEmits<{ setClass: [key: string, assetClass: AssetClass | null] }>()

// ---- Stato ricordato in questo browser ---------------------------------------------
type Tab = 'market' | 'scenarios' | 'correlation'
type Mode = 'simple' | 'detailed'
const KEY = 'gp.finance.advanced.v1'
const saved = readJson<{ open?: boolean; tab?: Tab; mode?: Mode }>(KEY) ?? {}
const open = ref(saved.open ?? false)
const tab = ref<Tab>(saved.tab && ['market', 'scenarios', 'correlation'].includes(saved.tab) ? saved.tab : 'market')
const mode = ref<Mode>(saved.mode === 'detailed' ? 'detailed' : 'simple')
watch([open, tab, mode], () => writeJson(KEY, { open: open.value, tab: tab.value, mode: mode.value }))

const TABS: { value: Tab; label: string; short: string; icon: IconName }[] = [
  { value: 'market', label: 'Rispetto al mercato', short: 'Mercato', icon: 'trend' },
  { value: 'scenarios', label: 'Scenari economici', short: 'Scenari', icon: 'sliders' },
  { value: 'correlation', label: 'Correlazione', short: 'Correlazione', icon: 'grid' },
]
const MODES: { value: Mode; label: string }[] = [
  { value: 'simple', label: 'Semplice' },
  { value: 'detailed', label: 'Dettagliata' },
]

function openAt(t: Tab) {
  tab.value = t
  open.value = true
}

// ---- Riepilogo da sezione chiusa (ultimo anno, impostazioni predefinite) ---------------
const ptFmt = numberFormat({ minimumFractionDigits: 1, maximumFractionDigits: 1 })
const pctFmt = numberFormat({ style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 })
const rFmt = numberFormat({ minimumFractionDigits: 2, maximumFractionDigits: 2 })
const lastYear = () => {
  const to = todayIso()
  const d = new Date(`${to}T00:00:00Z`)
  d.setUTCFullYear(d.getUTCFullYear() - 1)
  return { from: d.toISOString().slice(0, 10), to }
}
const marketName = computed(() => BENCHMARKS.find((b) => b.symbol === benchmark.value)?.label ?? benchmark.value)

const teaser = computed(() => {
  const chips: { tab: Tab; label: string; value: string; tone: '' | 'pos' | 'neg' }[] = []
  // Mercato: differenza di rendimento nell'ultimo anno.
  const c = props.quote ? compareWithBenchmark(props.holdings, props.quote.history, lastYear()) : null
  if (c) {
    const e = c.portfolio.totalReturn - c.market.totalReturn
    chips.push({ tab: 'market', label: `vs ${marketName.value} (1 anno)`, value: `${e > 0 ? '+' : e < 0 ? '−' : ''}${ptFmt.format(Math.abs(e * 100))} pt`, tone: Math.abs(e) < 0.0005 ? '' : e > 0 ? 'pos' : 'neg' })
  } else chips.push({ tab: 'market', label: 'Rispetto al mercato', value: '—', tone: '' })
  // Scenari: lo scenario peggiore.
  const sim = simulateScenarios(props.scenarioItems.map((i) => ({ key: i.key, label: i.label, assetClass: i.assetClass, value: i.value })))
  if (sim.worst) {
    const r = sim.worst.ret
    chips.push({ tab: 'scenarios', label: `Scenario peggiore: ${sim.worst.scenario.label.toLowerCase()}`, value: `${r > 0 ? '+' : r < 0 ? '−' : ''}${pctFmt.format(Math.abs(r))}`, tone: r < 0 ? 'neg' : 'pos' })
  } else chips.push({ tab: 'scenarios', label: 'Scenari economici', value: '—', tone: '' })
  // Correlazione: livello di diversificazione.
  const corr = props.correlationItems.length >= 2
    ? computeCorrelationMatrix(props.correlationItems.map((i) => ({ key: i.key, history: i.history, weight: i.weight })), { ...lastYear(), frequency: 'weekly' }).weightedAverage
    : null
  if (corr !== null) {
    const label = corr >= 0.7 ? 'limitata' : corr >= 0.4 ? 'parziale' : 'buona'
    chips.push({ tab: 'correlation', label: `Diversificazione ${label}`, value: `${corr > 0 ? '+' : corr < 0 ? '−' : ''}${rFmt.format(Math.abs(corr))}`, tone: corr >= 0.7 ? 'neg' : corr < 0.4 ? 'pos' : '' })
  } else chips.push({ tab: 'correlation', label: 'Correlazione', value: '—', tone: '' })
  return chips
})
const detailed = computed(() => mode.value === 'detailed')
</script>

<template>
  <section class="panel ia" :class="{ 'ia--open': open }" aria-labelledby="ia-title">
    <header class="ia__head">
      <button type="button" class="ia__toggle" :aria-expanded="open" aria-controls="ia-body" @click="open = !open">
        <span class="ia__badge" aria-hidden="true"><UiIcon name="pie" :size="18" /></span>
        <span class="ia__heading">
          <h2 id="ia-title" class="ia__title">Analisi avanzata portafoglio</h2>
          <span class="ia__sub">Confronto con il mercato, scenari economici e correlazione tra i titoli</span>
        </span>
        <UiIcon name="chevron" :size="18" class="ia__chev" />
      </button>

      <!-- Da chiusa: i tre numeri chiave, cliccabili per aprire la scheda corrispondente -->
      <ul v-if="!open" class="ia__chips">
        <li v-for="c in teaser" :key="c.tab">
          <button type="button" class="ia__chip" @click="openAt(c.tab)">
            <span class="ia__chiplabel">{{ c.label }}</span>
            <strong class="num" :class="c.tone">{{ c.value }}</strong>
          </button>
        </li>
      </ul>
    </header>

    <div v-if="open" id="ia-body" class="ia__body">
      <div class="ia__bar">
        <div class="ia__tabs" role="tablist" aria-label="Analisi">
          <button
            v-for="t in TABS"
            :id="`ia-tab-${t.value}`"
            :key="t.value"
            type="button"
            role="tab"
            class="ia__tab"
            :class="{ 'ia__tab--on': tab === t.value }"
            :aria-selected="tab === t.value"
            :aria-controls="`ia-panel-${t.value}`"
            @click="tab = t.value"
          >
            <UiIcon :name="t.icon" :size="15" />
            <span class="ia__tablong">{{ t.label }}</span>
            <span class="ia__tabshort" aria-hidden="true">{{ t.short }}</span>
          </button>
        </div>
        <UiSegmented v-model="mode" label="Livello di dettaglio" :options="MODES" />
      </div>

      <div :id="`ia-panel-${tab}`" role="tabpanel" :aria-labelledby="`ia-tab-${tab}`" class="ia__panel">
        <BenchmarkPanel
          v-if="tab === 'market'"
          v-model:benchmark="benchmark"
          :holdings="holdings"
          :excluded="excluded"
          :coverage="coverage"
          :groups="groups"
          :current-value="currentValue"
          :currency="currency"
          :quote="quote"
          :quote-error="quoteError"
          :loading="loading"
          :detailed="detailed"
        />
        <ScenarioPanel v-else-if="tab === 'scenarios'" :items="scenarioItems" :currency="currency" :detailed="detailed" @set-class="(k, c) => emit('setClass', k, c)" />
        <CorrelationPanel v-else :items="correlationItems" :detailed="detailed" />
      </div>
      <p v-if="!detailed" class="ia__more">
        <button type="button" class="ia__link" @click="mode = 'detailed'">Mostra i dettagli</button>
        {{ tab === 'market' ? '(volatilità, ribasso massimo, beta)' : tab === 'scenarios' ? '(cosa pesa e cosa protegge, ipotesi, classi dei titoli)' : '(tutte le coppie di titoli)' }}
      </p>
    </div>
  </section>
</template>

<style scoped>
.ia { padding: 0; overflow: hidden; }
.ia__head { padding: 18px 24px; }
.ia--open .ia__head { padding-bottom: 6px; }
.ia__toggle { display: flex; align-items: center; gap: 14px; width: 100%; padding: 0; border: 0; background: none; font: inherit; color: inherit; text-align: left; cursor: pointer; }
.ia__toggle:focus-visible { outline: 2px solid var(--accent); outline-offset: 4px; border-radius: 12px; }
.ia__badge { display: grid; place-items: center; width: 40px; height: 40px; border-radius: 12px; background: var(--brand-soft); color: var(--ink); flex-shrink: 0; }
.ia__heading { display: flex; flex-direction: column; min-width: 0; flex: 1; }
.ia__title { font-size: 1.1rem; font-weight: 500; }
.ia__sub { font-size: 0.84rem; color: var(--text-muted); }
.ia__chev { color: var(--text-muted); transition: transform 0.2s ease; transform: rotate(-90deg); flex-shrink: 0; }
.ia--open .ia__chev { transform: rotate(0deg); }
.ia__chips { list-style: none; margin: 14px 0 0; padding: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.ia__chip {
  display: flex; align-items: center; justify-content: space-between; gap: 10px; width: 100%; padding: 10px 14px;
  border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface); font: inherit; color: inherit; text-align: left; cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
}
.ia__chip:hover { background: var(--surface-2); border-color: var(--border-strong); }
.ia__chip:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.ia__chiplabel { font-size: 0.84rem; color: var(--text-secondary); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ia__chip strong { font-size: 1rem; white-space: nowrap; }
.ia__body { padding: 8px 24px 22px; }
.ia__bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding: 10px 0 14px; border-bottom: 1px solid var(--border); }
.ia__tabs { display: flex; gap: 4px; padding: 4px; border-radius: 999px; background: var(--surface-2); overflow-x: auto; scrollbar-width: none; max-width: 100%; }
.ia__tab {
  display: inline-flex; align-items: center; gap: 6px; padding: 7px 14px; border: 0; border-radius: 999px; background: transparent;
  color: var(--text-secondary); font: inherit; font-size: 0.86rem; font-weight: 500; white-space: nowrap; cursor: pointer;
}
.ia__tab:hover { color: var(--text-primary); background: var(--surface); }
.ia__tab--on, .ia__tab--on:hover { background: var(--ink); color: var(--brand); font-weight: 600; }
.ia__tab:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.ia__panel { padding-top: 16px; }
.ia__more { margin-top: 16px; font-size: 0.84rem; color: var(--text-muted); }
.ia__link { padding: 0; border: 0; background: none; color: var(--accent); font: inherit; font-weight: 600; cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
@media (max-width: 860px) { .ia__chips { grid-template-columns: minmax(0, 1fr); } }
.ia__tabshort { display: none; }
@media (max-width: 560px) {
  .ia__tablong { display: none; }
  .ia__tabshort { display: inline; }
  .ia__tab { padding: 7px 11px; }
  .ia__head { padding: 16px; }
  .ia__body { padding: 6px 16px 18px; }
  .ia__sub { display: none; }
}
@media (prefers-reduced-motion: reduce) { .ia__chev { transition: none; } }
</style>

<!-- Stili condivisi dalle tre analisi (classi «an-…»), validi solo dentro la sezione. -->
<style>
.ia .pos { color: var(--positive); }
.ia .neg { color: var(--negative); }
.ia .an-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 14px; }
.ia .an-toolbar__end { display: flex; gap: 8px; flex-wrap: wrap; }
.ia .an-empty { padding: 28px 0; text-align: center; color: var(--text-muted); font-size: 0.9rem; }
.ia .an-lead { color: var(--text-secondary); font-size: 0.9rem; }
.ia .an-subtitle { font-size: 0.82rem; font-weight: 600; color: var(--text-secondary); text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 8px; }
.ia .an-scroll { overflow-x: auto; }
.ia .an-table { width: 100%; }
.ia .an-table th, .ia .an-table td { padding: 8px 6px; border-bottom: 1px solid var(--border); white-space: nowrap; font-size: 0.86rem; }
.ia .an-table thead th { font-size: 0.76rem; font-weight: 500; color: var(--text-muted); }
.ia .an-table tbody th { text-align: left; font-weight: 500; white-space: normal; }
.ia .an-table tbody tr:last-child > * { border-bottom: 0; }
.ia .an-hint { display: block; font-size: 0.74rem; font-weight: 400; color: var(--text-muted); }
.ia .an-facts { display: grid; gap: 14px; margin: 0; }
.ia .an-facts div { padding: 12px 14px; border-radius: var(--radius-sm); background: var(--surface-2); }
.ia .an-facts dt { font-size: 0.76rem; color: var(--text-muted); }
.ia .an-facts dd { margin: 2px 0 0; }
.ia .an-fact { font-size: 1.3rem; font-weight: 600; }
.ia .an-note { margin-top: 16px; font-size: 0.8rem; color: var(--text-muted); line-height: 1.5; }
.ia .an-avatar {
  display: inline-grid; place-items: center; width: 30px; height: 30px; border-radius: 50%; flex-shrink: 0;
  background: color-mix(in srgb, var(--c) 16%, var(--surface)); color: color-mix(in srgb, var(--c) 75%, #000);
  font-size: 0.72rem; font-weight: 700; letter-spacing: 0.02em;
}
@media (max-width: 480px) { .ia .an-hint { display: none; } }
</style>
