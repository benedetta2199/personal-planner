<script setup lang="ts">
/**
 * Pagina del giorno: in cima gli impegni (task, eventi, abitudini), poi la data, le missioni e il check-in dello stato psicofisico
 * (sonno, allenamento, alimentazione, brain, cura di sé, solidarietà) e diario.
 * Si può scorrere ai giorni precedenti per completarli; il giorno è anche nell'indirizzo (?giorno=aaaa-mm-gg).
 * Con il dito, uno swipe sulla giornata porta al giorno dopo (a sinistra) o a quello prima (a destra).
 */
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import UiButton from '@/core/ui/UiButton.vue'
import UiIcon from '@/core/ui/UiIcon.vue'
import UiPeriodNav from '@/core/ui/UiPeriodNav.vue'
import UiAlert from '@/core/ui/UiAlert.vue'
import { usePeriodSwipe } from '@/core/gestures/swipe'
import { useOpenFromQuery, usePrimaryAction } from '@/core/ui/primaryAction'
import { addDaysTo, fmtLongDay, type IsoDay } from '@/core/utils/dates'
import OccurrenceRow from '../components/OccurrenceRow.vue'
import SleepSection from '../components/day/SleepSection.vue'
import WorkoutSection from '../components/day/WorkoutSection.vue'
import FoodSection from '../components/day/FoodSection.vue'
import BrainSection from '../components/day/BrainSection.vue'
import CareSection from '../components/day/CareSection.vue'
import SolidaritySection from '../components/day/SolidaritySection.vue'
import JournalSection from '../components/day/JournalSection.vue'
import QuestsPanel from '../components/game/QuestsPanel.vue'
import '../components/day/day.css'
import { isEvent } from '../domain/recurrence'
import { SECTIONS, careHas, daysSinceLast, filledSections, recentValues } from '../domain/daylog'
import { useAgendaStore } from '../store/agendaStore'
import { useDayStore } from '../store/dayStore'
import { useDayDraft } from '../composables/useDayDraft'
import { provideDaySteps } from '../composables/useDaySteps'
import { useHabitsStore } from '@/modules/habits/store'
import { isDueOn, periodLabel } from '@/modules/habits/domain'

const agenda = useAgendaStore()
const days = useDayStore()
const habits = useHabitsStore()
const route = useRoute()
const router = useRouter()

const ISO = /^\d{4}-\d{2}-\d{2}$/
const fromQuery = () => (typeof route.query.giorno === 'string' && ISO.test(route.query.giorno) ? route.query.giorno : agenda.today)
const date = ref<IsoDay>(fromQuery())
const isToday = computed(() => date.value === agenda.today)
watch(date, (d) => {
  const giorno = d === agenda.today ? undefined : d
  if (route.query.giorno !== giorno) void router.replace({ query: { ...route.query, giorno } })
})
watch(() => route.query.giorno, () => {
  const d = fromQuery()
  if (d !== date.value) date.value = d
})

const { draft, savedAt } = useDayDraft(date)

/** Swipe su tutta la giornata: si sposta il contenuto, la barra con la data resta ferma. */
const rootEl = ref<HTMLElement | null>(null)
const layoutEl = ref<HTMLElement | null>(null)
usePeriodSwipe(rootEl, layoutEl, { prev: () => (date.value = addDaysTo(date.value, -1)), next: () => (date.value = addDaysTo(date.value, 1)) })

// ---- Impegni del giorno ---------------------------------------------------------
const occurrences = computed(() => agenda.occurrences(date.value, date.value))
const tasks = computed(() => occurrences.value.filter((o) => !isEvent(o.commitment)))
const events = computed(() => occurrences.value.filter((o) => isEvent(o.commitment)))
const tasksOpen = computed(() => tasks.value.filter((o) => o.status !== 'done').length)
const week = computed(() => (isToday.value ? agenda.occurrences(addDaysTo(date.value, 1), addDaysTo(date.value, 7)).filter((o) => !o.projected && o.date > date.value) : []))
const dayHabits = computed(() => habits.habits.filter((h) => isDueOn(h, habits.doneSet(h.id), date.value) || habits.isDone(h.id, date.value)))
const habitsDone = computed(() => dayHabits.value.filter((h) => habits.isDone(h.id, date.value)).length)

// ---- Check-in ---------------------------------------------------------------------
const filled = computed(() => filledSections(draft.value))
const others = computed(() => days.entries.filter((e) => e.date !== date.value))
/** Titoli recenti per categoria «brain» (chiave in minuscolo), dai giorni diversi da quello mostrato. */
const recentTitles = computed(() => {
  const out: Record<string, string[]> = {}
  const cats = new Set([...days.categories('brain').map((c) => c.name), ...others.value.flatMap((e) => e.brain.map((b) => b.category))].map((c) => c.trim().toLowerCase()))
  for (const k of cats) out[k] = recentValues(others.value, (e) => e.brain.filter((b) => b.category.trim().toLowerCase() === k).map((b) => b.title), 8)
  return out
})
/** Ultima pesata prima del giorno mostrato (le pagine sono in ordine dalla più recente). */
const lastWeight = computed(() => {
  const e = others.value.find((x) => x.date < date.value && x.weight !== null)
  return e ? { date: e.date, kg: e.weight! } : null
})
/** Giorni trascorsi dall'ultima volta che si è fatta una voce di cura di sé, prima del giorno mostrato. */
const careSince = computed(() => {
  const yesterday = addDaysTo(date.value, -1)
  const out = new Map<string, number | null>()
  for (const item of [...days.categories('care').map((c) => c.name), ...draft.value.care]) {
    const n = daysSinceLast(days.get, (e) => careHas(e.care, item), yesterday, 120)
    out.set(item.toLowerCase(), n === null ? null : n + 1)
  }
  return out
})
const careDaysSince = (item: string) => careSince.value.get(item.toLowerCase()) ?? null

/** Su una colonna sola le sezioni si compilano a passi, una aperta alla volta (vedi useDaySteps). */
const steps = provideDaySteps(date, filled)

// ---- Azioni -------------------------------------------------------------------------
const journalRef = ref<InstanceType<typeof JournalSection> | null>(null)
async function writeJournal() {
  if (steps.active.value) steps.open.value = 'journal'
  await nextTick()
  journalRef.value?.focusText()
}
usePrimaryAction({
  label: 'Aggiungi alla giornata',
  menu: [
    { label: 'Nuovo task', icon: 'checkCircle', run: () => agenda.openEditor({ kind: 'task', date: date.value }) },
    { label: 'Nuovo evento', icon: 'calendar', run: () => agenda.openEditor({ kind: 'event', date: date.value }) },
    { label: 'Scrivi il diario', icon: 'book', run: () => void writeJournal() },
  ],
})
useOpenFromQuery(() => void writeJournal())
</script>

<template>
  <div ref="rootEl" class="dv">
    <UiAlert v-if="days.saveFailed" tone="critical" title="Salvataggio non riuscito">Il browser non permette di salvare i dati: le ultime modifiche andranno perse alla chiusura.</UiAlert>

    <!-- Impegni: in cima, prima ancora della data -->
    <div class="dv__top stack">
      <section v-if="isToday && agenda.overdue.length" class="panel panel--alert">
        <h2 class="panel__title"><UiIcon name="alert" /> In ritardo</h2>
        <ul class="list"><OccurrenceRow v-for="o in agenda.overdue" :key="o.commitment.id + o.date" :occurrence="o" /></ul>
      </section>

      <section class="panel">
        <div class="panel__head">
          <h2 class="panel__title"><UiIcon name="checkCircle" /> Impegni <span v-if="!isToday" class="muted small">{{ fmtLongDay(date) }}</span> <span v-if="tasks.length" class="muted small num">{{ tasks.length - tasksOpen }}/{{ tasks.length }}</span></h2>
          <div class="row">
            <UiButton size="sm" variant="ghost" icon="plus" @click="agenda.openEditor({ date, kind: 'task' })">Task</UiButton>
            <UiButton size="sm" variant="ghost" icon="calendar" @click="agenda.openEditor({ date, kind: 'event' })">Evento</UiButton>
          </div>
        </div>
        <ul v-if="events.length || tasks.length" class="list">
          <OccurrenceRow v-for="o in events" :key="o.commitment.id + o.date" :occurrence="o" :show-date="false" />
          <OccurrenceRow v-for="o in tasks" :key="o.commitment.id + o.date" :occurrence="o" :show-date="false" />
        </ul>
        <p v-else class="muted small">Nessun impegno {{ isToday ? 'per oggi' : 'in questo giorno' }}.</p>

        <template v-if="dayHabits.length">
          <h3 class="dv__sub">Abitudini <span class="muted num">{{ habitsDone }}/{{ dayHabits.length }}</span></h3>
          <ul class="hb">
            <li v-for="h in dayHabits" :key="h.id">
              <button type="button" class="hb__btn" :class="{ on: habits.isDone(h.id, date) }" :aria-pressed="habits.isDone(h.id, date)" :style="{ '--c': `var(${h.color})` }" @click="habits.toggle(h.id, date)">
                <span aria-hidden="true">{{ h.emoji }}</span>
                <span class="hb__name">{{ h.name }}</span>
                <small v-if="periodLabel(h, habits.doneSet(h.id), date)" class="muted">{{ periodLabel(h, habits.doneSet(h.id), date) }}</small>
                <UiIcon v-if="habits.isDone(h.id, date)" name="check" :size="15" class="hb__tick" />
              </button>
            </li>
          </ul>
        </template>
      </section>
    </div>

    <div class="dv__bar">
      <UiPeriodNav :label="fmtLongDay(date)" :is-current="isToday" :swipe="false" @prev="date = addDaysTo(date, -1)" @next="date = addDaysTo(date, 1)" @current="date = agenda.today" />
      <nav class="dv__progress" aria-label="Sezioni della giornata">
        <button v-for="s in SECTIONS" :key="s.id" type="button" class="dv__step" :class="{ on: filled.has(s.id) }" :title="`${s.label}${filled.has(s.id) ? ' · compilato' : ''}`" :aria-label="`${s.label}${filled.has(s.id) ? ', compilato' : ''}`" @click="steps.show(s.id)">
          <span aria-hidden="true">{{ s.emoji }}</span>
        </button>
        <span class="dv__count num small">{{ filled.size }}/{{ SECTIONS.length }}</span>
      </nav>
      <span class="muted small dv__saved" aria-live="polite">{{ savedAt ? 'Salvato' : '' }}</span>
    </div>

    <div ref="layoutEl" class="dv__layout">
      <!-- Missioni e prossimi giorni -->
      <div class="dv__plan stack">
        <QuestsPanel :date="date" />

        <section v-if="isToday && week.length" class="panel">
          <div class="panel__head">
            <h2 class="panel__title"><UiIcon name="calendar" /> Prossimi 7 giorni</h2>
            <RouterLink :to="{ name: 'agenda-tasks', query: { period: 'week' } }" class="small">Tutta la settimana</RouterLink>
          </div>
          <ul class="list"><OccurrenceRow v-for="o in week" :key="o.commitment.id + o.date" :occurrence="o" /></ul>
        </section>
      </div>

      <!-- Check-in psicofisico -->
      <div class="dv__check stack">
        <SleepSection id="sec-sleep" v-model="draft.sleep" />
        <WorkoutSection id="sec-workouts" v-model="draft.workouts" v-model:weight="draft.weight" :last-weight="lastWeight" />
        <FoodSection id="sec-food" v-model="draft.food" />
        <BrainSection id="sec-brain" v-model="draft.brain" :recent-titles="recentTitles" />
        <CareSection id="sec-care" v-model="draft.care" :days-since="careDaysSince" />
        <SolidaritySection id="sec-solidarity" v-model="draft.solidarity" />
      </div>

      <!-- Diario -->
      <div class="dv__journal">
        <JournalSection id="sec-journal" ref="journalRef" v-model="draft" :all-tags="days.allTags" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.dv { display: flex; flex-direction: column; gap: var(--space-4); }
.dv__bar { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.dv__progress { display: inline-flex; align-items: center; gap: 4px; background: var(--surface); border-radius: 999px; padding: 4px 10px 4px 4px; }
.dv__step { width: 34px; height: 34px; border-radius: 50%; border: 0; background: var(--surface-2); cursor: pointer; font-size: 1rem; display: grid; place-items: center; filter: grayscale(1); opacity: 0.55; transition: filter 0.15s, opacity 0.15s, background 0.15s; }
.dv__step.on { filter: none; opacity: 1; background: var(--positive-soft); }
.dv__step:hover { opacity: 1; }
.dv__step:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.dv__count { margin-left: 6px; color: var(--text-secondary); }
.dv__saved { margin-left: auto; }

.dv__layout {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
  grid-template-areas: 'plan check' 'journal check';
  grid-template-rows: auto 1fr;
  gap: var(--space-4);
  align-items: start;
}
.dv__plan { grid-area: plan; }
.dv__check { grid-area: check; }
.dv__journal { grid-area: journal; }
.dv__check > :deep(section), .dv__journal > :deep(section) { scroll-margin-top: 80px; }

.panel--alert { box-shadow: inset 0 0 0 1.5px var(--critical-soft); }
.panel--alert .panel__title { color: var(--negative); margin-bottom: 8px; }
.panel > .panel__title { margin-bottom: 8px; }
.list { list-style: none; margin: 0; padding: 0; }
.dv__sub { font-size: 0.9rem; font-weight: 500; margin: 18px 0 8px; display: flex; gap: 6px; }
.hb { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 6px; }
.hb__btn {
  width: 100%; display: flex; align-items: center; gap: 10px; padding: 9px 12px; border-radius: 14px; cursor: pointer; text-align: left;
  border: 1px solid var(--border); background: var(--surface); font-size: 0.9rem;
}
.hb__btn:hover { background: var(--surface-2); }
.hb__btn.on { background: color-mix(in srgb, var(--c) 14%, var(--surface)); border-color: color-mix(in srgb, var(--c) 45%, transparent); }
.hb__name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hb__btn small { white-space: nowrap; }
.hb__tick { margin-left: auto; color: var(--positive); flex: none; }

@media (max-width: 1000px) {
  .dv__layout { grid-template-columns: minmax(0, 1fr); grid-template-areas: 'plan' 'check' 'journal'; grid-template-rows: none; }
  .dv__saved { margin-left: 0; }
}
</style>
