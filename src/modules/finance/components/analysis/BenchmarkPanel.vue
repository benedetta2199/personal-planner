<script setup lang="ts">
/**
 * Portafoglio a confronto con il mercato.
 * Vista semplice: i due rendimenti, il verdetto, il grafico e gli stessi versamenti nell'indice.
 * Vista dettagliata: anche indicatori di rischio (volatilità, ribasso, beta, correlazione) e note.
 */
import { computed, ref } from 'vue'
import { Line } from 'vue-chartjs'
import UiSegmented from '@/core/ui/UiSegmented.vue'
import UiButton from '@/core/ui/UiButton.vue'
import { baseOptions, useChartTheme } from '@/core/charts/useChartTheme'
import { formatDate, formatMoney, numberFormat, todayIso } from '@/core/utils/format'
import { BENCHMARKS, compareWithBenchmark, replayInBenchmark, type BenchmarkHolding, type PerformanceStats, type PositionGroup, type QuoteSeries } from '../../domain'

const props = defineProps<{
  holdings: BenchmarkHolding[]
  /** Posizioni aperte escluse dal confronto (senza quotazione). */
  excluded: string[]
  /** Quota del valore del portafoglio coperta da `holdings` (0–1). */
  coverage: number
  groups: PositionGroup[]
  /** Valore attuale del portafoglio (centesimi). */
  currentValue: number
  currency: string
  quote: QuoteSeries | null
  quoteError: string | null
  loading: boolean
  detailed: boolean
}>()
const benchmark = defineModel<string>('benchmark', { required: true })

// ---- Scelta dell'indice ------------------------------------------------------------
const CUSTOM = '__custom'
const known = computed(() => BENCHMARKS.find((b) => b.symbol === benchmark.value) ?? null)
const marketName = computed(() => known.value?.label ?? props.quote?.name ?? benchmark.value)
const selectValue = computed(() => (known.value ? benchmark.value : CUSTOM))
const customOpen = ref(false)
const customTicker = ref('')
const TICKER_RE = /^[A-Za-z0-9.^=-]{1,24}$/
function onSelect(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  if (value === CUSTOM) {
    customTicker.value = known.value ? '' : benchmark.value
    customOpen.value = true
    return
  }
  customOpen.value = false
  benchmark.value = value
}
function applyCustom() {
  const ticker = customTicker.value.trim().toUpperCase()
  if (!TICKER_RE.test(ticker)) return
  benchmark.value = ticker
  customOpen.value = false
}

// ---- Periodo ------------------------------------------------------------------------
type Period = '3M' | '6M' | 'YTD' | '1Y' | '3Y'
const PERIODS: { value: Period; label: string; months?: number; caption: string }[] = [
  { value: '3M', label: '3M', months: 3, caption: 'negli ultimi 3 mesi' },
  { value: '6M', label: '6M', months: 6, caption: 'negli ultimi 6 mesi' },
  { value: 'YTD', label: 'YTD', caption: 'da inizio anno' },
  { value: '1Y', label: '1A', months: 12, caption: 'nell’ultimo anno' },
  { value: '3Y', label: '3A', months: 36, caption: 'negli ultimi 3 anni' },
]
const period = ref<Period>('1Y')
const periodMeta = computed(() => PERIODS.find((p) => p.value === period.value)!)
const range = computed(() => {
  const to = todayIso()
  if (period.value === 'YTD') return { from: `${to.slice(0, 4)}-01-01`, to }
  const d = new Date(`${to}T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() - periodMeta.value.months!)
  return { from: d.toISOString().slice(0, 10), to }
})

// ---- Calcoli --------------------------------------------------------------------------
const comparison = computed(() => (props.quote ? compareWithBenchmark(props.holdings, props.quote.history, range.value) : null))
const replay = computed(() => (props.quote ? replayInBenchmark(props.groups, props.quote.history, props.currentValue, todayIso()) : null))

const pctFmt = numberFormat({ style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2 })
const pct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : Math.abs(v) < 0.00005 ? pctFmt.format(0) : `${v > 0 ? '+' : '−'}${pctFmt.format(Math.abs(v))}`)
const ptFmt = numberFormat({ minimumFractionDigits: 1, maximumFractionDigits: 1 })
const pts = (v: number | null) => (v === null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${ptFmt.format(Math.abs(v * 100))} pt`)
const dec = numberFormat({ minimumFractionDigits: 2, maximumFractionDigits: 2 })
const money = (v: number) => formatMoney(v, props.currency)
const signedMoney = (v: number) => (v > 0 ? `+${money(v)}` : v < 0 ? `−${money(-v)}` : money(0))
const tone = (v: number | null) => (v === null || Math.abs(v) < 0.00005 ? '' : v > 0 ? 'pos' : 'neg')
const arrow = (v: number | null) => (v === null || Math.abs(v) < 0.00005 ? '' : v > 0 ? '▲' : '▼')

const excess = computed(() => (comparison.value ? comparison.value.portfolio.totalReturn - comparison.value.market.totalReturn : null))
const verdict = computed(() => {
  const e = excess.value
  if (e === null) return ''
  if (Math.abs(e) < 0.0005) return 'In linea con il mercato'
  return `${ptFmt.format(Math.abs(e * 100))} punti ${e > 0 ? 'meglio' : 'peggio'} del mercato`
})

type Row = { label: string; hint: string; get: (s: PerformanceStats) => number | null; better: 'higher' | 'lower'; unsigned?: boolean }
const ROWS: Row[] = [
  { label: 'Rendimento nel periodo', hint: '', get: (s) => s.totalReturn, better: 'higher' },
  { label: 'Rendimento annuo', hint: 'Composto; solo per periodi di almeno un anno.', get: (s) => s.annualized, better: 'higher' },
  { label: 'Volatilità annua', hint: 'Quanto oscilla il valore: più è alta, più è rischioso.', get: (s) => s.volatility, better: 'lower', unsigned: true },
  { label: 'Massimo ribasso', hint: 'La perdita peggiore da un massimo nel periodo.', get: (s) => s.maxDrawdown, better: 'higher' },
]
const cellValue = (row: Row, s: PerformanceStats) => {
  const v = row.get(s)
  return row.unsigned && v !== null ? pctFmt.format(v) : pct(v)
}
const diff = (row: Row) => {
  const c = comparison.value
  if (!c) return null
  const a = row.get(c.portfolio)
  const b = row.get(c.market)
  return a === null || b === null ? null : a - b
}
/** Verde se la differenza è a favore del portafoglio (più rendimento, meno volatilità). */
const diffTone = (row: Row) => {
  const d = diff(row)
  if (d === null || Math.abs(d) < 0.0005) return ''
  return (row.better === 'higher' ? d > 0 : d < 0) ? 'pos' : 'neg'
}
const betaText = computed(() => {
  const b = comparison.value?.beta
  if (b === null || b === undefined) return ''
  if (b > 1.1) return 'Amplifica i movimenti del mercato.'
  if (b < 0.9) return 'Oscilla meno del mercato.'
  return 'Si muove come il mercato.'
})

// ---- Grafico ---------------------------------------------------------------------------
const theme = useChartTheme()
const chartData = computed(() => {
  const t = theme.value
  const pts = comparison.value?.points ?? []
  const mine = t.color('--accent')
  const market = t.color('--text-muted')
  return {
    labels: pts.map((p) => p.date),
    datasets: [
      { label: 'Il tuo portafoglio', data: pts.map((p) => p.portfolio - 100), borderColor: mine, backgroundColor: mine, borderWidth: 2, pointRadius: 0, pointHoverRadius: 5, pointHoverBorderColor: t.surface, pointHoverBorderWidth: 2, tension: 0.2 },
      { label: marketName.value, data: pts.map((p) => p.market - 100), borderColor: market, backgroundColor: market, borderWidth: 2, borderDash: [6, 4], pointRadius: 0, pointHoverRadius: 5, pointHoverBorderColor: t.surface, pointHoverBorderWidth: 2, tension: 0.2 },
    ],
  }
})
const pctAxis = numberFormat({ maximumFractionDigits: 0 })
const chartOptions = computed(() => {
  const base = baseOptions(theme.value, (v) => `${v > 0 ? '+' : ''}${pctAxis.format(v)}%`)
  return {
    ...base,
    plugins: {
      ...base.plugins,
      // La legenda è accanto ai due rendimenti (tratto continuo e tratteggiato), qui sarebbe un doppione.
      legend: { display: false },
      tooltip: {
        ...base.plugins.tooltip,
        callbacks: {
          title: (items: { label: string }[]) => (items[0] ? formatDate(items[0].label) : ''),
          label: (item: { dataset: { label?: string }; parsed: { y: number | null } }) => ` ${item.dataset.label}: ${item.parsed.y === null ? '—' : pct(item.parsed.y / 100)}`,
        },
      },
    },
    scales: {
      ...base.scales,
      x: { ...base.scales.x, ticks: { ...base.scales.x.ticks, maxTicksLimit: 6, callback: function (this: { getLabelForValue: (v: number) => string }, v: string | number) { return formatDate(this.getLabelForValue(Number(v))) } } },
    },
  }
})
const chartLabel = computed(() => {
  const c = comparison.value
  if (!c) return ''
  return `Andamento ${periodMeta.value.caption}: il tuo portafoglio ${pct(c.portfolio.totalReturn)}, ${marketName.value} ${pct(c.market.totalReturn)}.`
})
</script>

<template>
  <div class="bm">
    <div class="an-toolbar">
      <label class="bm__pick">
        <span class="small muted">Confronta con</span>
        <select class="input bm__select" :value="customOpen ? CUSTOM : selectValue" @change="onSelect">
          <option v-for="b in BENCHMARKS" :key="b.symbol" :value="b.symbol" :title="b.description">{{ b.label }}</option>
          <option :value="CUSTOM">{{ known ? 'Altro ticker…' : `${benchmark} (altro ticker)` }}</option>
        </select>
      </label>
      <UiSegmented v-model="period" label="Periodo del confronto" :options="PERIODS" />
    </div>

    <form v-if="customOpen" class="bm__custom" @submit.prevent="applyCustom">
      <label class="small secondary" for="bm-ticker">Ticker dell'indice (come su Yahoo Finance, es. CSSPX.MI)</label>
      <div class="bm__custom-row">
        <input id="bm-ticker" v-model="customTicker" class="input bm__select" autocomplete="off" spellcheck="false" placeholder="Ticker" />
        <UiButton size="sm" variant="primary" type="submit" :disabled="!TICKER_RE.test(customTicker.trim())">Usa</UiButton>
        <UiButton size="sm" variant="ghost" @click="customOpen = false">Annulla</UiButton>
      </div>
    </form>

    <p v-if="!holdings.length" class="an-empty">Collega un ticker ad almeno un investimento per confrontare il portafoglio con il mercato.</p>
    <p v-else-if="quoteError" class="an-empty">Quotazioni di {{ benchmark }} non disponibili: {{ quoteError }} Scegli un altro indice.</p>
    <p v-else-if="!quote" class="an-empty">{{ loading ? `Scarico le quotazioni di ${marketName}…` : `Quotazioni di ${marketName} non ancora scaricate: premi «Aggiorna».` }}</p>
    <p v-else-if="!comparison" class="an-empty">Dati insufficienti per il confronto in questo periodo.</p>

    <template v-else>
      <!-- I due rendimenti e il verdetto -->
      <div class="bm__hero">
        <div class="bm__stat">
          <span class="bm__label"><span class="bm__key bm__key--mine" aria-hidden="true" />Il tuo portafoglio</span>
          <strong class="bm__big num" :class="tone(comparison.portfolio.totalReturn)"><span class="bm__arrow" aria-hidden="true">{{ arrow(comparison.portfolio.totalReturn) }}</span> {{ pct(comparison.portfolio.totalReturn) }}</strong>
        </div>
        <div class="bm__stat">
          <span class="bm__label"><span class="bm__key bm__key--market" aria-hidden="true" />{{ marketName }}</span>
          <strong class="bm__big num" :class="tone(comparison.market.totalReturn)"><span class="bm__arrow" aria-hidden="true">{{ arrow(comparison.market.totalReturn) }}</span> {{ pct(comparison.market.totalReturn) }}</strong>
        </div>
        <p class="bm__verdict" :class="`bm__verdict--${tone(excess) || 'flat'}`">
          <span aria-hidden="true">{{ arrow(excess) || '=' }}</span>
          {{ verdict }}
          <span class="bm__when">{{ periodMeta.caption }}</span>
        </p>
      </div>

      <div class="bm__chart">
        <Line :data="chartData" :options="chartOptions" role="img" :aria-label="chartLabel" />
      </div>

      <p v-if="replay" class="bm__replay">
        Con gli stessi versamenti ({{ money(replay.invested) }} dal {{ formatDate(replay.firstDate) }}) in {{ marketName }} avresti
        <strong class="num" :class="tone(replay.marketGain)">{{ signedMoney(replay.marketGain) }}</strong>
        <span class="num muted">({{ pct(replay.marketGainPct) }})</span>; con le tue scelte hai
        <strong class="num" :class="tone(replay.actualGain)">{{ signedMoney(replay.actualGain) }}</strong>
        <span class="num muted">({{ pct(replay.actualGainPct) }})</span>.
      </p>

      <!-- Dettagli: rischio e note -->
      <template v-if="detailed">
        <div class="bm__details">
          <table class="an-table bm__table">
            <caption class="sr-only">Indicatori del tuo portafoglio e di {{ marketName }} {{ periodMeta.caption }}</caption>
            <thead>
              <tr>
                <th scope="col"><span class="sr-only">Indicatore</span></th>
                <th scope="col">Portafoglio</th>
                <th scope="col">{{ marketName }}</th>
                <th scope="col">Differenza</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in ROWS" :key="row.label">
                <th scope="row">{{ row.label }}<span v-if="row.hint" class="an-hint">{{ row.hint }}</span></th>
                <td class="num">{{ cellValue(row, comparison.portfolio) }}</td>
                <td class="num">{{ cellValue(row, comparison.market) }}</td>
                <td class="num" :class="diffTone(row)">{{ pts(diff(row)) }}</td>
              </tr>
            </tbody>
          </table>
          <dl class="an-facts">
            <div>
              <dt>Beta</dt>
              <dd class="an-fact num">{{ comparison.beta === null ? '—' : dec.format(comparison.beta) }}</dd>
              <dd v-if="betaText" class="small muted">{{ betaText }} 1 = come il mercato.</dd>
            </div>
            <div>
              <dt>Correlazione con il mercato</dt>
              <dd class="an-fact num">{{ comparison.correlation === null ? '—' : dec.format(comparison.correlation) }}</dd>
              <dd class="small muted">Da −1 a +1: quanto segue l'indice settimana per settimana.</dd>
            </div>
          </dl>
        </div>
        <p class="an-note">
          «Il tuo portafoglio» = i titoli che possiedi oggi con i pesi di oggi ({{ holdings.length }} {{ holdings.length === 1 ? 'titolo' : 'titoli' }},
          {{ pctFmt.format(coverage) }} del valore), come se li avessi avuti per tutto il periodo: misura la composizione, non i momenti degli acquisti.
          Prezzi in euro dal {{ formatDate(comparison.from) }} al {{ formatDate(comparison.to) }}; volatilità, beta e correlazione dai rendimenti settimanali.
          <template v-if="excluded.length"> Esclusi perché senza quotazione: {{ excluded.join(', ') }}.</template>
          <template v-if="comparison.lateStarts.length">
            Quotati da meno tempo, entrano dalla loro prima quotazione: {{ comparison.lateStarts.map((l) => `${l.label ?? l.key} (dal ${formatDate(l.from)})`).join(', ') }}.
          </template>
        </p>
      </template>
    </template>
  </div>
</template>

<style scoped>
.bm__pick { display: inline-flex; align-items: center; gap: 8px; }
.bm__select { width: auto; min-width: 150px; padding: 6px 10px; font-size: 0.86rem; }
.bm__custom { display: flex; flex-direction: column; gap: 6px; margin-bottom: 14px; }
.bm__custom-row { display: flex; gap: 6px; flex-wrap: wrap; }
.bm__custom-row .input { text-transform: uppercase; }

.bm__hero { display: grid; grid-template-columns: repeat(2, minmax(0, max-content)) minmax(0, 1fr); align-items: end; gap: 12px 32px; }
.bm__stat { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.bm__label { display: inline-flex; align-items: center; gap: 8px; font-size: 0.84rem; color: var(--text-secondary); }
.bm__key { width: 18px; height: 0; border-top: 2px solid; }
.bm__key--mine { border-color: var(--accent); }
.bm__key--market { border-color: var(--text-muted); border-top-style: dashed; }
.bm__big { font-size: 1.9rem; font-weight: 600; line-height: 1.15; }
.bm__arrow { font-size: 0.6em; vertical-align: 0.18em; }
.bm__verdict {
  justify-self: end; display: inline-flex; align-items: baseline; gap: 6px; flex-wrap: wrap;
  padding: 8px 14px; border-radius: 999px; font-weight: 600; font-size: 0.92rem;
}
.bm__verdict--pos { background: var(--positive-soft); color: var(--positive-strong); }
.bm__verdict--neg { background: var(--negative-soft); color: var(--negative); }
.bm__verdict--flat { background: var(--surface-2); color: var(--text-secondary); }
.bm__when { font-weight: 400; opacity: 0.8; }
.bm__chart { position: relative; height: 240px; margin-top: 14px; }
.bm__replay { margin-top: 14px; padding: 12px 14px; border-radius: var(--radius-sm); background: var(--surface-2); font-size: 0.9rem; line-height: 1.5; }
.bm__details { display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr); gap: 18px 28px; margin-top: 18px; align-items: start; }
.bm__table td, .bm__table thead th { text-align: right; }
@media (max-width: 860px) {
  .bm__hero { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .bm__verdict { grid-column: 1 / -1; justify-self: start; }
  .bm__details { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 760px) { .bm__chart { height: 200px; } .bm__big { font-size: 1.5rem; } }
</style>
