<script setup lang="ts">
/**
 * Lista del periodo (giorno, settimana, mese, anno): task ed eventi insieme, con un filtro sul tipo
 * (nell'indirizzo: ?tipo=task o ?tipo=eventi). Ogni impegno ricorrente compare nei periodi in cui scade;
 * con «Task» si può filtrare anche per cadenza. Sostituisce le vecchie pagine Task ed Eventi.
 * Con il dito, uno swipe sulla vista porta al periodo successivo (a sinistra) o al precedente (a destra); da tastiera ← → (o K J),
 * e T per il periodo attuale. Tasto destro su un giorno della lista: nuovo task o evento in quella data.
 */
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import UiSegmented from '@/core/ui/UiSegmented.vue'
import UiPeriodNav from '@/core/ui/UiPeriodNav.vue'
import UiButton from '@/core/ui/UiButton.vue'
import UiEmpty from '@/core/ui/UiEmpty.vue'
import { usePeriodSwipe } from '@/core/gestures/swipe'
import { vContextMenu } from '@/core/ui/contextMenu'
import { usePeriodShortcuts } from '@/core/ui/shortcuts'
import {
  addDaysTo,
  addMonthsTo,
  endOfMonth,
  endOfYear,
  fmtDayMonth,
  fmtLongDay,
  fmtMonthYear,
  startOfMonth,
  startOfWeek,
  startOfYear,
  type IsoDay,
} from '@/core/utils/dates'
import OccurrenceRow from '../components/OccurrenceRow.vue'
import { HORIZON_LABEL, horizonOf, isEvent, type Horizon, type Occurrence } from '../domain/recurrence'
import { useAgendaStore } from '../store/agendaStore'
import { useAgendaFocusDay } from '../composables/useAgendaAdd'
import { useAgendaMenus } from '../composables/useAgendaMenus'

type Period = 'day' | 'week' | 'month' | 'year'
type Kind = 'all' | 'task' | 'event'
const store = useAgendaStore()
const route = useRoute()
const router = useRouter()

const PERIODS: { value: Period; label: string }[] = [
  { value: 'day', label: 'Giorno' },
  { value: 'week', label: 'Settimana' },
  { value: 'month', label: 'Mese' },
  { value: 'year', label: 'Anno' },
]
const KINDS: { value: Kind; label: string }[] = [
  { value: 'all', label: 'Tutti' },
  { value: 'task', label: 'Task' },
  { value: 'event', label: 'Eventi' },
]
/** Valore di ?tipo= per ogni filtro (nessuno per «Tutto»). */
const KIND_QUERY: Record<Kind, string | undefined> = { all: undefined, task: 'task', event: 'eventi' }
const kindFromQuery = (): Kind => (route.query.tipo === 'task' ? 'task' : route.query.tipo === 'eventi' ? 'event' : 'all')

const periodFromQuery = (): Period => (PERIODS.some((p) => p.value === route.query.period) ? (route.query.period as Period) : 'week')
const period = ref<Period>(periodFromQuery())
const kind = ref<Kind>(kindFromQuery())
const cursor = ref<IsoDay>(store.today)
/** Solo finché si è qui: uscendo, l'indirizzo è già quello della pagina successiva e non va toccato. */
const here = () => route.name === 'agenda-tasks'
watch([period, kind], ([p, k]) => {
  if (here()) void router.replace({ query: { ...route.query, period: p, tipo: KIND_QUERY[k] } })
})
/**
 * La pagina resta la stessa quando cambia solo l'indirizzo (es. /agenda/eventi porta qui con ?tipo=eventi&period=month,
 * o un link dal menu laterale): periodo e tipo si rileggono da lì.
 */
watch(
  () => [route.query.period, route.query.tipo],
  () => {
    if (!here()) return
    if (route.query.period !== undefined) period.value = periodFromQuery()
    kind.value = kindFromQuery()
  },
)

const range = computed<[IsoDay, IsoDay]>(() => {
  const d = cursor.value
  switch (period.value) {
    case 'day':
      return [d, d]
    case 'week':
      return [startOfWeek(d), addDaysTo(startOfWeek(d), 6)]
    case 'month':
      return [startOfMonth(d), endOfMonth(d)]
    default: // 'year'
      return [startOfYear(d), endOfYear(d)]
  }
})
const isCurrent = computed(() => store.today >= range.value[0] && store.today <= range.value[1])
function shift(n: number) {
  const d = cursor.value
  cursor.value = period.value === 'day' ? addDaysTo(d, n) : period.value === 'week' ? addDaysTo(d, 7 * n) : period.value === 'month' ? addMonthsTo(startOfMonth(d), n) : addMonthsTo(startOfYear(d), 12 * n)
}
const rootEl = ref<HTMLElement | null>(null)
const listEl = ref<HTMLElement | null>(null)
usePeriodSwipe(rootEl, listEl, { prev: () => shift(-1), next: () => shift(1) })

const label = computed(() => {
  const [a, b] = range.value
  switch (period.value) {
    case 'day':
      return fmtLongDay(a)
    case 'week':
      return `${fmtDayMonth(a)} – ${fmtDayMonth(b)}`
    case 'month':
      return fmtMonthYear(a)
    default: // 'year'
      return a.slice(0, 4)
  }
})

/** Filtro per cadenza: solo per i task (gli eventi si guardano per data). */
const horizon = ref<Horizon | 'all'>('all')
watch(kind, (k) => {
  if (k !== 'task') horizon.value = 'all'
})
const showDone = ref(true)

const inRange = computed(() => store.occurrences(...range.value))
const tasks = computed(() => inRange.value.filter((o) => !isEvent(o.commitment)))
const eventCount = computed(() => inRange.value.length - tasks.value.length)
const ofKind = computed(() => (kind.value === 'all' ? inRange.value : kind.value === 'task' ? tasks.value : inRange.value.filter((o) => isEvent(o.commitment))))
const counts = computed(() => {
  const m: Partial<Record<Horizon, number>> = {}
  for (const o of tasks.value) m[horizonOf(o.commitment.repeat)] = (m[horizonOf(o.commitment.repeat)] ?? 0) + 1
  return m
})
const filtered = computed(() => ofKind.value.filter((o) => (horizon.value === 'all' || horizonOf(o.commitment.repeat) === horizon.value) && (showDone.value || o.status !== 'done')))
const doneCount = computed(() => tasks.value.filter((o) => o.status === 'done').length)
const plannedCount = computed(() => tasks.value.filter((o) => !o.projected && o.status !== 'missed').length)
const progress = computed(() => (plannedCount.value ? doneCount.value / plannedCount.value : 0))
/** Ritardi da periodi precedenti (solo nel periodo corrente, e non se si guardano gli eventi). */
const carried = computed(() => (isCurrent.value && kind.value !== 'event' ? store.overdue.filter((o) => o.date < range.value[0]) : []))

/**
 * Raggruppamento: per giorno (giorno/settimana), per settimana (mese), per mese (anno).
 * Un evento iniziato prima del periodo e ancora in corso sta nel primo gruppo; in ogni gruppo gli eventi vengono prima.
 */
const groups = computed(() => {
  const key = (d: IsoDay) => (period.value === 'year' ? d.slice(0, 7) : period.value === 'month' ? startOfWeek(d) : d)
  const title = (k: string) => {
    if (period.value === 'year') return fmtMonthYear(`${k}-01`)
    if (period.value === 'month') {
      const end = addDaysTo(k, 6)
      return `Settimana ${fmtDayMonth(k < range.value[0] ? range.value[0] : k)} – ${fmtDayMonth(end > range.value[1] ? range.value[1] : end)}`
    }
    return fmtLongDay(k)
  }
  const map = new Map<string, Occurrence[]>()
  for (const o of filtered.value) {
    const k = key(o.date < range.value[0] ? range.value[0] : o.date)
    if (!map.has(k)) map.set(k, [])
    map.get(k)!.push(o)
  }
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, items]) => ({
      key: k,
      title: title(k),
      items: [...items].sort((a, b) => Number(isEvent(b.commitment)) - Number(isEvent(a.commitment))),
      isToday: k === store.today,
    }))
})

const empty = computed(() =>
  kind.value === 'event'
    ? { title: 'Nessun evento in questo periodo', text: 'Gli eventi sono cose che accadono in una data o per più giorni (un viaggio, un compleanno, una conferenza) e non vanno spuntati come i task.' }
    : kind.value === 'task'
      ? { title: 'Nessun task in questo periodo', text: 'I task ricorrenti compaiono qui automaticamente in base alla loro cadenza.' }
      : { title: 'Niente in questo periodo', text: 'Qui compaiono task ed eventi del periodo; quelli ricorrenti in base alla loro cadenza.' },
)
const newDate = computed(() => (period.value === 'day' ? cursor.value : null))
/** Con il periodo «Giorno», «+ Aggiungi» e N creano nel giorno mostrato. */
useAgendaFocusDay(() => newDate.value ?? store.today)
const UNIT: Record<Period, string> = { day: 'Giorno', week: 'Settimana', month: 'Mese', year: 'Anno' }
usePeriodShortcuts(() => ({ unit: UNIT[period.value], prev: () => shift(-1), next: () => shift(1), current: () => (cursor.value = store.today) }))
/** I gruppi per giorno (periodo giorno o settimana) hanno il menu del giorno. */
const { dayMenu } = useAgendaMenus()
const groupMenu = (key: string) => (period.value === 'day' || period.value === 'week' ? dayMenu(key) : [])
</script>

<template>
  <div ref="rootEl" class="tk">
    <div class="tk__bar">
      <UiSegmented v-model="period" :options="PERIODS" label="Periodo" />
      <UiPeriodNav :label="label" :is-current="isCurrent" :swipe="false" @prev="shift(-1)" @next="shift(1)" @current="cursor = store.today" />
    </div>

    <section ref="listEl" class="panel">
      <div class="panel__head">
        <div v-if="kind !== 'event'" class="tk__progress">
          <strong class="num">{{ doneCount }} / {{ plannedCount }}</strong>
          <span class="muted small">
            task completati<template v-if="kind === 'all' && eventCount"> · <span class="num">{{ eventCount }}</span> {{ eventCount === 1 ? 'evento' : 'eventi' }}</template>
          </span>
          <div class="bar" role="progressbar" :aria-valuenow="Math.round(progress * 100)" aria-valuemin="0" aria-valuemax="100" aria-label="Task completati nel periodo">
            <span :style="{ width: `${progress * 100}%` }" />
          </div>
        </div>
        <div v-else class="tk__progress">
          <strong class="num">{{ eventCount }}</strong>
          <span class="muted small">{{ eventCount === 1 ? 'evento' : 'eventi' }} in questo periodo</span>
        </div>
        <label v-if="kind !== 'event'" class="tk__toggle small"><input v-model="showDone" type="checkbox" /> Mostra completati</label>
      </div>

      <div class="tk__filters">
        <UiSegmented v-model="kind" :options="KINDS" label="Mostra" class="tk__kind" />
        <div v-if="kind === 'task' && Object.keys(counts).length > 1" class="tk__chips" role="group" aria-label="Filtra per cadenza">
          <button type="button" class="chip" :class="{ on: horizon === 'all' }" :aria-pressed="horizon === 'all'" @click="horizon = 'all'">Tutti <span class="num">{{ tasks.length }}</span></button>
          <template v-for="(l, h) in HORIZON_LABEL" :key="h">
            <button v-if="counts[h]" type="button" class="chip" :class="{ on: horizon === h }" :aria-pressed="horizon === h" @click="horizon = h">{{ l }} <span class="num">{{ counts[h] }}</span></button>
          </template>
        </div>
      </div>

      <div v-if="carried.length" class="tk__group tk__group--alert">
        <h3>Rimasti indietro</h3>
        <ul class="list"><OccurrenceRow v-for="o in carried" :key="o.commitment.id + o.date" :occurrence="o" /></ul>
      </div>

      <div v-for="g in groups" :key="g.key" v-context-menu="() => groupMenu(g.key)" class="tk__group">
        <h3 :class="{ today: g.isToday }">{{ g.title }}<span v-if="g.isToday" class="tk__today">oggi</span></h3>
        <ul class="list"><OccurrenceRow v-for="o in g.items" :key="o.commitment.id + o.date" :occurrence="o" :show-date="period === 'month' || period === 'year'" /></ul>
      </div>

      <UiEmpty v-if="!groups.length && !carried.length" :title="empty.title" :icon="kind === 'event' ? 'calendar' : 'checkCircle'">
        {{ empty.text }}
        <template #actions>
          <UiButton v-if="kind !== 'event'" icon="plus" @click="store.openEditor({ date: newDate, kind: 'task' })">Nuovo task</UiButton>
          <UiButton v-if="kind !== 'task'" icon="calendar" @click="store.openEditor({ date: newDate, kind: 'event' })">Nuovo evento</UiButton>
        </template>
      </UiEmpty>
    </section>
  </div>
</template>

<style scoped>
.tk { display: flex; flex-direction: column; gap: var(--space-4); }
.tk__bar { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
.tk__progress { display: grid; grid-template-columns: auto 1fr; align-items: baseline; gap: 4px 10px; min-width: min(360px, 100%); }
.tk__progress strong { font-size: 1.4rem; font-weight: 500; }
.bar { grid-column: 1 / -1; height: 8px; border-radius: 999px; background: var(--surface-2); overflow: hidden; }
.bar span { display: block; height: 100%; background: var(--positive); border-radius: inherit; transition: width 0.3s ease; }
.tk__toggle { display: inline-flex; align-items: center; gap: 6px; color: var(--text-secondary); cursor: pointer; }
.tk__filters { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; margin-bottom: 8px; }
.tk__kind { background: var(--surface-2); }
.tk__chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip { border: 1px solid var(--border-strong); background: var(--surface); border-radius: 999px; padding: 5px 12px; font-size: 0.83rem; cursor: pointer; display: inline-flex; gap: 6px; }
.chip span { color: var(--text-muted); }
.chip.on { background: var(--ink); color: var(--brand); border-color: var(--ink); }
.chip.on span { color: var(--brand); opacity: 0.8; }
.tk__group { margin-top: 14px; }
.tk__group h3 { font-size: 0.82rem; font-weight: 600; color: var(--text-secondary); text-transform: uppercase; letter-spacing: 0.04em; padding-bottom: 4px; border-bottom: 1px solid var(--border); display: flex; align-items: center; gap: 8px; }
.tk__group h3.today { color: var(--accent); }
.tk__today { text-transform: none; letter-spacing: 0; background: var(--brand); color: var(--on-brand); border-radius: 999px; padding: 0 8px; font-size: 0.72rem; }
.tk__group--alert h3 { color: var(--negative); }
.list { list-style: none; margin: 0; padding: 0; }
</style>
