<script setup lang="ts">
/**
 * Pagina del giorno: in cima la data con le sezioni, poi il diario (aperto se ancora da scrivere), gli impegni (task, eventi,
 * abitudini), le missioni e il check-in dello stato psicofisico (sonno, allenamento, brain, cura di sé, solidarietà, alimentazione).
 * Sul telefono: barra del giorno fissa in alto con il pulsante degli impegni (in un pannello dal basso), le sezioni e 🎯 per
 * le missioni; il diario resta nella pagina; le altre sezioni sono card, due per riga, che si aprono in un pannello.
 * Si può scorrere ai giorni precedenti per completarli; il giorno è anche nell'indirizzo (?giorno=aaaa-mm-gg).
 * Con il dito, uno swipe sulla giornata porta al giorno dopo (a sinistra) o a quello prima (a destra); da tastiera ← → (o K J),
 * e T per tornare a oggi. «+ Aggiungi», il «+» della barra mobile e N creano task ed eventi nel giorno mostrato (useAgendaFocusDay).
 * Le notifiche aprono una sezione con ?sezione=… (es. «food» per l'acqua, «impegni» per i task): vedi notifications/domain/links.ts.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import UiIcon from '@/core/ui/UiIcon.vue'
import UiPeriodNav from '@/core/ui/UiPeriodNav.vue'
import UiAlert from '@/core/ui/UiAlert.vue'
import UiDialog from '@/core/ui/UiDialog.vue'
import { usePeriodSwipe } from '@/core/gestures/swipe'
import { prefersReducedMotion } from '@/core/gestures/motion'
import { OPEN_COMMITMENTS, SECTION_PARAM } from '@/modules/notifications/domain/links'
import { useOpenFromQuery } from '@/core/ui/primaryAction'
import { usePeriodShortcuts } from '@/core/ui/shortcuts'
import { addDaysTo, fmtLongDay, type IsoDay } from '@/core/utils/dates'
import OccurrenceRow from '../components/OccurrenceRow.vue'
import DayCommitments from '../components/DayCommitments.vue'
import SleepSection from '../components/day/SleepSection.vue'
import WorkoutSection from '../components/day/WorkoutSection.vue'
import FoodSection from '../components/day/FoodSection.vue'
import BrainSection from '../components/day/BrainSection.vue'
import CareSection from '../components/day/CareSection.vue'
import SolidaritySection from '../components/day/SolidaritySection.vue'
import JournalSection from '../components/day/JournalSection.vue'
import QuestsPanel from '../components/game/QuestsPanel.vue'
import '../components/day/day.css'
import { SECTIONS, careHas, daysSinceLast, filledSections, recentValues, type SectionId } from '../domain/daylog'
import { useAgendaStore } from '../store/agendaStore'
import { useDayStore } from '../store/dayStore'
import { useGameStore } from '../store/gameStore'
import { useDayDraft } from '../composables/useDayDraft'
import { provideDaySteps } from '../composables/useDaySteps'
import { useDayAgenda } from '../composables/useDayAgenda'
import { useAgendaFocusDay } from '../composables/useAgendaAdd'

const agenda = useAgendaStore()
const days = useDayStore()
const game = useGameStore()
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
const day = useDayAgenda(date)
const week = computed(() => (isToday.value ? agenda.occurrences(addDaysTo(date.value, 1), addDaysTo(date.value, 7)).filter((o) => !o.projected && o.date > date.value) : []))
/** In ritardo: contano solo guardando oggi. */
const overdue = computed(() => (isToday.value ? agenda.overdue.length : 0))
const agendaLabel = computed(() => {
  const parts = [`${day.count.value} ${day.count.value === 1 ? 'impegno' : 'impegni'}`]
  if (day.tasks.value.length) parts.push(`${day.tasksOpen.value} task da fare`)
  if (overdue.value) parts.push(`${overdue.value} in ritardo`)
  return `Impegni del giorno: ${parts.join(', ')}`
})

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

/** Su una colonna sola le sezioni si compilano a passi, una aperta alla volta (vedi useDaySteps); il diario resta nella pagina. */
const steps = provideDaySteps(date, filled, { inline: ['journal'], sheetOrder: ['journal', 'sleep', 'workouts', 'brain', 'care', 'solidarity', 'food'] })
/** Telefono: stessa soglia dei pannelli dal basso. */
const phone = steps.sheet

// ---- Pannelli dal basso del telefono: impegni e missioni ------------------------------
const commitmentsOpen = ref(false)
watch(phone, (p) => !p && (commitmentsOpen.value = false))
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
  steps.show('journal')
  await nextTick()
  journalRef.value?.focusText()
}
/** «Diario e benessere» del menu «Aggiungi» porta qui con ?nuovo: si apre il diario, pronto per scrivere. */
useOpenFromQuery(() => void writeJournal())
useAgendaFocusDay(() => date.value)
usePeriodShortcuts({ unit: 'Giorno', prev: () => (date.value = addDaysTo(date.value, -1)), next: () => (date.value = addDaysTo(date.value, 1)), current: () => (date.value = agenda.today) })

// ---- Aperta da una notifica: ?sezione=food apre quella sezione, ?sezione=impegni gli impegni del giorno ----
const sectionIds = new Set<string>(SECTIONS.map((s) => s.id))
async function openFromLink() {
  const target = route.query[SECTION_PARAM]
  if (typeof target !== 'string') return
  const rest = { ...route.query }
  delete rest[SECTION_PARAM]
  await router.replace({ query: rest })
  // Dopo l'eventuale cambio di giorno, che richiude le sezioni.
  await nextTick()
  questsOpen.value = false
  if (target === OPEN_COMMITMENTS) {
    steps.close()
    if (phone.value) commitmentsOpen.value = true
    else document.getElementById('sec-agenda')?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' })
  } else if (sectionIds.has(target)) {
    commitmentsOpen.value = false
    steps.show(target as SectionId)
  }
}
onMounted(() => void openFromLink())
watch(() => route.query[SECTION_PARAM], (v) => v !== undefined && void openFromLink(), { flush: 'post' })
</script>

<template>
  <div ref="rootEl" class="dv">
    <UiAlert v-if="days.saveFailed" tone="critical" title="Salvataggio non riuscito">Il browser non permette di salvare i dati: le ultime modifiche andranno perse alla chiusura.</UiAlert>

    <!-- Telefono: il pulsante degli impegni va nell'intestazione dell'agenda, accanto al titolo. `defer`: l'intestazione
         è del layout, che entra nella pagina solo dopo questa vista; senza, il Teleport non la trova e ogni aggiornamento
         della vista si rompe (anche il cambio di giorno). -->
    <Teleport v-if="phone" defer to=".ph__actions">
      <button
        type="button"
        class="dv__agenda"
        :class="{ 'dv__agenda--late': overdue }"
        aria-haspopup="dialog"
        :aria-label="agendaLabel"
        :title="agendaLabel"
        @click="commitmentsOpen = true"
      >
        <UiIcon name="checkCircle" :size="18" />
        <span class="num" aria-hidden="true">{{ day.tasks.value.length ? `${day.tasks.value.length - day.tasksOpen.value}/${day.tasks.value.length}` : day.count.value }}</span>
        <i v-if="overdue" class="dv__late" aria-hidden="true" />
      </button>
    </Teleport>

    <div ref="sentinel" class="dv__sentinel" aria-hidden="true" />
    <div class="dv__bar" :class="{ 'dv__bar--stuck': stuck }">
      <div class="dv__day">
        <UiPeriodNav :label="fmtLongDay(date)" :is-current="isToday" :swipe="false" @prev="date = addDaysTo(date, -1)" @next="date = addDaysTo(date, 1)" @current="date = agenda.today" />
      </div>
      <nav class="dv__progress" aria-label="Sezioni della giornata">
        <button v-for="s in steps.order.value" :key="s.id" type="button" class="dv__step" :class="{ on: filled.has(s.id) }" :title="`${s.label}${filled.has(s.id) ? ' · compilato' : ''}`" :aria-label="`${s.label}${filled.has(s.id) ? ', compilato' : ''}`" @click="steps.show(s.id)">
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
      <!-- Diario: in cima, aperto se ancora da scrivere -->
      <div class="dv__journal">
        <JournalSection id="sec-journal" ref="journalRef" v-model="draft" :all-tags="days.allTags" />
      </div>

      <!-- Impegni (sul telefono sono nel pannello del pulsante accanto al giorno) -->
      <div v-if="!phone" id="sec-agenda" class="dv__agendapanel">
        <DayCommitments :date="date" :day="day" />
      </div>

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

      <!-- Check-in psicofisico (sul telefono card affiancate, l'alimentazione in fondo) -->
      <div class="dv__check stack">
        <SleepSection id="sec-sleep" v-model="draft.sleep" />
        <WorkoutSection id="sec-workouts" v-model="draft.workouts" v-model:weight="draft.weight" v-model:steps="draft.steps" :last-weight="lastWeight" />
        <FoodSection id="sec-food" v-model="draft.food" />
        <BrainSection id="sec-brain" v-model="draft.brain" :recent-titles="recentTitles" />
        <CareSection id="sec-care" v-model="draft.care" :days-since="careDaysSince" />
        <SolidaritySection id="sec-solidarity" v-model="draft.solidarity" />
      </div>
    </div>

    <template v-if="phone">
      <UiDialog :open="commitmentsOpen" :title="`Impegni · ${fmtLongDay(date)}`" @close="commitmentsOpen = false">
        <DayCommitments :date="date" :day="day" bare />
      </UiDialog>
      <UiDialog :open="questsOpen" title="🎯 Missioni del giorno" @close="questsOpen = false">
        <QuestsPanel :date="date" bare />
      </UiDialog>
    </template>
  </div>
</template>

<style scoped>
.dv { display: flex; flex-direction: column; gap: var(--space-4); }
.dv__sentinel { height: 0; margin-bottom: calc(-1 * var(--space-4)); }
.dv__bar { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.dv__day { display: flex; align-items: center; gap: 8px; min-width: 0; }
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

/* Pulsante degli impegni nell'intestazione (telefono). */
.dv__agenda {
  position: relative; flex: none; display: inline-flex; align-items: center; gap: 6px; height: 44px; padding: 0 14px 0 12px; border: 0; border-radius: 999px;
  background: var(--ink); color: var(--brand); font: inherit; font-size: 0.85rem; font-weight: 600; cursor: pointer;
  -webkit-tap-highlight-color: transparent; transition: transform 0.15s var(--ease-out);
}
.dv__agenda:active { transform: scale(0.94); }
.dv__agenda:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.dv__late { position: absolute; top: 2px; right: 2px; width: 10px; height: 10px; border-radius: 50%; background: var(--negative); box-shadow: 0 0 0 2px var(--page); }

.dv__layout {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
  grid-template-areas: 'journal check' 'agenda check' 'plan check';
  grid-template-rows: auto auto 1fr;
  gap: var(--space-4);
  align-items: start;
}
.dv__journal { grid-area: journal; }
.dv__agendapanel { grid-area: agenda; }
.dv__plan { grid-area: plan; }
.dv__check { grid-area: check; }
.dv__check > :deep(section), .dv__journal > :deep(section), .dv__agendapanel { scroll-margin-top: 80px; }
.list { list-style: none; margin: 0; padding: 0; }

@media (max-width: 1000px) {
  .dv__layout { grid-template-columns: minmax(0, 1fr); grid-template-areas: 'journal' 'agenda' 'check' 'plan'; grid-template-rows: none; }
  .dv__saved { margin-left: 0; }
}

/* ---- Telefono ---- */
@media (max-width: 640px) {
  .dv { gap: 12px; }
  .dv__sentinel { margin-bottom: -12px; }

  /* Giorno (con gli impegni accanto) e sezioni fissi in alto, centrati. */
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
  .dv__day { align-self: stretch; justify-content: center; }
  .dv__day :deep(.pn) { min-width: 0; }
  .dv__progress { align-self: center; gap: 3px; padding: 4px; }
  .dv__step { width: clamp(28px, 8.6vw, 34px); height: clamp(28px, 8.6vw, 34px); font-size: 0.95rem; }
  .dv__count { display: none; }
  /* «Salvato» resta per i lettori di schermo; a vista lo dice il pannello di ogni sezione. */
  .dv__saved { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

  /* Ordine: diario, sezioni (card due per riga, l'alimentazione in fondo), poi i prossimi giorni. */
  .dv__layout { grid-template-areas: 'journal' 'check' 'plan'; row-gap: 10px; }
  .dv__check { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .dv__check > :deep(#sec-food) { order: 1; }
  .dv__plan { margin-top: 4px; }
}
@media (prefers-reduced-motion: reduce) {
  .dv__step, .dv__bar, .dv__agenda { transition: none; }
}
</style>
