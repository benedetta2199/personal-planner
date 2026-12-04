<script setup lang="ts">
/**
 * Correlazione tra i titoli del portafoglio.
 * Vista semplice: livello di diversificazione (correlazione media ponderata) e le coppie
 * più e meno legate. Vista dettagliata: matrice completa a mappa di calore
 * (blu = direzioni opposte, grigio = indipendenti, rosso = si muovono insieme).
 */
import { computed, ref } from 'vue'
import UiSegmented from '@/core/ui/UiSegmented.vue'
import { formatDate, numberFormat, todayIso } from '@/core/utils/format'
import { computeCorrelationMatrix, correlationStrength, RELIABLE_OBSERVATIONS, type CorrelationFrequency, type CorrelationPair } from '../../domain'

export interface CorrelationItem {
  key: string
  /** Nome per esteso (righe, tooltip). */
  label: string
  /** Sigla per le intestazioni di colonna. */
  short: string
  /** Colore identificativo dell'investimento (come nella lista posizioni). */
  color: string
  history: [string, number][]
  /** Peso per la media ponderata (valore attuale). */
  weight: number
}

const props = defineProps<{ items: CorrelationItem[]; detailed: boolean }>()

type Period = '3M' | '6M' | '1Y' | '3Y'
const PERIODS: { value: Period; label: string; months: number; caption: string }[] = [
  { value: '3M', label: '3M', months: 3, caption: 'ultimi 3 mesi' },
  { value: '6M', label: '6M', months: 6, caption: 'ultimi 6 mesi' },
  { value: '1Y', label: '1A', months: 12, caption: 'ultimo anno' },
  { value: '3Y', label: '3A', months: 36, caption: 'ultimi 3 anni' },
]
const period = ref<Period>('1Y')
const frequency = ref<CorrelationFrequency>('weekly')
const FREQUENCIES: { value: CorrelationFrequency; label: string }[] = [
  { value: 'weekly', label: 'Settimanale' },
  { value: 'daily', label: 'Giornaliera' },
]

const range = computed(() => {
  const to = todayIso()
  const d = new Date(`${to}T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() - PERIODS.find((p) => p.value === period.value)!.months)
  return { from: d.toISOString().slice(0, 10), to }
})

const result = computed(() =>
  computeCorrelationMatrix(
    props.items.map((i) => ({ key: i.key, history: i.history, weight: i.weight })),
    { ...range.value, frequency: frequency.value },
  ),
)
const byKey = computed(() => new Map(props.items.map((i) => [i.key, i])))
const name = (key: string) => byKey.value.get(key)?.label ?? key

const rFmt = numberFormat({ minimumFractionDigits: 2, maximumFractionDigits: 2 })
/** "+0,82", "−0,15", "0,00": il segno è sempre scritto, non affidato al colore. */
const fmtR = (r: number) => (Math.abs(r) < 0.005 ? rFmt.format(0) : `${r > 0 ? '+' : '−'}${rFmt.format(Math.abs(r))}`)
const unit = computed(() => (frequency.value === 'weekly' ? 'settimanali' : 'giornalieri'))

/** Sfondo della cella: dal grigio neutro verso il polo, in proporzione a |r|. */
function cellStyle(r: number | null) {
  if (r === null) return {}
  const pole = r >= 0 ? 'var(--corr-positive)' : 'var(--corr-negative)'
  return { background: `color-mix(in oklab, ${pole} ${Math.round(Math.abs(r) * 100)}%, var(--corr-mid))` }
}

// ---- Vista semplice: livello di diversificazione --------------------------------------
const average = computed(() => result.value.weightedAverage)
const level = computed(() => {
  const a = average.value
  if (a === null) return null
  if (a >= 0.7) return { label: 'Diversificazione limitata', text: 'I titoli tendono a muoversi insieme: quando uno scende, di solito scendono anche gli altri.', tone: 'neg' }
  if (a >= 0.4) return { label: 'Diversificazione parziale', text: 'I titoli sono in parte legati: una parte dei ribassi si compensa, una parte no.', tone: 'warn' }
  return { label: 'Buona diversificazione', text: 'I titoli si muovono in modo abbastanza indipendente: i ribassi di uno sono spesso compensati dagli altri.', tone: 'pos' }
})
/** Posizione del segnaposto sulla scala −1…+1 (in %). */
const markerLeft = computed(() => `${((Math.max(-1, Math.min(1, average.value ?? 0)) + 1) / 2) * 100}%`)
const strongest = computed<CorrelationPair | null>(() => result.value.pairs[0] ?? null)
const weakest = computed<CorrelationPair | null>(() => (result.value.pairs.length > 1 ? result.value.pairs[result.value.pairs.length - 1] : null))

// ---- Tooltip della matrice -------------------------------------------------------------
/** Il tooltip sta fuori dal contenitore scorrevole (che lo taglierebbe), posizionato sulla cella. */
const stage = ref<HTMLElement | null>(null)
const tip = ref<{ i: number; j: number; x: number; y: number; below: boolean } | null>(null)
function showTip(i: number, j: number, event: Event) {
  if (i === j || !stage.value) return
  const cell = (event.currentTarget as HTMLElement).getBoundingClientRect()
  const box = stage.value.getBoundingClientRect()
  const top = cell.top - box.top
  const below = top < 84
  const x = Math.min(Math.max(cell.left - box.left + cell.width / 2, 110), box.width - 110)
  tip.value = { i, j, x, y: below ? top + cell.height : top, below }
}
const tipCell = computed(() => (tip.value ? result.value.cells[tip.value.i][tip.value.j] : null))
const fewData = computed(() => result.value.pairs.some((p) => p.n < RELIABLE_OBSERVATIONS))
const missing = computed(() => {
  const out: string[] = []
  result.value.cells.forEach((row, i) => row.forEach((c, j) => j > i && c.r === null && out.push(`${name(result.value.keys[i])} – ${name(result.value.keys[j])}`)))
  return out
})
</script>

<template>
  <div class="corr">
    <div class="an-toolbar">
      <span class="small muted">Quanto i titoli si muovono insieme</span>
      <div class="an-toolbar__end">
        <UiSegmented v-if="detailed" v-model="frequency" label="Frequenza dei rendimenti" :options="FREQUENCIES" />
        <UiSegmented v-model="period" label="Periodo" :options="PERIODS" />
      </div>
    </div>

    <p v-if="items.length < 2" class="an-empty">Servono almeno due investimenti con una quotazione collegata (ticker) per calcolare la correlazione.</p>
    <p v-else-if="!result.pairs.length" class="an-empty">Dati in comune insufficienti nel periodo scelto: prova un periodo più lungo.</p>

    <template v-else>
      <!-- Vista semplice: livello di diversificazione e coppie -->
      <div class="corr__summary">
        <div v-if="level && average !== null" class="corr__level">
          <p class="corr__verdict" :class="`corr__verdict--${level.tone}`">{{ level.label }}</p>
          <p class="corr__text">{{ level.text }}</p>
          <div class="corr__scale" role="img" :aria-label="`Correlazione media ${fmtR(average)} su una scala da −1 a +1`">
            <span class="corr__ramp" />
            <span class="corr__marker" :style="{ left: markerLeft }"><span class="num">{{ fmtR(average) }}</span></span>
          </div>
          <div class="corr__ends small muted" aria-hidden="true"><span>−1 opposti</span><span>0 indipendenti</span><span>+1 insieme</span></div>
        </div>
        <ul class="corr__pairs">
          <li v-if="strongest">
            <span class="corr__pairlabel">Si muovono più insieme</span>
            <span class="corr__pair">
              <span class="an-avatar" :style="{ '--c': byKey.get(strongest.a)!.color }" aria-hidden="true">{{ byKey.get(strongest.a)!.short }}</span>
              <span class="an-avatar corr__overlap" :style="{ '--c': byKey.get(strongest.b)!.color }" aria-hidden="true">{{ byKey.get(strongest.b)!.short }}</span>
              <span class="corr__pairname">{{ name(strongest.a) }} e {{ name(strongest.b) }}</span>
            </span>
            <span class="corr__chip num" :style="cellStyle(strongest.r)">{{ fmtR(strongest.r) }}</span>
          </li>
          <li v-if="weakest">
            <span class="corr__pairlabel">Diversificano di più</span>
            <span class="corr__pair">
              <span class="an-avatar" :style="{ '--c': byKey.get(weakest.a)!.color }" aria-hidden="true">{{ byKey.get(weakest.a)!.short }}</span>
              <span class="an-avatar corr__overlap" :style="{ '--c': byKey.get(weakest.b)!.color }" aria-hidden="true">{{ byKey.get(weakest.b)!.short }}</span>
              <span class="corr__pairname">{{ name(weakest.a) }} e {{ name(weakest.b) }}</span>
            </span>
            <span class="corr__chip num" :style="cellStyle(weakest.r)">{{ fmtR(weakest.r) }}</span>
          </li>
        </ul>
      </div>

      <!-- Vista dettagliata: matrice completa -->
      <template v-if="detailed">
        <h4 class="an-subtitle corr__mtitle">Tutte le coppie</h4>
        <div ref="stage" class="corr__stage" @mouseleave="tip = null">
          <div class="corr__wrap" @scroll="tip = null">
            <table class="corr__table">
              <caption class="sr-only">
                Correlazione dei rendimenti {{ unit }}, {{ PERIODS.find((p) => p.value === period)!.caption }}: da −1 (opposti) a +1 (si muovono insieme).
              </caption>
              <thead>
                <tr>
                  <th scope="col" class="corr__corner"><span class="sr-only">Titolo</span></th>
                  <th v-for="key in result.keys" :key="key" scope="col" class="corr__colhead" :title="name(key)">
                    <span class="an-avatar" :style="{ '--c': byKey.get(key)!.color }" aria-hidden="true">{{ byKey.get(key)!.short }}</span>
                    <span class="sr-only">{{ name(key) }}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(rowKey, i) in result.keys" :key="rowKey">
                  <th scope="row" class="corr__rowhead">
                    <span class="corr__label">
                      <span class="an-avatar" :style="{ '--c': byKey.get(rowKey)!.color }" aria-hidden="true">{{ byKey.get(rowKey)!.short }}</span>
                      <span class="corr__name">{{ name(rowKey) }}</span>
                    </span>
                  </th>
                  <td
                    v-for="(cell, j) in result.cells[i]"
                    :key="j"
                    class="corr__cell num"
                    :class="{ 'corr__cell--diag': i === j, 'corr__cell--na': i !== j && cell.r === null, 'corr__cell--few': i !== j && cell.r !== null && cell.n < RELIABLE_OBSERVATIONS, 'corr__cell--on': tip && tip.i === i && tip.j === j }"
                    :style="i === j ? {} : cellStyle(cell.r)"
                    :tabindex="i === j ? undefined : 0"
                    :aria-label="i === j ? undefined : `${name(rowKey)} e ${name(result.keys[j])}: ${cell.r === null ? 'dati insufficienti' : `${fmtR(cell.r)}, ${correlationStrength(cell.r)}`}`"
                    @mouseenter="showTip(i, j, $event)"
                    @focus="showTip(i, j, $event)"
                    @blur="tip = null"
                  >
                    <template v-if="i === j">—</template>
                    <template v-else-if="cell.r === null">n.d.</template>
                    <template v-else>{{ fmtR(cell.r) }}<span v-if="cell.n < RELIABLE_OBSERVATIONS" aria-hidden="true">*</span></template>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div v-if="tip && tipCell" class="corr__tip" :class="{ 'corr__tip--below': tip.below }" role="tooltip" :style="{ left: `${tip.x}px`, top: `${tip.y}px` }">
            <strong>{{ name(result.keys[tip.i]) }} ↔ {{ name(result.keys[tip.j]) }}</strong>
            <span v-if="tipCell.r !== null" class="num">{{ fmtR(tipCell.r) }} · {{ correlationStrength(tipCell.r) }}</span>
            <span v-else>Dati in comune insufficienti nel periodo</span>
            <span class="muted">{{ tipCell.n }} rendimenti {{ unit }} in comune<template v-if="tipCell.r !== null && tipCell.n < RELIABLE_OBSERVATIONS"> · pochi dati, valore indicativo</template></span>
          </div>
        </div>

        <p class="an-note">
          Correlazione di Pearson dei rendimenti {{ unit }} ({{ formatDate(range.from) }} – {{ formatDate(range.to) }}) sui prezzi in euro, cambio incluso;
          media ponderata per il valore delle posizioni. Ogni coppia usa solo il periodo in cui entrambi i titoli hanno quotazioni.
          <template v-if="frequency === 'daily'">Con i dati giornalieri, titoli di borse con orari diversi risultano meno correlati del reale: la frequenza settimanale è più affidabile.</template>
          <template v-if="fewData"> * meno di {{ RELIABLE_OBSERVATIONS }} rendimenti in comune: valore indicativo.</template>
          <template v-if="missing.length"> n.d. = dati in comune insufficienti ({{ missing.join('; ') }}).</template>
        </p>
      </template>
    </template>
  </div>
</template>

<style scoped>
/* Vista semplice */
.corr__summary { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); gap: 16px 28px; margin-top: 14px; align-items: start; }
.corr__verdict { display: inline-block; padding: 6px 14px; border-radius: 999px; font-weight: 600; font-size: 0.95rem; }
.corr__verdict--pos { background: var(--positive-soft); color: var(--positive-strong); }
.corr__verdict--warn { background: var(--warning-soft); color: var(--status-warning); }
.corr__verdict--neg { background: var(--negative-soft); color: var(--negative); }
.corr__text { margin-top: 8px; font-size: 0.88rem; color: var(--text-secondary); line-height: 1.45; }
.corr__scale { position: relative; height: 10px; margin: 30px 0 6px; }
.corr__ramp { position: absolute; inset: 0; border-radius: 999px; background: linear-gradient(90deg in oklab, var(--corr-negative), var(--corr-mid), var(--corr-positive)); }
.corr__marker { position: absolute; top: -4px; bottom: -4px; width: 4px; margin-left: -2px; border-radius: 2px; background: var(--text-primary); box-shadow: 0 0 0 2px var(--surface); }
.corr__marker span { position: absolute; bottom: calc(100% + 4px); left: 50%; transform: translateX(-50%); font-size: 0.82rem; font-weight: 600; white-space: nowrap; }
.corr__ends { display: flex; justify-content: space-between; }
.corr__pairs { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
.corr__pairs li { display: grid; grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: 'label label' 'pair chip'; align-items: center; gap: 4px 10px; padding: 12px 14px; border-radius: var(--radius-sm); background: var(--surface-2); }
.corr__pairlabel { grid-area: label; font-size: 0.76rem; color: var(--text-muted); }
.corr__pair { grid-area: pair; display: flex; align-items: center; min-width: 0; }
.corr__overlap { margin-left: 4px; }
.corr__pairname { margin-left: 10px; font-size: 0.9rem; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.corr__chip { grid-area: chip; padding: 4px 10px; border-radius: 8px; font-weight: 600; font-size: 0.88rem; color: var(--text-primary); }

/* Vista dettagliata: matrice */
.corr__mtitle { margin-top: 22px; }
.corr__stage { position: relative; }
.corr__wrap { overflow-x: auto; padding-bottom: 2px; }
.corr__table { width: auto; border-collapse: separate; border-spacing: 2px; margin: 0; }
.corr__corner, .corr__rowhead { position: sticky; left: 0; z-index: 1; background: var(--surface); }
.corr__colhead { padding: 0 0 6px; text-align: center; font-weight: 400; }
.corr__rowhead { padding: 0 10px 0 0; text-align: left; font-weight: 500; font-size: 0.88rem; white-space: nowrap; color: var(--text-secondary); }
.corr__label { display: flex; align-items: center; gap: 8px; max-width: 220px; }
.corr__name { overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.corr__cell {
  width: 56px; min-width: 56px; height: 42px; padding: 0 4px; border-radius: 8px; text-align: center;
  font-size: 0.86rem; font-weight: 600; color: var(--text-primary); background: var(--corr-mid); cursor: default; outline: none;
}
.corr__cell--diag { background: transparent; color: var(--text-muted); font-weight: 400; }
.corr__cell--na { background: repeating-linear-gradient(135deg, var(--surface-2) 0 6px, var(--corr-mid) 6px 12px); color: var(--text-muted); font-weight: 400; font-size: 0.78rem; }
.corr__cell--few { font-style: italic; }
.corr__cell--on, .corr__cell:focus-visible { box-shadow: 0 0 0 2px var(--surface), 0 0 0 4px var(--text-primary); }
.corr__tip {
  position: absolute; z-index: 3; transform: translate(-50%, calc(-100% - 8px)); pointer-events: none;
  display: flex; flex-direction: column; gap: 2px; min-width: 200px; max-width: 280px; padding: 8px 10px;
  border-radius: 10px; background: var(--surface); box-shadow: var(--shadow-pop); font-size: 0.8rem; color: var(--text-primary);
}
.corr__tip--below { transform: translate(-50%, 8px); }
@media (max-width: 860px) { .corr__summary { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 560px) {
  .corr__pairname { white-space: normal; }
  .corr__label { max-width: 130px; }
  .corr__cell { width: 48px; min-width: 48px; font-size: 0.8rem; }
}
</style>
