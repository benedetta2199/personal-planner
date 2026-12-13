<script setup lang="ts">
/** Andamento dello stato psicofisico: medie del periodo, costanza giorno per giorno, sonno e dettagli. */
import { computed, ref } from 'vue'
import UiSegmented from '@/core/ui/UiSegmented.vue'
import UiEmpty from '@/core/ui/UiEmpty.vue'
import { addDaysTo, dayRange, fmtShortDay, fmtDayMonth, type IsoDay } from '@/core/utils/dates'
import SleepChart from '../components/day/SleepChart.vue'
import WeightChart from '../components/day/WeightChart.vue'
import { FOOD_FLAGS, MOODS, careHas, filledSections, fmtDuration, fmtWeight, sleepMinutes, summarize, type DayEntry } from '../domain/daylog'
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
const fmtDiff = (d: number) => (d === 0 ? 'invariato' : `${d > 0 ? '+' : '−'}${fmtWeight(Math.abs(d))}`)

const empty = computed(() => s.value.logged === 0)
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
        <div class="kpi">
          <span class="kpi__label">😴 Sonno</span>
          <span class="kpi__value num">{{ fmtDuration(s.sleepMinutes === null ? null : Math.round(s.sleepMinutes)) }}</span>
          <span class="kpi__hint">punteggio {{ s.sleepScore === null ? '—' : Math.round(s.sleepScore) }} · nanna {{ s.bedtime ?? '—' }} · sveglia {{ s.wake ?? '—' }}</span>
        </div>
        <div class="kpi">
          <span class="kpi__label">🏋️ Allenamento</span>
          <span class="kpi__value num">{{ s.workoutDays }}<small> giorni</small></span>
          <span class="kpi__hint">{{ perWeek(s.workoutDays) }} a settimana · {{ s.workoutMinutes }} min totali</span>
        </div>
        <div class="kpi">
          <span class="kpi__label">🥗 Alimentazione</span>
          <span class="kpi__value num">{{ fmt1(s.water) }}<small> bicchieri</small></span>
          <span class="kpi__hint">acqua media · registrata {{ s.foodDays }} giorni</span>
        </div>
        <div class="kpi">
          <span class="kpi__label">🧠 Brain</span>
          <span class="kpi__value num">{{ s.brainDays }}<small> giorni</small></span>
          <span class="kpi__hint">{{ s.brainByCategory.slice(0, 3).map((c) => `${icon('brain', c.category)} ${c.category}${c.minutes ? ' ' + fmtDuration(c.minutes) : ' ' + c.count + '×'}`).join(' · ') || 'nessuna attività' }}</span>
        </div>
        <div class="kpi">
          <span class="kpi__label">🧴 Cura di sé</span>
          <span class="kpi__value num">{{ s.careDays }}<small> giorni</small></span>
          <span class="kpi__hint">{{ s.careByItem.slice(0, 3).map((c) => `${c.item} ${every(c.days)}`).join(' · ') || '—' }}</span>
        </div>
        <div class="kpi">
          <span class="kpi__label">🤝 Solidarietà</span>
          <span class="kpi__value num">{{ s.solidarityCount }}<small> volte</small></span>
          <span class="kpi__hint">{{ s.solidarityMinutes ? `${fmtDuration(s.solidarityMinutes)} dedicate` : '—' }}</span>
        </div>
        <div v-if="weight" class="kpi">
          <span class="kpi__label">⚖️ Peso</span>
          <span class="kpi__value num">{{ fmtWeight(weight.last.kg, false) }}<small> kg</small></span>
          <span class="kpi__hint">{{ weight.diff === null ? `pesata del ${fmtDayMonth(weight.last.date)}` : `${fmtDiff(weight.diff)} nel periodo · ${weight.count} pesate` }}</span>
        </div>
        <div class="kpi">
          <span class="kpi__label">✍️ Umore medio</span>
          <span class="kpi__value num">{{ s.mood ? MOODS[Math.round(s.mood) - 1].emoji : '—' }} <small>{{ fmt1(s.mood) }}</small></span>
          <span class="kpi__hint">su 5</span>
        </div>
      </div>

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
    </template>
  </div>
</template>

<style scoped>
.wb { display: flex; flex-direction: column; gap: var(--space-4); }
.wb__bar { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.wb__kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: var(--space-4); }
.kpi { background: var(--surface); border-radius: var(--radius-lg); padding: 18px 20px; display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.kpi__label { font-size: 0.84rem; color: var(--text-secondary); }
.kpi__value { font-size: 1.9rem; letter-spacing: -0.03em; line-height: 1.05; }
.kpi__value small { font-size: 0.95rem; color: var(--text-muted); letter-spacing: 0; }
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
@media (max-width: 560px) { .cg { grid-template-columns: minmax(0, 1fr) max-content; } .cg__label { grid-column: 1 / -1; margin-top: 6px; } }
</style>
