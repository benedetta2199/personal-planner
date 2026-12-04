<script setup lang="ts">
/**
 * Il portafoglio attuale nei quattro scenari economici (crescita, inflazione,
 * recessione, deflazione).
 * Vista semplice: rendimento stimato per scenario e la frase sullo scenario più difficile.
 * Vista dettagliata: anche cosa pesa e cosa protegge, ipotesi per classe e classificazione dei titoli.
 */
import { computed, ref } from 'vue'
import UiIcon from '@/core/ui/UiIcon.vue'
import type { IconName } from '@/core/ui/icons'
import { formatMoney, numberFormat } from '@/core/utils/format'
import { ASSET_CLASSES, ASSET_CLASS_LABEL, SCENARIO_RETURNS, SCENARIOS, protectiveClasses, simulateScenarios, type AssetClass, type ScenarioId, type ScenarioResult } from '../../domain'

export interface ScenarioItem {
  key: string
  label: string
  short: string
  color: string
  /** Valore attuale (centesimi). */
  value: number
  /** Classe usata: scelta a mano o riconosciuta in automatico. */
  assetClass: AssetClass
  /** Classe riconosciuta in automatico. */
  autoClass: AssetClass
  /** true se la classe è stata scelta a mano. */
  manual: boolean
  /** false se lo strumento non ha i dati necessari per salvare la scelta. */
  canEdit: boolean
}

const props = defineProps<{ items: ScenarioItem[]; currency: string; detailed: boolean }>()
const emit = defineEmits<{ setClass: [key: string, assetClass: AssetClass | null] }>()

const sim = computed(() => simulateScenarios(props.items.map((i) => ({ key: i.key, label: i.label, assetClass: i.assetClass, value: i.value }))))

const ICONS: Record<ScenarioId, IconName> = { growth: 'trend', inflation: 'flame', recession: 'arrowDown', deflation: 'minus' }

const pctFmt = numberFormat({ style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 })
const pct = (v: number) => (Math.abs(v) < 0.0005 ? pctFmt.format(0) : `${v > 0 ? '+' : '−'}${pctFmt.format(Math.abs(v))}`)
const ptFmt = numberFormat({ minimumFractionDigits: 1, maximumFractionDigits: 1 })
const pts = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${ptFmt.format(Math.abs(v * 100))} pt`
const money = (v: number) => formatMoney(v, props.currency)
const signedMoney = (v: number) => (v > 0 ? `+${money(v)}` : v < 0 ? `−${money(-v)}` : money(0))
const weightFmt = numberFormat({ style: 'percent', maximumFractionDigits: 0 })
const tone = (v: number) => (Math.abs(v) < 0.0005 ? '' : v > 0 ? 'pos' : 'neg')
const arrow = (v: number) => (Math.abs(v) < 0.0005 ? '' : v > 0 ? '▲' : '▼')

/** Scala comune delle barre: lo scenario più ampio riempie metà barra (minimo ±10%). */
const scale = computed(() => Math.max(0.1, ...sim.value.results.map((r) => Math.abs(r.ret))))
const barStyle = (v: number) => {
  const width = (Math.abs(v) / scale.value) * 50
  return v >= 0 ? { left: '50%', width: `${width}%` } : { left: `${50 - width}%`, width: `${width}%` }
}

const drag = (r: ScenarioResult) => r.contributions.find((c) => c.contribution < -0.0005) ?? null
const shield = (r: ScenarioResult) => [...r.contributions].reverse().find((c) => c.contribution > 0.0005) ?? null

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)
/** "la recessione", "l’inflazione". */
const withArticle = (label: string) => (/^[aeiou]/i.test(label) ? `l’${lower(label)}` : `la ${lower(label)}`)
const worstAdvice = computed(() => {
  const w = sim.value.worst
  if (!w || w.ret >= 0) return null
  const protective = protectiveClasses(w.scenario.id)
  const owned = sim.value.exposures.filter((e) => protective.includes(e.assetClass)).reduce((a, e) => a + e.weight, 0)
  return { scenario: w, protective: protective.map((c) => lower(ASSET_CLASS_LABEL[c])), owned }
})

// ---- Ipotesi per classe ------------------------------------------------------------
const showAllClasses = ref(false)
const weightOf = computed(() => new Map(sim.value.exposures.map((e) => [e.assetClass, e.weight])))
const tableClasses = computed(() => (showAllClasses.value ? [...ASSET_CLASSES] : sim.value.exposures.map((e) => e.assetClass)))

// ---- Classificazione ---------------------------------------------------------------
const AUTO = '__auto'
function onClass(item: ScenarioItem, event: Event) {
  const value = (event.target as HTMLSelectElement).value
  emit('setClass', item.key, value === AUTO ? null : (value as AssetClass))
}
const weightOfItem = (i: ScenarioItem) => (sim.value.total > 0 ? i.value / sim.value.total : 0)
</script>

<template>
  <div class="sc">
    <p v-if="!items.length || sim.total <= 0" class="an-empty">Nessuna posizione aperta da simulare.</p>

    <template v-else>
      <p class="an-lead">
        Stima di come reagirebbe il portafoglio di oggi (<span class="num">{{ money(sim.total) }}</span>) in un anno tipico di ciascuno scenario.
      </p>

      <ul class="sc__grid" :class="{ 'sc__grid--detailed': detailed }">
        <li v-for="r in sim.results" :key="r.scenario.id" class="sc__card" :class="{ 'sc__card--worst': sim.worst === r && r.ret < 0 }">
          <div class="sc__head">
            <span class="sc__icon" aria-hidden="true"><UiIcon :name="ICONS[r.scenario.id]" :size="15" /></span>
            <h3 class="sc__title">{{ r.scenario.label }}</h3>
            <span v-if="sim.worst === r && r.ret < 0" class="sc__flag">più difficile</span>
          </div>
          <p class="sc__value num" :class="tone(r.ret)"><span class="sc__arrow" aria-hidden="true">{{ arrow(r.ret) }}</span> {{ pct(r.ret) }}</p>
          <p class="sc__gain num muted">{{ signedMoney(r.gain) }}</p>
          <div class="sc__bar" aria-hidden="true">
            <span class="sc__zero" />
            <span class="sc__fill" :class="r.ret >= 0 ? 'sc__fill--pos' : 'sc__fill--neg'" :style="barStyle(r.ret)" />
          </div>
          <template v-if="detailed">
            <p class="sc__desc">{{ r.scenario.description }} <span class="muted">Es. {{ r.scenario.examples }}.</span></p>
            <dl class="sc__drivers">
              <div v-if="drag(r)">
                <dt>Pesa di più</dt>
                <dd>{{ ASSET_CLASS_LABEL[drag(r)!.assetClass] }} <span class="num neg">{{ pts(drag(r)!.contribution) }}</span></dd>
              </div>
              <div v-if="shield(r)">
                <dt>{{ r.ret < 0 ? 'Protegge' : 'Contribuisce di più' }}</dt>
                <dd>{{ ASSET_CLASS_LABEL[shield(r)!.assetClass] }} <span class="num pos">{{ pts(shield(r)!.contribution) }}</span></dd>
              </div>
            </dl>
          </template>
        </li>
      </ul>

      <p v-if="worstAdvice" class="sc__advice">
        Lo scenario più difficile è <strong>{{ withArticle(worstAdvice.scenario.scenario.label) }}</strong>
        (<span class="num neg">{{ pct(worstAdvice.scenario.ret) }}</span>).
        <template v-if="worstAdvice.protective.length">
          Di solito in quel contesto tengono {{ worstAdvice.protective.join(', ') }}: oggi sono il
          <strong class="num">{{ weightFmt.format(worstAdvice.owned) }}</strong> del portafoglio.
        </template>
      </p>

      <template v-if="detailed">
        <div class="sc__details">
          <section class="sc__block" aria-labelledby="sc-hyp">
            <h4 id="sc-hyp" class="an-subtitle">Ipotesi per classe di attivo</h4>
            <div class="an-scroll">
              <table class="an-table sc__table">
                <caption class="sr-only">Rendimento annuo ipotizzato per classe di attivo in ciascuno scenario e peso nel portafoglio</caption>
                <thead>
                  <tr>
                    <th scope="col">Classe</th>
                    <th scope="col">Peso</th>
                    <th v-for="s in SCENARIOS" :key="s.id" scope="col">{{ s.label }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="c in tableClasses" :key="c" :class="{ 'sc__row--off': !weightOf.has(c) }">
                    <th scope="row">{{ ASSET_CLASS_LABEL[c] }}</th>
                    <td class="num">{{ weightOf.has(c) ? weightFmt.format(weightOf.get(c)!) : '—' }}</td>
                    <td v-for="s in SCENARIOS" :key="s.id" class="num" :class="tone(SCENARIO_RETURNS[s.id][c])">{{ pct(SCENARIO_RETURNS[s.id][c]) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <label class="sc__toggle small">
              <input v-model="showAllClasses" type="checkbox" /> Mostra anche le classi che non hai
            </label>
          </section>

          <section class="sc__block" aria-labelledby="sc-cls">
            <h4 id="sc-cls" class="an-subtitle">Classe di attivo dei titoli</h4>
            <ul class="sc__classes">
              <li v-for="i in items" :key="i.key">
                <span class="an-avatar" :style="{ '--c': i.color }" aria-hidden="true">{{ i.short }}</span>
                <span class="sc__name">{{ i.label }} <span class="small muted num">{{ weightFmt.format(weightOfItem(i)) }}</span></span>
                <label class="sc__pick">
                  <span class="sr-only">Classe di attivo di {{ i.label }}</span>
                  <select
                    class="input sc__select"
                    :value="i.manual ? i.assetClass : AUTO"
                    :disabled="!i.canEdit"
                    :title="i.canEdit ? undefined : 'Collega lo strumento (ticker o dati dell’obbligazione) per poter scegliere la classe'"
                    @change="onClass(i, $event)"
                  >
                    <option :value="AUTO">Auto: {{ ASSET_CLASS_LABEL[i.autoClass] }}</option>
                    <option v-for="c in ASSET_CLASSES" :key="c" :value="c">{{ ASSET_CLASS_LABEL[c] }}</option>
                  </select>
                </label>
              </li>
            </ul>
          </section>
        </div>
        <p class="an-note">
          Rendimenti indicativi e arrotondati, ricavati dal comportamento storico tipico di ciascuna classe in quel contesto, per un investitore in euro:
          non sono previsioni. La classe automatica dipende dal tipo e dal nome dello strumento (es. «Physical Gold» → oro); le scelte manuali si salvano con i dati dello strumento.
        </p>
      </template>
    </template>
  </div>
</template>

<style scoped>
.sc__grid { list-style: none; margin: 14px 0 0; padding: 0; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
.sc__card { display: flex; flex-direction: column; padding: 14px 16px 16px; border-radius: var(--radius-sm); background: var(--surface-2); min-width: 0; border: 1.5px solid transparent; }
.sc__card--worst { border-color: color-mix(in srgb, var(--negative) 35%, transparent); }
.sc__head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sc__icon { display: grid; place-items: center; width: 26px; height: 26px; border-radius: 50%; background: var(--surface); color: var(--text-secondary); }
.sc__title { font-size: 0.95rem; font-weight: 600; }
.sc__flag { margin-left: auto; padding: 1px 8px; border-radius: 999px; background: var(--negative-soft); color: var(--negative); font-size: 0.72rem; font-weight: 600; }
.sc__value { margin-top: 12px; font-size: 1.7rem; font-weight: 600; line-height: 1.1; }
.sc__arrow { font-size: 0.6em; vertical-align: 0.18em; }
.sc__gain { font-size: 0.86rem; margin-top: 2px; }
.sc__bar { position: relative; height: 6px; margin-top: 12px; border-radius: 999px; background: var(--surface); }
.sc__zero { position: absolute; left: 50%; top: -3px; bottom: -3px; width: 2px; margin-left: -1px; background: var(--axis); border-radius: 1px; }
.sc__fill { position: absolute; top: 0; bottom: 0; border-radius: 999px; }
.sc__fill--pos { background: var(--positive); }
.sc__fill--neg { background: var(--negative); }
.sc__desc { margin-top: 12px; font-size: 0.82rem; color: var(--text-secondary); line-height: 1.45; }
.sc__drivers { display: flex; flex-direction: column; gap: 6px; margin: 10px 0 0; padding-top: 10px; border-top: 1px solid var(--border); font-size: 0.8rem; }
.sc__drivers dt { color: var(--text-muted); font-size: 0.74rem; }
.sc__drivers dd { margin: 0; color: var(--text-secondary); }
.sc__advice { margin-top: 14px; font-size: 0.92rem; line-height: 1.5; }
.sc__details { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); gap: 18px 28px; margin-top: 20px; align-items: start; }
.sc__table th, .sc__table td { text-align: right; }
.sc__table th:first-child { text-align: left; }
.sc__row--off { opacity: 0.6; }
.sc__toggle { display: inline-flex; align-items: center; gap: 6px; margin-top: 8px; cursor: pointer; color: var(--text-secondary); }
.sc__classes { list-style: none; margin: 0; padding: 0; }
.sc__classes li { display: grid; grid-template-columns: auto minmax(0, 1fr) minmax(0, 270px); align-items: center; gap: 10px; padding: 6px 0; }
.sc__classes li + li { border-top: 1px solid var(--border); }
.sc__name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.88rem; }
.sc__select { width: 100%; padding: 6px 10px; font-size: 0.82rem; }
@media (max-width: 1000px) {
  .sc__grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .sc__details { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 480px) {
  .sc__value { font-size: 1.4rem; }
  .sc__classes li { grid-template-columns: auto minmax(0, 1fr); }
  .sc__pick { grid-column: 1 / -1; }
}
</style>
