<script setup lang="ts">
/**
 * Andamento dello stato psicofisico: medie del periodo, costanza giorno per giorno, sonno e dettagli.
 * In cima una card per parametro con l'anteprima (valore e giorni del periodo): toccandola si apre il dettaglio completo
 * (costanza, grafici, elenchi). Sul telefono ci sono solo le card: i dettagli sono lì dentro.
 */
import { computed, ref } from 'vue'
import UiSegmented from '@/core/ui/UiSegmented.vue'
import UiEmpty from '@/core/ui/UiEmpty.vue'
import UiDialog from '@/core/ui/UiDialog.vue'
import UiIcon from '@/core/ui/UiIcon.vue'
import { addDaysTo, dayRange, fmtShortDay, fmtDayMonth, type IsoDay } from '@/core/utils/dates'
import SleepChart from '../components/day/SleepChart.vue'
import WeightChart from '../components/day/WeightChart.vue'
import { FOOD_FLAGS, MOODS, careHas, filledSections, fmtDuration, fmtSteps, fmtWeight, sleepMinutes, summarize, type DayEntry } from '../domain/daylog'
import { useAgendaStore } from '../store/agendaStore'
import { useDayStore } from '../store/dayStore'

const agenda = useAgendaStore()
const days = useDayStore()
const icon = days.categoryEmoji

type Period = '7' | '30' | '90'
const period = ref<Period>('30')
const PERIODS: { value: Period; label: string }[] = [
  { value: '7', label: '7 giorni' },
  { value: '30', label: '30 giorni' },
  { value: '90', label: '90 giorni' },
]
const range = computed(() => dayRange(addDaysTo(agenda.today, 1 - Number(period.value)), agenda.today))
const s = computed(() => summarize(days.get, range.value[0], agenda.today))

const fmt1 = (v: number | null) => (v === null ? '—' : v.toFixed(1).replace('.', ','))
const perWeek = (n: number) => fmt1((n / s.value.days) * 7)
const every = (n: number) => (n ? `ogni ${fmt1(s.value.days / n)} gg` : '—')

interface Row { id: string; label: string; test: (e: DayEntry) => boolean; detail: (e: DayEntry) => string }
const flagLabels = (e: DayEntry) => FOOD_FLAGS.filter((f) => e.food.flags.includes(f.id)).map((f) => `${f.emoji} ${f.label}`)

/** Costanza: una riga per parametro (e per ogni voce di cura di sé usata nel periodo), una cella per giorno. */
const rows = computed<Row[]>(() => [
  { id: 'sleep', label: '😴 Sonno ≥ 7h', test: (e) => (sleepMinutes(e.sleep) ?? 0) >= 420, detail: (e) => fmtDuration(sleepMinutes(e.sleep)) + (e.sleep.score !== null ? ` · ${e.sleep.score}/100` : '') },
  { id: 'workouts', label: '🏋️ Allenamento', test: (e) => e.workouts.length > 0, detail: (e) => e.workouts.map((w) => `${w.type || 'Allenamento'}${w.minutes ? ` ${w.minutes}′` : ''}`).join(', ') },
  { id: 'food', label: '🥗 Alimentazione', test: (e) => filledSections(e).has('food'), detail: (e) => [...flagLabels(e), e.food.notes.trim().slice(0, 80)].filter(Boolean).join(', ') },
  { id: 'water', label: '💧 Acqua ≥ 8', test: (e) => (e.food.water ?? 0) >= 8, detail: (e) => (e.food.water ? `${e.food.water} bicchieri` : '') },
  { id: 'brain', label: '🧠 Brain', test: (e) => e.brain.length > 0, detail: (e) => e.brain.map((b) => `${icon('brain', b.category)} ${b.title || b.category}${b.minutes ? ` ${b.minutes}′` : ''}`).join(', ') },
  ...s.value.careByItem.slice(0, 5).map((c): Row => ({ id: `care-${c.item}`, label: `${icon('care', c.item)} ${c.item}`, test: (e) => careHas(e.care, c.item), detail: () => 'fatto' })),
  { id: 'solidarity', label: '🤝 Solidarietà', test: (e) => e.solidarity.length > 0, detail: (e) => e.solidarity.map((x) => x.what).join(', ') },
  { id: 'journal', label: '✍️ Diario', test: (e) => !!(e.text.trim() || e.mood), detail: (e) => (e.mood ? MOODS[e.mood - 1].label : 'scritto') },
])
const grid = computed(() =>
  rows.value.map((r) => {
    const cells = range.value.map((d) => {
      const e = days.get(d)
      const on = !!e && r.test(e)
      return { d, on, title: `${fmtShortDay(d)} · ${on && e ? r.detail(e) || 'sì' : 'no'}` }
    })
    return { ...r, cells, count: cells.filter((c) => c.on).length }
  }),
)

const sleepHours = computed(() => range.value.map((d) => { const m = days.get(d) ? sleepMinutes(days.get(d)!.sleep) : null; return m === null ? null : Math.round((m / 60) * 10) / 10 }))
const sleepScores = computed(() => range.value.map((d) => days.get(d)?.sleep.score ?? null))
const hasSleep = computed(() => sleepHours.value.some((v) => v !== null) || sleepScores.value.some((v) => v !== null))
const hoursFmt = (v: number) => `${String(v).replace('.', ',')}h`

/** Peso: ultima pesata del periodo e variazione rispetto alla prima. */
const weight = computed(() => {
  const w = s.value.weights
  if (!w.length) return null
  const last = w[w.length - 1]
  const diff = w.length > 1 ? Math.round((last.kg - w[0].kg) * 10) / 10 : null
  return { last, diff, count: w.length }
})
const weightValues = computed(() => {
  const byDay = new Map(s.value.weights.map((w) => [w.date, w.kg]))
  return range.value.map((d) => byDay.get(d) ?? null)
})
const stepsValues = computed(() => {
  const byDay = new Map(s.value.steps.map((x) => [x.date, x.steps]))
  return range.value.map((d) => byDay.get(d) ?? null)
})
const fmtDiff = (d: number) => (d === 0 ? 'invariato' : `${d > 0 ? '+' : '−'}${fmtWeight(Math.abs(d))}`)

const empty = computed(() => s.value.logged === 0)

// ---- Card con anteprima e dettaglio -------------------------------------------------
type CardId = 'sleep' | 'workouts' | 'food' | 'brain' | 'care' | 'solidarity' | 'steps' | 'weight' | 'mood' | 'consistency'
interface Card {
  id: CardId
  emoji: string
  label: string
  value: string
  unit?: string
  hint: string
  /** Giorni del periodo in cui c'è il dato (barra dell'anteprima). */
  days: number
  /** Righe della costanza mostrate nel dettaglio. */
  rows: (id: string) => boolean
}
const rowCount = (id: string) => grid.value.find((r) => r.id === id)?.count ?? 0
const cards = computed<Card[]>(() => {
  const v = s.value
  const out: Card[] = [
    { id: 'sleep', emoji: '😴', label: 'Sonno', value: fmtDuration(v.sleepMinutes === null ? null : Math.round(v.sleepMinutes)), hint: `punteggio ${v.sleepScore === null ? '—' : Math.round(v.sleepScore)} · nanna ${v.bedtime ?? '—'} · sveglia ${v.wake ?? '—'}`, days: rowCount('sleep'), rows: (id) => id === 'sleep' },
    { id: 'workouts', emoji: '🏋️', label: 'Allenamento', value: String(v.workoutDays), unit: 'giorni', hint: `${perWeek(v.workoutDays)} a settimana · ${v.workoutMinutes} min totali`, days: v.workoutDays, rows: (id) => id === 'workouts' },
    { id: 'food', emoji: '🥗', label: 'Alimentazione', value: fmt1(v.water), unit: 'bicchieri', hint: `acqua media · registrata ${v.foodDays} giorni`, days: v.foodDays, rows: (id) => id === 'food' || id === 'water' },
    { id: 'brain', emoji: '🧠', label: 'Brain', value: String(v.brainDays), unit: 'giorni', hint: v.brainByCategory.slice(0, 3).map((c) => `${icon('brain', c.category)} ${c.category}${c.minutes ? ' ' + fmtDuration(c.minutes) : ' ' + c.count + '×'}`).join(' · ') || 'nessuna attività', days: v.brainDays, rows: (id) => id === 'brain' },
    { id: 'care', emoji: '🧴', label: 'Cura di sé', value: String(v.careDays), unit: 'giorni', hint: v.careByItem.slice(0, 3).map((c) => `${c.item} ${every(c.days)}`).join(' · ') || '—', days: v.careDays, rows: (id) => id.startsWith('care-') },
    { id: 'solidarity', emoji: '🤝', label: 'Solidarietà', value: String(v.solidarityCount), unit: 'volte', hint: v.solidarityMinutes ? `${fmtDuration(v.solidarityMinutes)} dedicate` : '—', days: rowCount('solidarity'), rows: (id) => id === 'solidarity' },
  ]
  if (v.steps.length) {
    const best = v.steps.reduce((a, b) => (b.steps > a.steps ? b : a))
    out.push({ id: 'steps', emoji: '👣', label: 'Passi', value: fmtSteps(v.stepsAvg), unit: 'al giorno', hint: `media di ${v.steps.length} giorni · record ${fmtSteps(best.steps)} il ${fmtDayMonth(best.date)}`, days: v.steps.length, rows: () => false })
  }
  const w = weight.value
  if (w) out.push({ id: 'weight', emoji: '⚖️', label: 'Peso', value: fmtWeight(w.last.kg, false), unit: 'kg', hint: w.diff === null ? `pesata del ${fmtDayMonth(w.last.date)}` : `${fmtDiff(w.diff)} nel periodo · ${w.count} pesate`, days: w.count, rows: () => false })
  out.push({ id: 'mood', emoji: '✍️', label: 'Umore medio', value: v.mood ? MOODS[Math.round(v.mood) - 1].emoji : '—', unit: fmt1(v.mood), hint: 'su 5 · dal diario', days: rowCount('journal'), rows: (id) => id === 'journal' })
  return out
})
/** Card aperta; il contenuto resta quello dell'ultima aperta mentre il pannello si chiude. */
const openId = ref<CardId | null>(null)
const shownId = ref<CardId>('sleep')
function openCard(id: CardId) {
  shownId.value = id
  openId.value = id
}
const consistencyCard = computed<Card>(() => ({ id: 'consistency', emoji: '📅', label: 'Costanza', value: String(s.value.logged), unit: `giorni su ${range.value.length}`, hint: 'Un quadratino per giorno e per parametro: toccalo per aprire il giorno', days: s.value.logged, rows: () => true }))
const shown = computed(() => (shownId.value === 'consistency' ? consistencyCard.value : cards.value.find((c) => c.id === shownId.value) ?? cards.value[0]))
const shownRows = computed(() => grid.value.filter((r) => shown.value.rows(r.id)))
const pct = (n: number) => `${Math.round((n / range.value.length) * 100)}%`
const goTo = (d: IsoDay) => ({ name: 'agenda-today', query: { giorno: d } })
</script>

<template>
  <div class="wb">
    <div class="wb__bar">
      <UiSegmented v-model="period" :options="PERIODS" label="Periodo" />
      <span class="muted small">{{ fmtDayMonth(range[0]) }} – {{ fmtDayMonth(agenda.today) }} · {{ s.logged }} giorni registrati</span>
    </div>

    <section v-if="empty" class="panel">
      <UiEmpty title="Ancora nessun dato in questo periodo" icon="sun">
        Compila sonno, peso, allenamento, alimentazione, brain, cura di sé e solidarietà dalla pagina <RouterLink :to="{ name: 'agenda-today' }">Oggi</RouterLink>: qui vedrai medie e costanza.
      </UiEmpty>
    </section>

    <template v-else>
      <div class="wb__kpis">
        <button v-for="c in [...cards, consistencyCard]" :key="c.id" type="button" class="kpi" :class="{ 'kpi--wide': c.id === 'consistency' }" aria-haspopup="dialog" @click="openCard(c.id)">
          <span class="kpi__label"><span class="kpi__emoji" aria-hidden="true">{{ c.emoji }}</span>{{ c.label }}<UiIcon name="chevronRight" :size="15" class="kpi__go" /></span>
          <span class="kpi__value num">{{ c.value }}<small v-if="c.unit"> {{ c.unit }}</small></span>
          <span class="kpi__hint">{{ c.hint }}</span>
          <span class="kpi__bar" :aria-label="`${c.days} giorni su ${range.length}`"><i :style="{ width: pct(c.days) }" /></span>
        </button>
      </div>

      <div class="wb__more">
      <section class="panel">
        <div class="panel__head"><h2 class="panel__title">Costanza</h2><span class="muted small">Passa sopra una casella per i dettagli, clicca per aprire il giorno</span></div>
        <div class="cg" :style="{ '--n': range.length }">
          <template v-for="r in grid" :key="r.id">
            <span class="cg__label small">{{ r.label }}</span>
            <div class="cg__cells" role="list" :aria-label="`${r.label}: ${r.count} giorni su ${range.length}`">
              <RouterLink v-for="c in r.cells" :key="c.d" role="listitem" :to="goTo(c.d)" class="cg__cell" :class="{ on: c.on, today: c.d === agenda.today }" :title="c.title" :aria-label="c.title" />
            </div>
            <span class="cg__count small num">{{ r.count }}/{{ range.length }}</span>
          </template>
        </div>
      </section>

      <div v-if="hasSleep" class="wb__two">
        <section class="panel">
          <h2 class="panel__title wb__ct">Ore di sonno</h2>
          <SleepChart :days="range" :values="sleepHours" color="--series-8" :format="hoursFmt" :max="9" label="Ore di sonno" />
        </section>
        <section class="panel">
          <h2 class="panel__title wb__ct">Punteggio sonno</h2>
          <SleepChart :days="range" :values="sleepScores" color="--series-3" :format="(v) => String(Math.round(v))" :max="100" label="Punteggio sonno" />
        </section>
      </div>

      <section v-if="weight && weight.count > 1" class="panel">
        <h2 class="panel__title wb__ct">⚖️ Peso</h2>
        <WeightChart :days="range" :values="weightValues" />
      </section>

      <div class="wb__three">
        <section class="panel">
          <h2 class="panel__title wb__ct">🏋️ Allenamenti</h2>
          <ul v-if="s.workoutsByType.length" class="tl">
            <li v-for="w in s.workoutsByType" :key="w.type"><span>{{ icon('workouts', w.type) }} {{ w.type }}</span><span class="num muted">{{ w.count }}× · {{ w.minutes }} min</span></li>
          </ul>
          <p v-else class="muted small">Nessun allenamento nel periodo.</p>
        </section>
        <section class="panel">
          <h2 class="panel__title wb__ct">🧠 Brain</h2>
          <ul v-if="s.brainTitles.length" class="tl">
            <li v-for="b in s.brainTitles.slice(0, 10)" :key="b.category + b.title"><span :title="b.category">{{ icon('brain', b.category) }} {{ b.title }}</span><span class="num muted">{{ b.days }} gg<template v-if="b.minutes"> · {{ fmtDuration(b.minutes) }}</template></span></li>
          </ul>
          <ul v-else-if="s.brainByCategory.length" class="tl">
            <li v-for="c in s.brainByCategory" :key="c.category"><span>{{ icon('brain', c.category) }} {{ c.category }}</span><span class="num muted">{{ c.count }}×<template v-if="c.minutes"> · {{ fmtDuration(c.minutes) }}</template></span></li>
          </ul>
          <p v-else class="muted small">Nessuna attività nel periodo.</p>
        </section>
        <section class="panel">
          <h2 class="panel__title wb__ct">🤝 Solidarietà e 🥗 segnali</h2>
          <ul v-if="s.solidarityByWhat.length" class="tl">
            <li v-for="x in s.solidarityByWhat" :key="x.what"><span>{{ icon('solidarity', x.what) }} {{ x.what }}</span><span class="num muted">{{ x.count }}×<template v-if="x.minutes"> · {{ fmtDuration(x.minutes) }}</template></span></li>
          </ul>
          <ul class="tl tl--flags">
            <li v-for="f in FOOD_FLAGS.filter((f) => s.flagDays[f.id])" :key="f.id"><span>{{ f.emoji }} {{ f.label }}</span><span class="num muted">{{ s.flagDays[f.id] }} gg</span></li>
          </ul>
        </section>
      </div>
      </div>
    </template>

    <UiDialog :open="openId !== null" :title="`${shown.emoji} ${shown.label}`" :width="640" @close="openId = null">
      <div class="wd">
        <div v-if="shown.id !== 'consistency'" class="wd__hero">
          <span class="wd__value num">{{ shown.value }}<small v-if="shown.unit"> {{ shown.unit }}</small></span>
          <span class="wd__hint">{{ shown.hint }}</span>
          <span class="wd__period small muted">{{ fmtDayMonth(range[0]) }} – {{ fmtDayMonth(agenda.today) }} · {{ shown.days }} giorni su {{ range.length }}</span>
        </div>
        <p v-else class="small muted">{{ shown.hint }}</p>

        <div v-if="shownRows.length" class="wd__block">
          <h3 v-if="shown.id !== 'consistency'" class="wd__h">Costanza</h3>
          <div class="cg cg--stacked" :style="{ '--n': range.length }">
            <template v-for="r in shownRows" :key="r.id">
              <span class="cg__label small">{{ r.label }}</span>
              <div class="cg__cells" role="list" :aria-label="`${r.label}: ${r.count} giorni su ${range.length}`">
                <RouterLink v-for="c in r.cells" :key="c.d" role="listitem" :to="goTo(c.d)" class="cg__cell" :class="{ on: c.on, today: c.d === agenda.today }" :title="c.title" :aria-label="c.title" @click="openId = null" />
              </div>
              <span class="cg__count small num">{{ r.count }}/{{ range.length }}</span>
            </template>
          </div>
        </div>

        <template v-if="shown.id === 'sleep' && hasSleep">
          <div class="wd__block">
            <h3 class="wd__h">Ore di sonno</h3>
            <SleepChart :days="range" :values="sleepHours" color="--series-8" :format="hoursFmt" :max="9" label="Ore di sonno" />
          </div>
          <div class="wd__block">
            <h3 class="wd__h">Punteggio sonno</h3>
            <SleepChart :days="range" :values="sleepScores" color="--series-3" :format="(v) => String(Math.round(v))" :max="100" label="Punteggio sonno" />
          </div>
        </template>

        <div v-else-if="shown.id === 'steps'" class="wd__block">
          <h3 class="wd__h">Passi al giorno</h3>
          <SleepChart :days="range" :values="stepsValues" color="--series-5" :format="fmtSteps" label="Passi" />
        </div>

        <div v-else-if="shown.id === 'weight'" class="wd__block">
          <h3 class="wd__h">Andamento</h3>
          <WeightChart v-if="weight && weight.count > 1" :days="range" :values="weightValues" />
          <p v-else class="muted small">Serve almeno un'altra pesata nel periodo per vedere l'andamento.</p>
        </div>

        <div v-else-if="shown.id === 'workouts'" class="wd__block">
          <h3 class="wd__h">Per tipo</h3>
          <ul v-if="s.workoutsByType.length" class="tl">
            <li v-for="w in s.workoutsByType" :key="w.type"><span>{{ icon('workouts', w.type) }} {{ w.type }}</span><span class="num muted">{{ w.count }}× · {{ w.minutes }} min</span></li>
          </ul>
          <p v-else class="muted small">Nessun allenamento nel periodo.</p>
        </div>

        <div v-else-if="shown.id === 'food'" class="wd__block">
          <h3 class="wd__h">Segnali</h3>
          <ul v-if="FOOD_FLAGS.some((f) => s.flagDays[f.id])" class="tl">
            <li v-for="f in FOOD_FLAGS.filter((f) => s.flagDays[f.id])" :key="f.id"><span>{{ f.emoji }} {{ f.label }}</span><span class="num muted">{{ s.flagDays[f.id] }} gg</span></li>
          </ul>
          <p v-else class="muted small">Nessun segnale registrato nel periodo.</p>
        </div>

        <div v-else-if="shown.id === 'brain'" class="wd__block">
          <h3 class="wd__h">Attività</h3>
          <ul v-if="s.brainTitles.length" class="tl">
            <li v-for="b in s.brainTitles.slice(0, 15)" :key="b.category + b.title"><span :title="b.category">{{ icon('brain', b.category) }} {{ b.title }}</span><span class="num muted">{{ b.days }} gg<template v-if="b.minutes"> · {{ fmtDuration(b.minutes) }}</template></span></li>
          </ul>
          <ul v-else-if="s.brainByCategory.length" class="tl">
            <li v-for="c in s.brainByCategory" :key="c.category"><span>{{ icon('brain', c.category) }} {{ c.category }}</span><span class="num muted">{{ c.count }}×<template v-if="c.minutes"> · {{ fmtDuration(c.minutes) }}</template></span></li>
          </ul>
          <p v-else class="muted small">Nessuna attività nel periodo.</p>
        </div>

        <div v-else-if="shown.id === 'care'" class="wd__block">
          <h3 class="wd__h">Voci</h3>
          <ul v-if="s.careByItem.length" class="tl">
            <li v-for="c in s.careByItem" :key="c.item"><span>{{ icon('care', c.item) }} {{ c.item }}</span><span class="num muted">{{ c.days }} gg · {{ every(c.days) }}</span></li>
          </ul>
          <p v-else class="muted small">Nessuna voce nel periodo.</p>
        </div>

        <div v-else-if="shown.id === 'solidarity'" class="wd__block">
          <h3 class="wd__h">Gesti</h3>
          <ul v-if="s.solidarityByWhat.length" class="tl">
            <li v-for="x in s.solidarityByWhat" :key="x.what"><span>{{ icon('solidarity', x.what) }} {{ x.what }}</span><span class="num muted">{{ x.count }}×<template v-if="x.minutes"> · {{ fmtDuration(x.minutes) }}</template></span></li>
          </ul>
          <p v-else class="muted small">Nessun gesto nel periodo.</p>
        </div>
      </div>
    </UiDialog>
  </div>
</template>

<style scoped>
.wb { display: flex; flex-direction: column; gap: var(--space-4); }
.wb__bar { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.wb__kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: var(--space-4); }
.kpi {
  background: var(--surface); border-radius: var(--radius-lg); padding: 18px 20px; display: flex; flex-direction: column; gap: 6px; min-width: 0;
  border: 0; font: inherit; color: inherit; text-align: left; cursor: pointer; -webkit-tap-highlight-color: transparent;
  animation: rise-in var(--dur-slow) var(--ease-out) backwards; transition: transform 0.15s var(--ease-out), box-shadow 0.15s ease;
}
.kpi:hover { box-shadow: 0 0 0 1.5px var(--border-strong); }
.kpi:active { transform: scale(0.98); }
.kpi:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.kpi--wide { grid-column: 1 / -1; }
.kpi__label { display: flex; align-items: center; gap: 8px; font-size: 0.84rem; color: var(--text-secondary); }
.kpi__emoji { width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center; background: var(--surface-2); font-size: 0.95rem; flex: none; }
.kpi__go { margin-left: auto; color: var(--text-muted); flex: none; }
.kpi__bar { display: block; height: 4px; border-radius: 999px; background: var(--surface-2); overflow: hidden; margin-top: 4px; }
.kpi__bar i { display: block; height: 100%; border-radius: inherit; background: var(--series-1); }
.kpi__value { font-size: 1.9rem; letter-spacing: -0.03em; line-height: 1.05; }
.kpi__value small { font-size: 0.95rem; color: var(--text-muted); letter-spacing: 0; margin-left: 4px; }
.kpi__hint { font-size: 0.8rem; color: var(--text-muted); }

.cg { display: grid; grid-template-columns: max-content minmax(0, 1fr) max-content; gap: 6px 12px; align-items: center; }
.cg__label { white-space: nowrap; color: var(--text-secondary); }
.cg__cells { display: grid; grid-template-columns: repeat(var(--n), minmax(0, 1fr)); gap: 2px; }
.cg__cell { aspect-ratio: 1; max-height: 22px; border-radius: 4px; background: var(--surface-2); border: 1px solid var(--border); }
.cg__cell.on { background: var(--series-1); border-color: var(--series-1); }
.cg__cell.today { outline: 1.5px solid var(--ink); outline-offset: 1px; }
.cg__cell:hover { border-color: var(--ink); }
.cg__count { color: var(--text-muted); text-align: right; }

.wb__two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-4); }
.wb__three { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-4); align-items: start; }
.wb__ct { font-size: 1rem; margin-bottom: 12px; }
.tl { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; font-size: 0.9rem; }
.tl li { display: flex; justify-content: space-between; gap: 12px; }
.tl li span:first-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tl li span:last-child { white-space: nowrap; }
.tl--flags { margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--border); }
.tl--flags:first-child { margin-top: 0; padding-top: 0; border-top: 0; }
@media (max-width: 1000px) { .wb__two, .wb__three { grid-template-columns: minmax(0, 1fr); } }
.wb__more { display: contents; }

/* Dettaglio di una card */
.wd { display: flex; flex-direction: column; gap: 20px; }
.wd__hero { display: flex; flex-direction: column; gap: 4px; }
.wd__value { font-size: 2.2rem; letter-spacing: -0.03em; line-height: 1.05; }
.wd__value small { font-size: 1rem; color: var(--text-muted); letter-spacing: 0; margin-left: 4px; }
.wd__hint { color: var(--text-secondary); font-size: 0.9rem; }
.wd__block { display: flex; flex-direction: column; gap: 10px; }
.wd__h { font-size: 0.85rem; font-weight: 600; color: var(--text-secondary); }
.cg--stacked { grid-template-columns: minmax(0, 1fr) max-content; }
.cg--stacked .cg__label { grid-column: 1 / -1; margin-top: 6px; }
.cg--stacked .cg__label:first-child { margin-top: 0; }

/* Telefono: due card per riga con l'anteprima; i dettagli sono dentro le card. */
@media (max-width: 640px) {
  .wb__kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .kpi { padding: 12px 12px 14px; border-radius: 20px; gap: 4px; }
  .kpi__label { font-size: 0.8rem; gap: 6px; }
  .kpi__value { font-size: 1.45rem; }
  .kpi__value small { font-size: 0.78rem; }
  .kpi__hint { display: none; }
  .kpi--wide .kpi__hint { display: block; }
  .wb__more { display: none; }
}
@media (max-width: 560px) { .cg { grid-template-columns: minmax(0, 1fr) max-content; } .cg__label { grid-column: 1 / -1; margin-top: 6px; } }
</style>
