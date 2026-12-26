<script setup lang="ts">
/**
 * Pagina del giorno: in cima gli impegni (task, eventi, abitudini), poi la data, le missioni e il check-in dello stato psicofisico
 * (sonno, allenamento, alimentazione, brain, cura di sé, solidarietà) e diario.
 * Sul telefono: impegni compatti (al massimo 5 righe, abitudini chiuse), barra del giorno fissa in alto con le sezioni e 🎯 per
 * le missioni (in un pannello dal basso), sezioni come piccole card che si aprono in un pannello.
 * Si può scorrere ai giorni precedenti per completarli; il giorno è anche nell'indirizzo (?giorno=aaaa-mm-gg).
 * Con il dito, uno swipe sulla giornata porta al giorno dopo (a sinistra) o a quello prima (a destra).
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import UiButton from '@/core/ui/UiButton.vue'
import UiIcon from '@/core/ui/UiIcon.vue'
import UiPeriodNav from '@/core/ui/UiPeriodNav.vue'
import UiAlert from '@/core/ui/UiAlert.vue'
import UiDialog from '@/core/ui/UiDialog.vue'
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
import { isEvent, type Occurrence } from '../domain/recurrence'
import { SECTIONS, careHas, daysSinceLast, filledSections, recentValues } from '../domain/daylog'
import { useAgendaStore } from '../store/agendaStore'
import { useDayStore } from '../store/dayStore'
import { useGameStore } from '../store/gameStore'
import { useDayDraft } from '../composables/useDayDraft'
import { provideDaySteps } from '../composables/useDaySteps'
import { useHabitsStore } from '@/modules/habits/store'
import { isDueOn, periodLabel } from '@/modules/habits/domain'

const agenda = useAgendaStore()
const days = useDayStore()
const game = useGameStore()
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
/** Abitudini: una riga chiusa con l'avanzamento, si apre toccandola. */
const habitsOpen = ref(false)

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
/** Telefono: stessa soglia dei pannelli dal basso. */
const phone = steps.sheet

// ---- Impegni compatti sul telefono ------------------------------------------------
type Row = { key: string; o: Occurrence }
const rows = computed<Row[]>(() => [
  ...[...events.value, ...tasks.value].map((o) => ({ key: o.commitment.id + o.date, o })),
])
/** Sul telefono si vedono le prime righe; le altre con «Mostra altri» (se ne restano almeno due). */
const ROW_LIMIT = 5
const showAll = ref(false)
watch(date, () => (showAll.value = false))
const visibleRows = computed(() => (phone.value && !showAll.value && rows.value.length > ROW_LIMIT + 1 ? rows.value.slice(0, ROW_LIMIT) : rows.value))
const hiddenRows = computed(() => rows.value.length - visibleRows.value.length)

// ---- Missioni (pannello dal basso sul telefono) -------------------------------------
const questsOpen = ref(false)
const quests = computed(() => game.dayScore(date.value).quests)
const questsDone = computed(() => quests.value.filter((q) => q.done).length)

// ---- Barra del giorno fissa (telefono): ombra e fondo sotto la tacca quando è agganciata in alto ----
const sentinel = ref<HTMLElement | null>(null)
const stuck = ref(false)
let io: IntersectionObserver | null = null
onMounted(() => {
  if (!sentinel.value || typeof IntersectionObserver === 'undefined') return
  io = new IntersectionObserver(([e]) => (stuck.value = !e.isIntersecting && e.boundingClientRect.top < 0))
  io.observe(sentinel.value)
})
onBeforeUnmount(() => io?.disconnect())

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

    <!-- Impegni: in cima, prima ancora della data (con quelli in ritardo, se è oggi) -->
    <section class="panel dv__top">
      <div class="panel__head dv__head">
        <h2 class="panel__title"><UiIcon name="checkCircle" /> Impegni <span v-if="!isToday && !phone" class="muted small">{{ fmtLongDay(date) }}</span> <span v-if="tasks.length" class="muted small num">{{ tasks.length - tasksOpen }}/{{ tasks.length }}</span></h2>
        <div class="row dv__add">
          <template v-if="phone">
            <UiButton size="sm" variant="ghost" icon="plus" aria-label="Nuovo task" title="Nuovo task" @click="agenda.openEditor({ date, kind: 'task' })" />
            <UiButton size="sm" variant="ghost" icon="calendar" aria-label="Nuovo evento" title="Nuovo evento" @click="agenda.openEditor({ date, kind: 'event' })" />
          </template>
          <template v-else>
            <UiButton size="sm" variant="ghost" icon="plus" @click="agenda.openEditor({ date, kind: 'task' })">Task</UiButton>
            <UiButton size="sm" variant="ghost" icon="calendar" @click="agenda.openEditor({ date, kind: 'event' })">Evento</UiButton>
          </template>
        </div>
      </div>

      <template v-if="isToday && agenda.overdue.length">
        <h3 class="dv__sub dv__sub--alert"><UiIcon name="alert" :size="15" /> In ritardo <span class="num">{{ agenda.overdue.length }}</span></h3>
        <ul class="list dv__overdue"><OccurrenceRow v-for="o in agenda.overdue" :key="o.commitment.id + o.date" :occurrence="o" compact /></ul>
      </template>

      <ul v-if="rows.length" class="list">
        <OccurrenceRow v-for="r in visibleRows" :key="r.key" :occurrence="r.o" :show-date="false" compact />
      </ul>
      <p v-else class="muted small dv__empty">Nessun impegno {{ isToday ? 'per oggi' : 'in questo giorno' }}.</p>
      <button v-if="hiddenRows || (showAll && phone && rows.length > ROW_LIMIT + 1)" type="button" class="dv__more" @click="showAll = !showAll">
        {{ showAll ? 'Mostra meno' : `Mostra altri ${hiddenRows}` }}
        <UiIcon name="chevron" :size="14" :class="{ up: showAll }" />
      </button>

      <div v-if="dayHabits.length" class="hbx" :class="{ 'hbx--open': habitsOpen }">
        <button type="button" class="hbx__toggle" :aria-expanded="habitsOpen" aria-controls="dv-habits" @click="habitsOpen = !habitsOpen">
          <span class="hbx__icon" aria-hidden="true">🔁</span>
          <span class="hbx__label">Abitudini</span>
          <span class="hbx__dots" aria-hidden="true">
            <i v-for="h in dayHabits" :key="h.id" :class="{ on: habits.isDone(h.id, date) }" :style="{ '--c': `var(${h.color})` }" />
          </span>
          <span class="hbx__count num">{{ habitsDone }}/{{ dayHabits.length }}</span>
          <UiIcon name="chevron" :size="15" class="hbx__chev" />
        </button>
        <ul v-show="habitsOpen" id="dv-habits" class="hb">
          <li v-for="h in dayHabits" :key="h.id">
            <button type="button" class="hb__btn" :class="{ on: habits.isDone(h.id, date) }" :aria-pressed="habits.isDone(h.id, date)" :style="{ '--c': `var(${h.color})` }" @click="habits.toggle(h.id, date)">
              <span aria-hidden="true">{{ h.emoji }}</span>
              <span class="hb__name">{{ h.name }}</span>
              <small v-if="periodLabel(h, habits.doneSet(h.id), date)" class="muted">{{ periodLabel(h, habits.doneSet(h.id), date) }}</small>
              <UiIcon v-if="habits.isDone(h.id, date)" name="check" :size="14" class="hb__tick" />
            </button>
          </li>
        </ul>
      </div>
    </section>

    <div ref="sentinel" class="dv__sentinel" aria-hidden="true" />
    <div class="dv__bar" :class="{ 'dv__bar--stuck': stuck }">
      <UiPeriodNav :label="fmtLongDay(date)" :is-current="isToday" :swipe="false" @prev="date = addDaysTo(date, -1)" @next="date = addDaysTo(date, 1)" @current="date = agenda.today" />
      <nav class="dv__progress" aria-label="Sezioni della giornata">
        <button v-for="s in SECTIONS" :key="s.id" type="button" class="dv__step" :class="{ on: filled.has(s.id) }" :title="`${s.label}${filled.has(s.id) ? ' · compilato' : ''}`" :aria-label="`${s.label}${filled.has(s.id) ? ', compilato' : ''}`" @click="steps.show(s.id)">
          <span aria-hidden="true">{{ s.emoji }}</span>
        </button>
        <span class="dv__count num small">{{ filled.size }}/{{ SECTIONS.length }}</span>
        <template v-if="phone">
          <span class="dv__sep" aria-hidden="true" />
          <button
            type="button"
            class="dv__step dv__quest"
            :class="{ all: questsDone === quests.length }"
            aria-haspopup="dialog"
            :aria-label="`Missioni del giorno: ${questsDone} su ${quests.length} completate`"
            title="Missioni del giorno"
            @click="questsOpen = true"
          >
            <span aria-hidden="true">🎯</span>
            <span class="dv__qbadge num" aria-hidden="true">{{ questsDone }}/{{ quests.length }}</span>
          </button>
        </template>
      </nav>
      <span class="muted small dv__saved" aria-live="polite">{{ savedAt ? 'Salvato' : '' }}</span>
    </div>

    <div ref="layoutEl" class="dv__layout">
      <!-- Missioni e prossimi giorni (sul telefono le missioni sono nel pannello del 🎯) -->
      <div class="dv__plan stack">
        <QuestsPanel v-if="!phone" :date="date" />

        <section v-if="isToday && week.length" class="panel">
          <div class="panel__head">
            <h2 class="panel__title"><UiIcon name="calendar" /> Prossimi 7 giorni</h2>
            <RouterLink :to="{ name: 'agenda-tasks', query: { period: 'week' } }" class="small">Tutta la settimana</RouterLink>
          </div>
          <ul class="list"><OccurrenceRow v-for="o in week" :key="o.commitment.id + o.date" :occurrence="o" compact /></ul>
        </section>
      </div>

      <!-- Check-in psicofisico -->
      <div class="dv__check stack">
        <SleepSection id="sec-sleep" v-model="draft.sleep" />
        <WorkoutSection id="sec-workouts" v-model="draft.workouts" v-model:weight="draft.weight" v-model:steps="draft.steps" :last-weight="lastWeight" />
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

    <UiDialog v-if="phone" :open="questsOpen" title="🎯 Missioni del giorno" @close="questsOpen = false">
      <QuestsPanel :date="date" bare />
    </UiDialog>
  </div>
</template>

<style scoped>
.dv { display: flex; flex-direction: column; gap: var(--space-4); }
.dv__sentinel { height: 0; margin-bottom: calc(-1 * var(--space-4)); }
.dv__bar { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.dv__progress { display: inline-flex; align-items: center; gap: 4px; background: var(--surface); border-radius: 999px; padding: 4px 10px 4px 4px; }
.dv__step {
  position: relative; width: 34px; height: 34px; border-radius: 50%; border: 0; background: var(--surface-2); cursor: pointer; font-size: 1rem;
  display: grid; place-items: center; filter: grayscale(1); opacity: 0.55; transition: filter 0.15s, opacity 0.15s, background 0.15s, transform 0.15s var(--ease-out);
  -webkit-tap-highlight-color: transparent;
}
.dv__step.on { filter: none; opacity: 1; background: var(--positive-soft); }
.dv__step:hover { opacity: 1; }
.dv__step:active { transform: scale(0.9); }
.dv__step:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.dv__count { margin-left: 6px; color: var(--text-secondary); }
.dv__saved { margin-left: auto; }
/* 🎯: sempre a colori, con il conteggio delle missioni fatte. */
.dv__sep { width: 1px; height: 22px; margin: 0 3px; background: var(--border); flex: none; }
.dv__quest { filter: none; opacity: 1; background: color-mix(in srgb, var(--series-6) 26%, var(--surface)); }
.dv__quest.all { background: var(--positive-soft); }
.dv__qbadge {
  position: absolute; right: -5px; top: -5px; min-width: 22px; height: 16px; padding: 0 4px; border-radius: 999px;
  display: grid; place-items: center; font-size: 0.62rem; font-weight: 700; line-height: 1;
  background: var(--ink); color: var(--brand); box-shadow: 0 0 0 2px var(--page);
}
.dv__quest.all .dv__qbadge { background: var(--positive); color: #fff; }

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

/* ---- Impegni ---- */
.dv__head { margin-bottom: 8px; }
.list { list-style: none; margin: 0; padding: 0; }
.dv__sub { font-size: 0.85rem; font-weight: 600; margin: 4px 0 2px; display: flex; align-items: center; gap: 6px; }
.dv__sub--alert { color: var(--negative); }
.dv__overdue { margin-bottom: 10px; padding-bottom: 6px; border-bottom: 1px dashed var(--border-strong); }
.dv__empty { padding: 4px 0; }
.dv__more {
  display: flex; align-items: center; justify-content: center; gap: 4px; width: 100%; margin-top: 6px; padding: 8px; border: 0; border-radius: 12px;
  background: var(--surface-2); color: var(--text-secondary); font: inherit; font-size: 0.82rem; font-weight: 500; cursor: pointer;
}
.dv__more:hover { color: var(--text-primary); }
.dv__more .up { transform: rotate(180deg); }

/* ---- Abitudini: riga chiusa con l'avanzamento, chip piccole da aperta ---- */
.hbx { margin-top: 12px; border-top: 1px solid var(--border); padding-top: 10px; }
.hbx__toggle {
  width: 100%; display: flex; align-items: center; gap: 8px; padding: 6px 8px; border: 0; border-radius: 12px; background: var(--surface-2);
  font: inherit; font-size: 0.86rem; color: inherit; text-align: left; cursor: pointer; -webkit-tap-highlight-color: transparent;
}
.hbx__toggle:hover { background: color-mix(in srgb, var(--border) 50%, var(--surface-2)); }
.hbx__toggle:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.hbx__icon { font-size: 0.95rem; }
.hbx__label { font-weight: 550; }
.hbx__dots { flex: 1; min-width: 0; display: flex; gap: 3px; overflow: hidden; }
.hbx__dots i { width: 8px; height: 8px; border-radius: 50%; flex: none; background: color-mix(in srgb, var(--c) 22%, var(--surface)); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--c) 45%, transparent); }
.hbx__dots i.on { background: var(--c); box-shadow: none; }
.hbx__count { font-size: 0.8rem; color: var(--text-secondary); }
.hbx__chev { color: var(--text-muted); flex: none; transition: transform 0.2s var(--ease-out); }
.hbx--open .hbx__chev { transform: rotate(180deg); }
.hb { list-style: none; margin: 8px 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; animation: fade-in var(--dur) ease-out; }
.hb__btn {
  display: inline-flex; align-items: center; gap: 6px; max-width: 100%; padding: 5px 11px 5px 9px; border-radius: 999px; cursor: pointer; text-align: left;
  border: 1px solid var(--border); background: var(--surface); font: inherit; font-size: 0.82rem; color: var(--text-secondary);
}
.hb__btn:hover { background: var(--surface-2); }
.hb__btn.on { background: color-mix(in srgb, var(--c) 14%, var(--surface)); border-color: color-mix(in srgb, var(--c) 45%, transparent); color: var(--text-primary); }
.hb__name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hb__btn small { white-space: nowrap; font-size: 0.72rem; }
.hb__tick { color: var(--positive); flex: none; }

@media (max-width: 1000px) {
  .dv__layout { grid-template-columns: minmax(0, 1fr); grid-template-areas: 'plan' 'check' 'journal'; grid-template-rows: none; }
  .dv__saved { margin-left: 0; }
}

/* ---- Telefono ---- */
@media (max-width: 640px) {
  .dv { gap: 12px; }
  .dv__sentinel { margin-bottom: -12px; }
  .dv__top { padding: 14px 14px 12px; }
  .dv__top .panel__title { font-size: 1rem; gap: 8px; }
  .dv__add { gap: 0; }

  /* Giorno e sezioni fissi in alto, centrati. */
  .dv__bar {
    position: sticky; top: env(safe-area-inset-top, 0px); z-index: 20;
    flex-direction: column; flex-wrap: nowrap; gap: 6px;
    margin: 0 -16px; padding: 6px 16px 10px; background: var(--page);
    transition: box-shadow 0.2s ease;
  }
  /* Quando è agganciata, copre anche la fascia sotto la tacca. */
  .dv__bar::before { content: ''; position: absolute; left: 0; right: 0; bottom: 100%; height: env(safe-area-inset-top, 0px); background: var(--page); opacity: 0; }
  .dv__bar--stuck::before { opacity: 1; }
  .dv__bar--stuck { box-shadow: 0 10px 14px -12px rgba(23, 34, 32, 0.28); }
  .dv__bar :deep(.pn) { align-self: center; }
  .dv__progress { align-self: center; gap: 3px; padding: 4px; }
  .dv__step { width: clamp(28px, 8.6vw, 34px); height: clamp(28px, 8.6vw, 34px); font-size: 0.95rem; }
  .dv__count { display: none; }
  /* «Salvato» resta per i lettori di schermo; a vista lo dice il pannello di ogni sezione. */
  .dv__saved { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

  /* Ordine: sezioni, diario, poi i prossimi giorni. Le sezioni sono piccole card in colonna. */
  .dv__layout { grid-template-areas: 'check' 'journal' 'plan'; row-gap: 8px; }
  .dv__check { gap: 8px; }
  .dv__plan { margin-top: 4px; }
}
@media (prefers-reduced-motion: reduce) {
  .dv__step, .hbx__chev, .dv__bar { transition: none; }
}
</style>
