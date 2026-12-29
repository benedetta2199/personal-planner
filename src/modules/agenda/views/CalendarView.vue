<script setup lang="ts">
/**
 * Calendario mensile: task, eventi (barre che attraversano i giorni), eventi degli altri calendari Google (sola lettura),
 * tappe degli obiettivi e dettaglio del giorno scelto.
 * Con il dito: swipe sul mese per il mese dopo/prima, sul giorno scelto per il giorno dopo/prima.
 * Tasto destro (o pressione prolungata) su un giorno: nuovo task o evento in quella data; su un impegno: le sue azioni.
 * Da tastiera: frecce nella griglia per i giorni, ← → (o K J) fuori dalla griglia per i mesi, T per tornare a oggi.
 * «+ Aggiungi», il «+» della barra mobile e N creano nel giorno scelto (vedi useAgendaFocusDay).
 */
import { computed, ref } from 'vue'
import { usePeriodSwipe } from '@/core/gestures/swipe'
import UiIcon from '@/core/ui/UiIcon.vue'
import {
  addDaysTo,
  addMonthsTo,
  fmtLongDay,
  fmtMonthYear,
  isoWeekday,
  monthGrid,
  relativeDays,
  startOfMonth,
  WEEKDAY_SHORT,
  type IsoDay,
} from '@/core/utils/dates'
import { vContextMenu } from '@/core/ui/contextMenu'
import { usePeriodShortcuts } from '@/core/ui/shortcuts'
import OccurrenceRow from '../components/OccurrenceRow.vue'
import GoogleEventRow from '../components/GoogleEventRow.vue'
import { categoryOf, CATEGORIES, NO_CATEGORY } from '../domain/catalog'
import { isEvent, type Occurrence } from '../domain/recurrence'
import { fmtDuration, MOODS, sleepMinutes } from '../domain/daylog'
import { useAgendaStore } from '../store/agendaStore'
import { useDayStore } from '../store/dayStore'
import { useGameStore } from '../store/gameStore'
import { useGoogleStore } from '../store/googleStore'
import { useAgendaFocusDay } from '../composables/useAgendaAdd'
import { useAgendaMenus } from '../composables/useAgendaMenus'
import { useGoalsStore } from '@/modules/goals/store'
import { areaOf } from '@/modules/goals/domain'

const store = useAgendaStore()
const goals = useGoalsStore()
const days = useDayStore()
const game = useGameStore()
const google = useGoogleStore()

const month = ref(startOfMonth(store.today))
const selected = ref<IsoDay>(store.today)
const weeks = computed(() => monthGrid(month.value))
const range = computed<[IsoDay, IsoDay]>(() => [weeks.value[0][0], weeks.value[5][6]])
const inMonth = (d: IsoDay) => d.slice(0, 7) === month.value.slice(0, 7)

/** Occorrenze per giorno: gli eventi su più giorni compaiono in ognuno dei loro giorni (prima gli eventi). */
const byDay = computed(() => {
  const map = new Map<IsoDay, Occurrence[]>()
  const [lo, hi] = range.value
  for (const o of store.occurrences(lo, hi)) {
    const last = o.end < hi ? o.end : hi
    for (let d = o.date < lo ? lo : o.date; d <= last; d = addDaysTo(d, 1)) {
      if (!map.has(d)) map.set(d, [])
      map.get(d)!.push(o)
    }
  }
  for (const list of map.values()) list.sort((a, b) => Number(isEvent(b.commitment)) - Number(isEvent(a.commitment)))
  return map
})
const goalByDay = computed(() => {
  const map = new Map<IsoDay, ReturnType<typeof goals.datedItems>>()
  for (const i of goals.datedItems(...range.value)) {
    if (!map.has(i.date)) map.set(i.date, [])
    map.get(i.date)!.push(i)
  }
  return map
})
/** Eventi Google per giorno, letti per tutta la griglia del mese. */
google.useRange(range)
const googleByDay = computed(() => {
  const map = new Map<IsoDay, ReturnType<typeof google.eventsOn>>()
  for (const d of weeks.value.flat()) {
    const list = google.eventsOn(d)
    if (list.length) map.set(d, list)
  }
  return map
})
const countOf = (d: IsoDay) => (byDay.value.get(d)?.length ?? 0) + (googleByDay.value.get(d)?.length ?? 0) + (goalByDay.value.get(d)?.length ?? 0)
/** Posti rimasti nella casella dopo gli impegni (gli eventi Google vengono dopo, poi le tappe). */
const googleChips = (d: IsoDay) => (googleByDay.value.get(d) ?? []).slice(0, Math.max(0, MAX_CHIPS - (byDay.value.get(d)?.length ?? 0)))
const goalChips = (d: IsoDay) => (goalByDay.value.get(d) ?? []).slice(0, Math.max(0, MAX_CHIPS - (byDay.value.get(d)?.length ?? 0) - (googleByDay.value.get(d)?.length ?? 0)))

/** L'evento era già in corso il giorno prima / prosegue il giorno dopo (la barra si unisce alla casella vicina, ma non tra una settimana e l'altra). */
const joinsLeft = (o: Occurrence, d: IsoDay) => o.date < d && isoWeekday(d) !== 1
const joinsRight = (o: Occurrence, d: IsoDay) => o.end > d && isoWeekday(d) !== 7
/** Il titolo di un evento lungo si ripete solo al primo giorno e a inizio settimana. */
const showTitle = (o: Occurrence, d: IsoDay) => !joinsLeft(o, d)

/** Riepilogo del mese mostrato. */
const summary = computed(() => {
  const ids = new Set<string>()
  let tasks = 0
  let done = 0
  for (const [d, list] of byDay.value) {
    if (!inMonth(d)) continue
    for (const o of list) {
      if (isEvent(o.commitment)) ids.add(o.commitment.id + o.date)
      else {
        tasks++
        if (o.status === 'done') done++
      }
    }
  }
  const goalsCount = [...goalByDay.value].filter(([d]) => inMonth(d)).reduce((n, [, l]) => n + l.length, 0)
  return { tasks, done, events: ids.size, goals: goalsCount }
})

function shift(n: number) {
  month.value = addMonthsTo(month.value, n)
}
function goToday() {
  month.value = startOfMonth(store.today)
  selected.value = store.today
}
function pick(d: IsoDay) {
  selected.value = d
  if (!inMonth(d)) month.value = startOfMonth(d)
}
/** Swipe sul calendario: mese successivo (a sinistra) o precedente (a destra). */
const mainEl = ref<HTMLElement | null>(null)
const gridEl = ref<HTMLElement | null>(null)
usePeriodSwipe(mainEl, gridEl, { prev: () => shift(-1), next: () => shift(1) })
/** Swipe sul giorno scelto: giorno successivo (a sinistra) o precedente (a destra); il mese segue se serve. */
const detailEl = ref<HTMLElement | null>(null)
const detailBody = ref<HTMLElement | null>(null)
usePeriodSwipe(detailEl, detailBody, { prev: () => pick(addDaysTo(selected.value, -1)), next: () => pick(addDaysTo(selected.value, 1)) })

/** Frecce della tastiera per muoversi tra i giorni. */
function onKey(e: KeyboardEvent) {
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key]
  if (!step) return
  e.preventDefault()
  pick(addDaysTo(selected.value, step))
  requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-day="${selected.value}"]`)?.focus())
}

useAgendaFocusDay(() => selected.value)
usePeriodShortcuts({ unit: 'Mese', prev: () => shift(-1), next: () => shift(1), current: goToday })

/** Menu contestuali: il giorno toccato diventa anche quello scelto, così si vede a cosa si riferisce. */
const { dayMenu, occurrenceMenu, googleMenu } = useAgendaMenus()
function cellMenu(d: IsoDay) {
  pick(d)
  return dayMenu(d)
}

// ---- Giorno scelto -----------------------------------------------------------------
const dayItems = computed(() => byDay.value.get(selected.value) ?? [])
const dayEvents = computed(() => dayItems.value.filter((o) => isEvent(o.commitment)))
const dayTasks = computed(() => dayItems.value.filter((o) => !isEvent(o.commitment)))
const dayGoals = computed(() => goalByDay.value.get(selected.value) ?? [])
const dayGoogle = computed(() => googleByDay.value.get(selected.value) ?? [])
const page = computed(() => days.get(selected.value))
const pageBits = computed(() => {
  const e = page.value
  const score = game.dayScore(selected.value)
  const bits: string[] = []
  if (e?.mood) bits.push(`${MOODS[e.mood - 1].emoji} ${MOODS[e.mood - 1].label}`)
  const sleep = e ? sleepMinutes(e.sleep) : null
  if (sleep !== null) bits.push(`😴 ${fmtDuration(sleep)}`)
  if (score.xp.total) bits.push(`⭐ +${score.xp.total} XP`)
  return bits
})
const selRelative = computed(() => relativeDays(selected.value, store.today))

const usedCategories = computed(() => [...CATEGORIES, NO_CATEGORY].filter((c) => store.state.commitments.some((x) => categoryOf(x.category).id === c.id)))
const MAX_CHIPS = 3
</script>

<template>
  <div class="cal">
    <div class="cal__layout">
      <section ref="mainEl" class="panel cal__main">
        <header class="cal__head">
          <div class="cal__title">
            <h2>{{ fmtMonthYear(month) }}</h2>
            <p class="muted small">
              <strong class="num">{{ summary.tasks }}</strong> task<template v-if="summary.tasks"> ({{ summary.done }} fatti)</template> ·
              <strong class="num">{{ summary.events }}</strong> eventi<template v-if="summary.goals"> · <strong class="num">{{ summary.goals }}</strong> tappe obiettivi</template>
            </p>
          </div>
          <div class="cal__nav" role="group" aria-label="Mese">
            <button type="button" class="cal__navbtn" aria-label="Mese precedente" @click="shift(-1)"><UiIcon name="chevronLeft" :size="18" /></button>
            <button type="button" class="cal__today" :disabled="month === startOfMonth(store.today) && selected === store.today" @click="goToday">Oggi</button>
            <button type="button" class="cal__navbtn" aria-label="Mese successivo" @click="shift(1)"><UiIcon name="chevronRight" :size="18" /></button>
          </div>
        </header>

        <div ref="gridEl" class="cal__grid" role="grid" :aria-label="fmtMonthYear(month)" @keydown="onKey">
          <div v-for="(d, i) in WEEKDAY_SHORT" :key="d" class="cal__wd" :class="{ we: i >= 5 }" role="columnheader">{{ d }}</div>
          <template v-for="w in weeks" :key="w[0]">
            <button
              v-for="d in w"
              :key="d"
              type="button"
              role="gridcell"
              class="cal__day"
              :data-day="d"
              :tabindex="d === selected ? 0 : -1"
              :class="{ out: !inMonth(d), today: d === store.today, sel: d === selected, we: isoWeekday(d) >= 6, past: d < store.today }"
              :aria-selected="d === selected"
              :aria-label="`${fmtLongDay(d)}: ${countOf(d)} elementi`"
              v-context-menu="() => cellMenu(d)"
              @click="pick(d)"
            >
              <span class="cal__top">
                <span class="cal__num num">{{ Number(d.slice(8)) }}</span>
                <span v-if="days.get(d)?.mood" class="cal__mood" aria-hidden="true">{{ MOODS[days.get(d)!.mood! - 1].emoji }}</span>
              </span>
              <span class="cal__chips">
                <span
                  v-for="o in (byDay.get(d) ?? []).slice(0, MAX_CHIPS)"
                  :key="o.commitment.id + o.date"
                  v-context-menu="() => occurrenceMenu(o)"
                  class="cal__chip"
                  :class="[
                    `st-${o.status}`,
                    {
                      proj: o.projected,
                      'cal__chip--event': isEvent(o.commitment),
                      'join-l': isEvent(o.commitment) && joinsLeft(o, d),
                      'join-r': isEvent(o.commitment) && joinsRight(o, d),
                    },
                  ]"
                  :style="{ '--c': `var(${categoryOf(o.commitment.category).color})` }"
                  :title="o.commitment.title"
                >
                  <span v-if="!isEvent(o.commitment)" class="cal__dot" aria-hidden="true" />
                  <span class="cal__txt">{{ isEvent(o.commitment) && !showTitle(o, d) ? ' ' : o.commitment.title }}</span>
                </span>
                <span v-for="g in googleChips(d)" :key="g.id" v-context-menu="() => googleMenu(g, d)" class="cal__chip cal__chip--google" :class="{ 'join-l': g.start < d && isoWeekday(d) !== 1, 'join-r': g.end > d && isoWeekday(d) !== 7 }" :style="{ '--c': g.color }" :title="`${g.time ? `${g.time} ` : ''}${g.title} · ${g.calendar}`">
                  <span class="cal__txt">{{ g.start < d && isoWeekday(d) !== 1 ? ' ' : g.time ? `${g.time} ${g.title}` : g.title }}</span>
                </span>
                <span v-for="g in goalChips(d)" :key="g.goal.id + g.title" class="cal__chip cal__chip--goal" :class="{ 'st-done': g.done }" :title="g.title">
                  <span aria-hidden="true">🏁</span><span class="cal__txt">{{ g.title }}</span>
                </span>
                <span v-if="countOf(d) > MAX_CHIPS" class="cal__more">+{{ countOf(d) - MAX_CHIPS }} altri</span>
              </span>
              <span class="cal__dots" aria-hidden="true">
                <span v-for="o in (byDay.get(d) ?? []).slice(0, 4)" :key="o.commitment.id + o.date" :class="[`st-${o.status}`, { evt: isEvent(o.commitment) }]" :style="{ background: `var(${categoryOf(o.commitment.category).color})` }" />
                <span v-for="g in (googleByDay.get(d) ?? []).slice(0, Math.max(0, 4 - (byDay.get(d)?.length ?? 0)))" :key="g.id" class="evt" :style="{ background: g.color }" />
                <span v-if="goalByDay.get(d)?.length" class="goal" />
              </span>
            </button>
          </template>
        </div>

        <ul v-if="usedCategories.length" class="cal__legend" aria-label="Legenda categorie">
          <li v-for="c in usedCategories" :key="c.id"><span :style="{ background: `var(${c.color})` }" />{{ c.label }}</li>
          <li class="cal__legend-key"><span class="k-task" />task</li>
          <li class="cal__legend-key"><span class="k-event" />evento</li>
        </ul>
      </section>

      <aside ref="detailEl" v-context-menu="() => dayMenu(selected)" class="panel cal__detail" aria-live="polite">
        <div ref="detailBody" class="cd__body">
          <header class="cd__head">
            <div class="cd__date" :class="{ today: selected === store.today }">
              <span class="cd__num num">{{ Number(selected.slice(8)) }}</span>
              <div>
                <strong>{{ fmtLongDay(selected).split(' ')[0] }}</strong>
                <span class="muted small">{{ fmtLongDay(selected).split(' ').slice(1).join(' ') }} · {{ selRelative }}</span>
              </div>
            </div>
          </header>

          <RouterLink :to="{ name: 'agenda-today', query: selected === store.today ? {} : { giorno: selected } }" class="cd__page">
            <span class="cd__page-ico" aria-hidden="true">📓</span>
            <span class="cd__page-txt">
              <strong>{{ page ? 'Apri la giornata' : selected <= store.today ? 'Compila la giornata' : 'Prepara la giornata' }}</strong>
              <span class="small muted">{{ pageBits.length ? pageBits.join(' · ') : 'Diario, sonno, allenamento, benessere' }}</span>
            </span>
            <UiIcon name="chevronRight" :size="18" />
          </RouterLink>

          <template v-if="dayGoogle.length">
            <h3 class="cd__cap">Google Calendar</h3>
            <ul class="list"><GoogleEventRow v-for="g in dayGoogle" :key="g.id" :event="g" :day="selected" /></ul>
          </template>
          <template v-if="dayEvents.length">
            <h3 class="cd__cap">Eventi</h3>
            <ul class="list"><OccurrenceRow v-for="o in dayEvents" :key="o.commitment.id + o.date" :occurrence="o" :show-date="false" /></ul>
          </template>
          <template v-if="dayTasks.length">
            <h3 class="cd__cap">Task <span class="num">{{ dayTasks.filter((o) => o.status === 'done').length }}/{{ dayTasks.length }}</span></h3>
            <ul class="list"><OccurrenceRow v-for="o in dayTasks" :key="o.commitment.id + o.date" :occurrence="o" :show-date="false" /></ul>
          </template>
          <template v-if="dayGoals.length">
            <h3 class="cd__cap">Obiettivi</h3>
            <ul class="cd__goals">
              <li v-for="g in dayGoals" :key="g.goal.id + g.title">
                <span class="cd__goal-ico" aria-hidden="true">{{ g.kind === 'goal' ? '🏁' : areaOf(g.goal.area).emoji }}</span>
                <div>
                  <RouterLink :to="{ name: 'goals' }">{{ g.title }}</RouterLink>
                  <span class="muted small">{{ g.kind === 'goal' ? 'Scadenza obiettivo' : `Tappa di «${g.goal.title}»` }}<template v-if="g.done"> · completata ✓</template></span>
                </div>
              </li>
            </ul>
          </template>
          <div v-if="!dayItems.length && !dayGoals.length && !dayGoogle.length" class="cd__empty">
            <span aria-hidden="true">🌤️</span>
            <p class="muted small">Niente in programma. Una giornata libera!</p>
          </div>
        </div>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.cal { display: flex; flex-direction: column; gap: var(--space-4); }
.cal__layout { display: grid; grid-template-columns: minmax(0, 2.3fr) minmax(290px, 1fr); gap: var(--space-4); align-items: start; }

/* ---- Mese ---- */
.cal__main { padding: 20px; display: flex; flex-direction: column; gap: 16px; }
.cal__head { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; flex-wrap: wrap; }
.cal__title h2 { font-size: 1.6rem; font-weight: 600; letter-spacing: -0.03em; margin: 0 0 2px; text-transform: capitalize; }
.cal__title p { margin: 0; }
.cal__nav { display: inline-flex; align-items: center; gap: 4px; background: var(--surface-2); border-radius: 999px; padding: 4px; }
.cal__navbtn, .cal__today { border: 0; background: none; color: var(--text-primary); cursor: pointer; font: inherit; border-radius: 999px; display: grid; place-items: center; }
.cal__navbtn { width: 34px; height: 34px; }
.cal__today { padding: 0 14px; height: 34px; font-size: 0.86rem; font-weight: 600; background: var(--surface); }
.cal__today:disabled { opacity: 0.45; cursor: default; background: none; }
.cal__navbtn:hover, .cal__today:not(:disabled):hover { background: var(--brand-soft); color: var(--on-brand); }
.cal__navbtn:focus-visible, .cal__today:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }

/* Griglia con linee sottili: lo spazio di 1px tra le caselle lascia vedere il colore del bordo. */
.cal__grid {
  display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 1px; background: var(--border);
  border: 1px solid var(--border); border-radius: 18px; overflow: hidden;
}
.cal__wd { background: var(--surface); font-size: 0.74rem; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-muted); text-align: center; padding: 10px 0 8px; }
.cal__wd.we { color: var(--accent); }
.cal__day {
  position: relative; min-height: 112px; min-width: 0; padding: 6px 6px 8px; border: 0; background: var(--surface); cursor: pointer;
  display: flex; flex-direction: column; gap: 4px; text-align: left; font: inherit; color: inherit; transition: background 0.12s ease;
}
.cal__day.we { background: color-mix(in srgb, var(--surface-2) 55%, var(--surface)); }
.cal__day.out { background: var(--surface-2); }
.cal__day.out > * { opacity: 0.45; }
.cal__day:hover { background: color-mix(in srgb, var(--brand-soft) 60%, var(--surface)); }
.cal__day.sel { background: var(--brand-soft); box-shadow: inset 0 0 0 2px var(--ink); z-index: 1; }
.cal__day:focus-visible { outline: none; box-shadow: inset 0 0 0 2px var(--accent); z-index: 1; }
.cal__top { display: flex; align-items: center; justify-content: space-between; gap: 4px; }
.cal__num { font-size: 0.84rem; font-weight: 600; width: 26px; height: 26px; display: grid; place-items: center; border-radius: 50%; color: var(--text-primary); }
.cal__day.past:not(.today) .cal__num { color: var(--text-secondary); font-weight: 500; }
.cal__day.today .cal__num { background: var(--orange); color: #fff; box-shadow: 0 2px 8px color-mix(in srgb, var(--orange) 45%, transparent); }
.cal__mood { font-size: 0.85rem; }

.cal__chips { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.cal__chip {
  display: flex; align-items: center; gap: 5px; min-width: 0; font-size: 0.72rem; line-height: 1.4; padding: 1px 6px; border-radius: 7px;
  color: var(--text-primary);
}
.cal__txt { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cal__dot { width: 7px; height: 7px; border-radius: 50%; background: var(--c); flex: none; }
.cal__chip:not(.cal__chip--event):not(.cal__chip--goal) { background: color-mix(in srgb, var(--c) 10%, transparent); }
.cal__chip.st-done { opacity: 0.5; }
.cal__chip.st-done .cal__txt { text-decoration: line-through; }
.cal__chip.st-overdue { background: var(--critical-soft); color: var(--negative); font-weight: 600; }
.cal__chip.st-overdue .cal__dot { background: var(--negative); }
.cal__chip.proj, .cal__chip.st-missed { opacity: 0.55; }
/* Eventi: barra piena; sui giorni consecutivi si allunga fino al bordo della casella per sembrare un'unica barra. */
.cal__chip--event { background: var(--c); color: #fff; font-weight: 600; min-height: 19px; }
.cal__chip--event.join-l { border-top-left-radius: 0; border-bottom-left-radius: 0; margin-left: -7px; padding-left: 7px; }
.cal__chip--event.join-r { border-top-right-radius: 0; border-bottom-right-radius: 0; margin-right: -7px; }
.cal__chip--goal { color: var(--orange); font-weight: 600; background: color-mix(in srgb, var(--orange) 10%, transparent); }
/* Eventi di Google Calendar: tinta del loro calendario, con il bordo pieno a sinistra. */
.cal__chip.cal__chip--google { background: color-mix(in srgb, var(--c) 18%, transparent); box-shadow: inset 2px 0 0 var(--c); color: var(--text-primary); }
.cal__chip--google.join-l { border-top-left-radius: 0; border-bottom-left-radius: 0; margin-left: -7px; padding-left: 7px; box-shadow: none; }
.cal__chip--google.join-r { border-top-right-radius: 0; border-bottom-right-radius: 0; margin-right: -7px; }
.cal__more { font-size: 0.7rem; color: var(--text-muted); padding-left: 6px; font-weight: 500; }
.cal__dots { display: none; gap: 3px; flex-wrap: wrap; justify-content: center; }
.cal__dots span { width: 6px; height: 6px; border-radius: 50%; }
.cal__dots span.st-done { opacity: 0.4; }
.cal__dots span.evt { width: 12px; border-radius: 3px; }
.cal__dots span.st-overdue { outline: 1.5px solid var(--negative); outline-offset: 1px; }
.cal__dots .goal { background: var(--orange); }

.cal__legend { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: 0.78rem; color: var(--text-secondary); }
.cal__legend li { display: inline-flex; align-items: center; gap: 6px; }
.cal__legend span { width: 9px; height: 9px; border-radius: 3px; }
.cal__legend-key { color: var(--text-muted); }
.cal__legend-key:first-of-type { margin-left: auto; }
.cal__legend .k-task { border-radius: 50%; background: var(--text-muted); }
.cal__legend .k-event { width: 16px; background: var(--text-muted); }

/* ---- Giorno scelto ---- */
.cal__detail { position: sticky; top: 16px; padding: 20px; overflow-x: clip; }
.cd__body { display: flex; flex-direction: column; gap: 14px; }
.cd__head { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
.cd__date { display: flex; align-items: center; gap: 12px; }
.cd__num { width: 52px; height: 52px; border-radius: 16px; display: grid; place-items: center; font-size: 1.5rem; font-weight: 700; background: var(--ink); color: var(--brand); }
.cd__date.today .cd__num { background: var(--orange); color: #fff; }
.cd__date div { display: flex; flex-direction: column; }
.cd__date strong { font-size: 1.05rem; text-transform: capitalize; }
.cd__page { display: flex; align-items: center; gap: 12px; padding: 12px 14px; border-radius: 16px; background: var(--surface-2); color: var(--text-primary); }
.cd__page:hover { background: var(--brand-soft); text-decoration: none; }
.cd__page-ico { font-size: 1.4rem; }
.cd__page-txt { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.cd__page-txt strong { font-weight: 600; font-size: 0.92rem; }
.cd__cap { font-size: 0.7rem; font-weight: 650; letter-spacing: 0.08em; text-transform: uppercase; color: var(--text-muted); margin: 4px 0 -6px; display: flex; gap: 6px; }
.list { list-style: none; margin: 0; padding: 0; }
.cd__goals { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
.cd__goals li { display: flex; gap: 10px; align-items: flex-start; }
.cd__goal-ico { width: 30px; height: 30px; border-radius: 10px; background: color-mix(in srgb, var(--orange) 12%, var(--surface)); display: grid; place-items: center; flex: none; }
.cd__goals li div { display: flex; flex-direction: column; }
.cd__empty { text-align: center; padding: 18px 8px 6px; }
.cd__empty span { font-size: 2rem; }
.cd__empty p { margin: 6px 0 0; }

/* Il calendario trascinato dal dito non esce dal pannello. */
.cal__main { overflow-x: clip; }
@media (max-width: 1100px) { .cal__layout { grid-template-columns: minmax(0, 1fr); } .cal__detail { position: static; } }
@media (max-width: 700px) {
  .cal__main { padding: 12px; }
  .cal__grid { border-radius: 14px; }
  .cal__day { min-height: 58px; align-items: center; padding: 4px 2px; }
  .cal__top { justify-content: center; }
  .cal__mood, .cal__chips { display: none; }
  .cal__dots { display: flex; }
  .cal__title h2 { font-size: 1.3rem; }
  .cal__legend-key:first-of-type { margin-left: 0; }
}
@media (prefers-reduced-motion: reduce) { .cal__day { transition: none; } }
</style>
