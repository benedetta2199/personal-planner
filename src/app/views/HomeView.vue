<script setup lang="ts">
/**
 * Home: prima la giornata di oggi (cose da fare e abitudini da spuntare qui, check-in e missioni),
 * poi i prossimi giorni, la settimana, gli obiettivi e le finanze; in fondo il riepilogo del benessere (#benessere).
 */
import { computed, onMounted } from 'vue'
import UiIcon from '@/core/ui/UiIcon.vue'
import UiSkeleton from '@/core/ui/UiSkeleton.vue'
import { toast } from '@/core/ui/toast'
import { awaitingFirstLoad } from '@/core/db/tableSync'
import type { IconName } from '@/core/ui/icons'
import { addDaysTo, fmtDayMonth, fmtLongDay, fmtShortDay, isoWeekday, relativeDays, todayDay, WEEKDAY_LETTERS } from '@/core/utils/dates'
import { formatMoney, formatPercent } from '@/core/utils/format'
import { useFinanceStore } from '@/modules/finance/store/financeStore'
import { computeAccountBalances, computeCategoryBreakdown, computeFlowSummary, computeMonthlyFlows, computeNetWorth, daysInMonth, monthRange, opsBetween, shiftMonth } from '@/modules/finance/domain'
import { useLedgerStore } from '@/modules/finance/store/ledgerStore'
import { categoryColor, plainName } from '@/modules/finance/presentation'
import HomeRing from './home/HomeRing.vue'
import HomeSpark from './home/HomeSpark.vue'
import { useAgendaStore } from '@/modules/agenda/store/agendaStore'
import { categoryOf } from '@/modules/agenda/domain/catalog'
import { isEvent, type Occurrence } from '@/modules/agenda/domain/recurrence'
import { useAgendaMenus } from '@/modules/agenda/composables/useAgendaMenus'
import { vContextMenu } from '@/core/ui/contextMenu'
import { ACTIVE_DAY_XP, XP } from '@/modules/agenda/domain/gamification'
import GameCelebration from '@/modules/agenda/components/game/GameCelebration.vue'
import WellbeingOverview from '@/modules/agenda/components/WellbeingOverview.vue'
import { useGoalsStore } from '@/modules/goals/store'
import { areaOf, nextMilestone } from '@/modules/goals/domain'
import { useAutoGoals } from '@/modules/goals/useAutoGoals'
import { useHabitsStore } from '@/modules/habits/store'
import { isDueOn } from '@/modules/habits/domain'
import { useDayStore } from '@/modules/agenda/store/dayStore'
import { useGameStore } from '@/modules/agenda/store/gameStore'
import { MOODS, SECTIONS, filledSections, fmtDuration, fmtWeight, sleepMinutes, summarize, type DayEntry } from '@/modules/agenda/domain/daylog'
import type { MonthStatus, RuleEvaluation } from '@/modules/goals/autoRules'

const finance = useFinanceStore()
const agenda = useAgendaStore()
const goals = useGoalsStore()
const autoGoals = useAutoGoals()
const habits = useHabitsStore()
const journal = useDayStore()
const game = useGameStore()
const ledger = useLedgerStore()

onMounted(() => void finance.init())

const today = computed(() => agenda.today)

/** Moduli senza ancora dati su questo dispositivo (primo accesso): i loro riquadri mostrano lo scheletro. */
const waiting = computed(() => ({
  finance: finance.source !== 'demo' && awaitingFirstLoad('finance'),
  agenda: awaitingFirstLoad('agenda'),
  journal: awaitingFirstLoad('journal'),
  goals: awaitingFirstLoad('goals'),
  habits: awaitingFirstLoad('habits'),
}))
const waitingToday = computed(() => waiting.value.agenda || waiting.value.habits || waiting.value.journal)
const greeting = computed(() => {
  const h = new Date().getHours()
  return h < 5 ? 'Buonanotte' : h < 13 ? 'Buongiorno' : h < 18 ? 'Buon pomeriggio' : 'Buonasera'
})

// ---- Oggi: da fare ------------------------------------------------------------
/** Righe al massimo nell'elenco di oggi: le altre si vedono aprendo la giornata. */
const MAX_TODAY = 6
const todayAll = computed(() => agenda.occurrences(today.value, today.value))
const todayOpen = computed(() => todayAll.value.filter((o) => o.status !== 'done'))
/** Task ancora da fare. Gli eventi non si spuntano: si contano a parte, altrimenti il conto non arriverebbe mai a zero. */
const todayTasks = computed(() => todayOpen.value.filter((o) => !isEvent(o.commitment)).length)
const todayEvents = computed(() => todayAll.value.filter((o) => isEvent(o.commitment)).length)
/**
 * Prima i ritardi, poi la giornata nel suo ordine: una spunta non sposta le righe e i task fatti restano, barrati.
 * Se non ci stanno tutte, restano fuori i task già fatti.
 */
const todayList = computed(() => {
  const all = [...agenda.overdue, ...todayAll.value]
  return all.length <= MAX_TODAY ? all : [...agenda.overdue, ...todayOpen.value].slice(0, MAX_TODAY)
})
/** Cose ancora da fare che non stanno nell'elenco. */
const todayMore = computed(() => Math.max(0, agenda.overdue.length + todayOpen.value.length - MAX_TODAY))
const todoSummary = computed(() => {
  const parts: string[] = []
  if (todayTasks.value) parts.push(`${todayTasks.value} task`)
  if (todayEvents.value) parts.push(`${todayEvents.value} ${todayEvents.value === 1 ? 'evento' : 'eventi'}`)
  if (agenda.overdue.length) parts.push(`${agenda.overdue.length} in ritardo`)
  if (parts.length) return parts.join(' · ')
  return todayAll.value.length ? 'Tutto fatto ✓' : ''
})
function todoMeta(o: Occurrence): string {
  if (o.status === 'overdue') return `In ritardo · ${relativeDays(o.date, today.value)}`
  if (isEvent(o.commitment)) return o.end > today.value ? `Evento · fino al ${fmtDayMonth(o.end)}` : 'Evento'
  return categoryOf(o.commitment.category).label
}
/** Tasto destro (o pressione prolungata) su un impegno: le stesse azioni dell'agenda. */
const { occurrenceMenu } = useAgendaMenus()

function toggleTask(o: Occurrence) {
  const { id, title } = o.commitment
  if (o.status === 'done') return agenda.uncomplete(id, o.date)
  agenda.complete(id, o.date)
  // Un ritardo segnato come fatto esce dall'elenco: la notifica permette di tornare indietro.
  if (o.status === 'overdue') toast({ message: `«${title}» fatto`, tone: 'good', icon: 'check', action: { label: 'Annulla', run: () => agenda.uncomplete(id, o.date) } })
}

// ---- Oggi: abitudini, giornata e missioni ----------------------------------------
const todayHabits = computed(() => habits.habits.filter((h) => isDueOn(h, habits.doneSet(h.id), today.value)))
const habitsDone = computed(() => todayHabits.value.filter((h) => habits.isDone(h.id, today.value)).length)

const todayEntry = computed(() => journal.get(today.value))
/** Sezioni della giornata di oggi già compilate. */
const todayFilled = computed(() => new Set<string>(todayEntry.value ? filledSections(todayEntry.value) : []))
const dayCta = computed(() => (todayFilled.value.size === SECTIONS.length ? 'Giornata completa: rivedila' : todayFilled.value.size ? 'Completa la giornata' : 'Compila la giornata'))

const questsDone = computed(() => game.today.quests.filter((q) => q.done).length)
const streakHint = computed(() =>
  game.streak.todayDone
    ? `Serie di ${game.streak.days} giornate attive: oggi è già contata`
    : `Fai almeno ${ACTIVE_DAY_XP} XP oggi per ${game.streak.days ? `non interrompere la serie di ${game.streak.days} giornate` : 'iniziare una serie'}`,
)

/** Anelli di oggi: task fatti, abitudini spuntate, sezioni della giornata compilate. */
const rings = computed(() => {
  const tasks = todayAll.value.filter((o) => !isEvent(o.commitment))
  const tasksDone = tasks.filter((o) => o.status === 'done').length
  return [
    { id: 'tasks', label: 'Task', done: tasksDone, total: tasks.length, color: 'var(--series-4)' },
    { id: 'habits', label: 'Abitudini', done: habitsDone.value, total: todayHabits.value.length, color: 'var(--series-1)' },
    { id: 'day', label: 'Giornata', done: todayFilled.value.size, total: SECTIONS.length, color: 'var(--series-6)' },
  ].map((r) => ({ ...r, value: r.total ? r.done / r.total : 0, text: r.total ? `${r.done}/${r.total}` : '—' }))
})

// ---- Prossimi giorni ------------------------------------------------------------
/** Da domani a due settimane: una riga per impegno (la sua prossima data), così un task quotidiano non riempie l'elenco. */
const nextList = computed(() => {
  const seen = new Set<string>()
  const out: Occurrence[] = []
  for (const o of agenda.occurrences(addDaysTo(today.value, 1), addDaysTo(today.value, 14))) {
    // Gli eventi su più giorni già in corso sono tra quelli di oggi.
    if (o.projected || o.status === 'done' || o.date <= today.value || seen.has(o.commitment.id)) continue
    seen.add(o.commitment.id)
    out.push(o)
  }
  return out.slice(0, 5)
})
/** Prossime due settimane, una casella per giorno con quanti impegni ci sono: si vede subito dove la settimana è piena. */
const load14 = computed(() => {
  const from = addDaysTo(today.value, 1)
  const to = addDaysTo(today.value, 14)
  const count = new Map<string, { tasks: number; events: number }>()
  for (const o of agenda.occurrences(from, to)) {
    if (o.status === 'done' || o.projected) continue
    const c = count.get(o.date) ?? { tasks: 0, events: 0 }
    if (isEvent(o.commitment)) c.events++
    else c.tasks++
    count.set(o.date, c)
  }
  const days = Array.from({ length: 14 }, (_, i) => {
    const date = addDaysTo(today.value, i + 1)
    const c = count.get(date) ?? { tasks: 0, events: 0 }
    const n = c.tasks + c.events
    const wd = isoWeekday(date)
    return { date, n, ...c, letter: WEEKDAY_LETTERS[wd - 1], weekend: wd >= 6, title: `${fmtShortDay(date)}: ${n ? [c.tasks ? `${c.tasks} task` : '', c.events ? `${c.events} ${c.events === 1 ? 'evento' : 'eventi'}` : ''].filter(Boolean).join(', ') : 'libero'}` }
  })
  const max = Math.max(1, ...days.map((d) => d.n))
  return days.map((d) => ({ ...d, level: d.n ? Math.ceil((d.n / max) * 3) : 0 }))
})
const dayNum = (d: string) => Number(d.slice(8, 10))
const monthShort = (d: string) => new Intl.DateTimeFormat('it-IT', { month: 'short', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`))

// ---- La tua settimana -------------------------------------------------------------
const week7 = computed(() => summarize(journal.get, addDaysTo(today.value, -6), today.value))
const fmt1 = (v: number | null) => (v === null ? '—' : v.toFixed(1).replace('.', ','))
const prev7 = computed(() => summarize(journal.get, addDaysTo(today.value, -13), addDaysTo(today.value, -7)))
const last7Days = computed(() => Array.from({ length: 7 }, (_, i) => addDaysTo(today.value, i - 6)))
/** Valori giorno per giorno della settimana, per le mini-barre. */
function series(pick: (e: DayEntry) => number | null, fmt: (v: number) => string) {
  const values = last7Days.value.map((d) => {
    const e = journal.get(d)
    return e ? pick(e) : null
  })
  return { values, titles: last7Days.value.map((d, i) => `${fmtShortDay(d)}: ${values[i] ? fmt(values[i]!) : '—'}`) }
}
/** Confronto con i 7 giorni prima: freccia e differenza (il colore dice solo se è un miglioramento). */
function delta(cur: number | null, prev: number | null, fmt: (v: number) => string, higherIsBetter: boolean | null = true) {
  if (cur === null || prev === null) return null
  const d = cur - prev
  if (Math.abs(d) < 1e-9) return { text: '= sett. prima', tone: '' }
  const better = higherIsBetter === null ? null : d > 0 === higherIsBetter
  return { text: `${d > 0 ? '↑' : '↓'} ${fmt(Math.abs(d))} vs sett. prima`, tone: better === null ? '' : better ? 'pos' : 'neg' }
}
const wellTrends = computed(() => {
  const s = week7.value
  const p = prev7.value
  const workouts = (x: typeof s) => x.workoutsByType.reduce((n, w) => n + w.count, 0)
  const min = (v: number) => fmtDuration(Math.round(v))
  const weights = [...prev7.value.weights, ...s.weights]
  const lastW = s.weights.at(-1)?.kg ?? null
  const prevW = p.weights.at(-1)?.kg ?? null
  const wSeries = series((e) => e.weight, (v) => fmtWeight(v))
  const wMin = weights.length ? Math.min(...weights.map((w) => w.kg)) - 0.5 : 0
  return [
    { emoji: '😴', label: 'Sonno', value: s.sleepMinutes === null ? '—' : min(s.sleepMinutes), hint: 'a notte', delta: delta(s.sleepMinutes, p.sleepMinutes, min), color: 'var(--series-5)', ...series((e) => sleepMinutes(e.sleep), min) },
    { emoji: '🏋️', label: 'Allenamenti', value: String(workouts(s)), hint: s.workoutMinutes ? `${s.workoutMinutes} min` : 'in 7 giorni', delta: delta(workouts(s), workouts(p), (v) => String(v)), color: 'var(--series-4)', ...series((e) => e.workouts.reduce((n, w) => n + (w.minutes ?? 0), 0) || (e.workouts.length ? 1 : 0), (v) => `${v} min`) },
    { emoji: '🧠', label: 'Brain', value: s.brainMinutes ? fmtDuration(s.brainMinutes) : '—', hint: `${s.brainDays} giorni`, delta: delta(s.brainMinutes, p.brainMinutes, min), color: 'var(--series-3)', ...series((e) => e.brain.reduce((n, b) => n + (b.minutes ?? 0), 0) || (e.brain.length ? 1 : 0), (v) => `${v} min`) },
    { emoji: '💧', label: 'Acqua', value: fmt1(s.water), hint: 'bicchieri al giorno', delta: delta(s.water, p.water, fmt1), color: 'var(--series-1)', ...series((e) => e.food.water, (v) => `${v} bicchieri`) },
    { emoji: '🧴', label: 'Cura di sé', value: `${s.careDays}/7`, hint: 'giorni', delta: delta(s.careDays, p.careDays, (v) => `${v} gg`), color: 'var(--series-2)', ...series((e) => e.care.length, (v) => `${v} voci`) },
    lastW !== null
      ? { emoji: '⚖️', label: 'Peso', value: fmtWeight(lastW, false), hint: 'kg, ultima pesata', delta: delta(lastW, prevW, (v) => fmtWeight(v), null), color: 'var(--series-8)', min: wMin, ...wSeries }
      : { emoji: '🤝', label: 'Solidarietà', value: String(s.solidarityCount), hint: s.solidarityMinutes ? fmtDuration(s.solidarityMinutes) : 'volte', delta: delta(s.solidarityCount, p.solidarityCount, (v) => String(v)), color: 'var(--series-7)', ...series((e) => e.solidarity.length, (v) => `${v} volte`) },
  ]
})
/** Ultimi 7 giorni, una colonna per giorno: ore di sonno (barra) e umore del diario (sotto). */
const weekDays = computed(() =>
  Array.from({ length: 7 }, (_, i) => {
    const date = addDaysTo(today.value, i - 6)
    const entry = journal.get(date)
    const min = entry ? sleepMinutes(entry.sleep) : null
    const mood = MOODS.find((m) => m.value === entry?.mood) ?? null
    const title = `${fmtShortDay(date)}: ${entry ? `sonno ${min === null ? 'non segnato' : fmtDuration(min)}${mood ? ` · ${mood.label}` : ''}` : 'nessuna pagina'}`
    return { date, letter: WEEKDAY_LETTERS[isoWeekday(date) - 1], entry, min, mood, title, isToday: date === today.value }
  }),
)
const sleepMax = computed(() => Math.max(540, ...weekDays.value.map((d) => d.min ?? 0)))
const weekPages = computed(() => weekDays.value.filter((d) => d.entry).length)

// ---- Obiettivi --------------------------------------------------------------------
const activeGoals = computed(() => goals.goals.filter((g) => g.status === 'active'))
const doneGoals = computed(() => goals.goals.filter((g) => g.status === 'done').length)
const avgProgress = computed(() => (activeGoals.value.length ? activeGoals.value.reduce((s, g) => s + autoGoals.progressOf(g), 0) / activeGoals.value.length : null))
const topGoals = computed(() =>
  [...activeGoals.value]
    .sort((a, b) => (a.targetDate ?? '9999').localeCompare(b.targetDate ?? '9999'))
    .slice(0, 3)
    .map((g) => ({ goal: g, area: areaOf(g.area), progress: autoGoals.progressOf(g), next: nextMilestone(g), auto: autoGoals.evaluationOf(g) })),
)
const AUTO_STATUS: Record<MonthStatus, { label: string; tone: string }> = {
  met: { label: 'Rispettato', tone: 'pos' },
  missed: { label: 'Sforato questo mese', tone: 'neg' },
  'on-track': { label: 'In linea questo mese', tone: 'pos' },
  'at-risk': { label: 'A rischio questo mese', tone: 'warn' },
  'no-data': { label: 'Nessun dato questo mese', tone: '' },
}
/** Obiettivi di benessere: valutati per settimana (periodo «AAAA-MM-GG»). */
const WEEK_STATUS: Record<MonthStatus, string> = { met: 'Rispettato', missed: 'Fuori portata questa settimana', 'on-track': 'In linea questa settimana', 'at-risk': 'A rischio questa settimana', 'no-data': 'Nessun dato questa settimana' }
const autoLine = (e: RuleEvaluation) => {
  const week = e.current.month.length === 10
  const status = week ? WEEK_STATUS[e.current.status] : AUTO_STATUS[e.current.status].label
  return `${status} · rispettato ${e.met}/${e.evaluated} ${week ? 'settimane' : 'mesi'}`
}

// ---- Finanze ----------------------------------------------------------------------
interface QuickLink {
  label: string
  to: string | { name: string }
  icon: IconName
}
// Importi senza «,00» per leggerli al volo.
const money = (c: number, currency: string, sign = false) => formatMoney(c, currency, { sign }).replace(/,00(?=\D|$)/, '')
const monthShortFmt = new Intl.DateTimeFormat('it-IT', { month: 'short', timeZone: 'UTC' })
const monthLong = new Intl.DateTimeFormat('it-IT', { month: 'long', timeZone: 'UTC' })
const monthName = (m: string, fmt = monthLong) => fmt.format(new Date(`${m}-01T00:00:00Z`)).replace('.', '')

const fin = computed(() => {
  const ds = finance.hasData ? finance.dataset : null
  if (!ds) return null
  const day = todayDay()
  const cur = day.slice(0, 7)
  const dayNum = Number(day.slice(8, 10))
  const ops = ds.operations.filter((o) => o.date.startsWith(cur) && o.date <= day)
  const flow = computeFlowSummary(ds, ops)
  const worth = computeNetWorth(ds, computeAccountBalances(ds, { useMarketValue: true }))
  const invested = Math.max(flow.invested, 0)
  const out = flow.expenses + invested

  // Barra del mese: la pista sono le entrate; dentro, cosa è uscito e cosa resta.
  const scale = Math.max(flow.income, out, 1)
  const pct = (v: number) => `${Math.min(100, Math.max(0, (v / scale) * 100))}%`
  const left = Math.max(flow.income - out, 0)
  const bar = [
    { key: 'necessary', label: 'Necessarie', value: flow.necessary, color: 'var(--flow-necessary)' },
    { key: 'additional', label: 'Extra', value: flow.additional, color: 'var(--flow-additional)' },
    { key: 'invested', label: 'Investite', value: invested, color: 'var(--flow-investment)' },
    { key: 'left', label: 'Ancora disponibili', value: left, color: 'var(--positive-soft)' },
  ].filter((b) => b.value > 0).map((b) => ({ ...b, width: pct(b.value) }))

  // Confronto con il mese scorso allo stesso giorno, e proiezione a fine mese (dal 7° giorno).
  const prev = shiftMonth(cur, -1)
  const sameDay = String(Math.min(dayNum, daysInMonth(prev))).padStart(2, '0')
  const prevToDate = computeFlowSummary(ds, opsBetween(ds.operations, `${prev}-01`, `${prev}-${sameDay}`)).expenses
  const dim = daysInMonth(cur)
  const projected = dayNum >= 7 && dayNum < dim && flow.expenses > 0 ? Math.round((flow.expenses / dayNum) * dim) : null

  // Dove vanno i soldi: prime 4 categorie di spesa, il resto in «Altro».
  const cats = computeCategoryBreakdown(ds, ops, ['necessary', 'additional']).sort((a, b) => b.total - a.total)
  const top = cats.slice(0, 4).map((c) => ({ name: plainName(c.name), full: c.name, total: c.total, color: categoryColor(ledger.state.config, c.name, 'expense') }))
  const rest = cats.slice(4).reduce((n, c) => n + c.total, 0)
  if (rest > 0) top.push({ name: 'Altro', full: 'Altre categorie', total: rest, color: 'var(--border-strong)' })
  const catSum = top.reduce((n, c) => n + c.total, 0) || 1
  const catList = top.map((c) => ({ ...c, width: `${(c.total / catSum) * 100}%`, share: c.total / catSum }))

  // Risparmio degli ultimi 6 mesi (il corrente è parziale): barre sopra/sotto lo zero.
  const flows = computeMonthlyFlows(ds, ds.operations, monthRange(shiftMonth(cur, -5), cur))
  const posMax = Math.max(0, ...flows.map((m) => m.savings))
  const negMax = Math.max(0, ...flows.map((m) => -m.savings))
  const range = posMax + negMax || 1
  const zero = (posMax / range) * 100
  const closed = flows.filter((m) => m.month !== cur && (m.income > 0 || m.necessary + m.additional > 0))
  const avg = closed.length ? Math.round(closed.reduce((n, m) => n + m.savings, 0) / closed.length) : null

  return {
    currency: ds.baseCurrency,
    demo: finance.source === 'demo',
    monthLabel: monthName(cur),
    flow,
    worth,
    bar,
    over: Math.max(out - flow.income, 0),
    prevLabel: monthName(prev),
    pace: prevToDate > 0 ? { prev: prevToDate, diff: flow.expenses - prevToDate, markAt: pct(prevToDate) } : null,
    projected,
    cats: catList,
    catsLabel: `Spese per categoria: ${catList.map((c) => `${c.name} ${formatPercent(c.share, 0)}`).join(', ')}`,
    barLabel: `Delle entrate di ${monthName(cur)}: ${bar.map((b) => `${b.label} ${money(b.value, ds.baseCurrency)}`).join(', ')}`,
    savings: {
      zero: `${zero}%`,
      avg,
      months: flows.map((m) => {
        const h = (Math.abs(m.savings) / range) * 100
        return {
          month: m.month,
          label: monthName(m.month, monthShortFmt),
          current: m.month === cur,
          value: m.savings,
          neg: m.savings < 0,
          top: `${m.savings >= 0 ? zero - h : zero}%`,
          height: `${Math.max(h, m.savings === 0 ? 0 : 2)}%`,
        }
      }),
    },
  }
})
const financeLinks: QuickLink[] = [
  { label: 'Spese del mese', to: { name: 'finance-month' }, icon: 'calendar' },
  { label: 'Panoramica finanze', to: { name: 'finance-dashboard' }, icon: 'dashboard' },
  { label: 'Movimenti', to: { name: 'finance-operations' }, icon: 'list' },
  { label: 'Investimenti', to: { name: 'finance-investments' }, icon: 'trend' },
]
</script>

<template>
  <div class="home">
    <!-- Oggi, per primo: saluto e livello, poi cose da fare, abitudini, giornata e missioni -->
    <section class="hero" aria-label="Oggi">
      <header class="hero__head">
        <div class="hero__text">
          <p class="hero__date">{{ fmtLongDay(today) }}</p>
          <h1>{{ greeting }}</h1>
        </div>
        <ul v-if="!waitingToday" class="rings" aria-label="Avanzamento di oggi">
          <li v-for="r in rings" :key="r.id" class="rings__item" :title="`${r.label}: ${r.total ? `${r.done} su ${r.total}` : 'niente previsto oggi'}`">
            <HomeRing :value="r.value" :color="r.color" :size="58" :stroke="6">
              <UiIcon v-if="r.total && r.done === r.total" name="check" :size="18" class="rings__ok" />
              <template v-else>{{ r.text }}</template>
            </HomeRing>
            <span class="rings__label">{{ r.label }}</span>
            <span class="sr-only">{{ r.total ? `${r.done} su ${r.total}` : 'niente previsto' }}</span>
          </li>
        </ul>
        <RouterLink
          v-if="!waitingToday"
          :to="{ name: 'agenda-rewards' }"
          class="hero__lvl"
          :title="`${game.totalXp} XP · mancano ${game.level.to - game.totalXp} XP al livello ${game.level.level + 1}`"
          :aria-label="`Livello ${game.level.level}, ${game.level.title}: ${game.totalXp} XP. Serie di ${game.streak.days} giornate. Apri i traguardi`"
        >
          <span class="hero__lvl-emoji" aria-hidden="true">{{ game.level.emoji }}</span>
          <span class="hero__lvl-body" aria-hidden="true">
            <span class="hero__lvl-row"><strong>Liv. {{ game.level.level }}</strong><span class="hero__lvl-title">{{ game.level.title }}</span></span>
            <span class="hero__lvl-bar"><span :style="{ width: `${game.level.progress * 100}%` }" /></span>
          </span>
          <span class="hero__lvl-streak" :class="{ 'hero__lvl-streak--off': !game.streak.todayDone }" :title="streakHint" aria-hidden="true">🔥 <strong class="num">{{ game.streak.days }}</strong></span>
        </RouterLink>
      </header>

      <div v-if="waitingToday" class="today today--loading">
        <UiSkeleton variant="list" :count="4" label="Caricamento della giornata…" />
      </div>
      <div v-else class="today">
        <!-- Da fare: ritardi e impegni di oggi, da spuntare -->
        <div class="today__todo">
          <div class="cap">
            <h2>Da fare oggi</h2>
            <span class="cap__meta">{{ todoSummary }}</span>
          </div>
          <ul v-if="todayList.length" class="todos">
            <li v-for="o in todayList" :key="`${o.commitment.id}-${o.date}`" v-context-menu="() => occurrenceMenu(o, () => toggleTask(o))" class="todo" :class="`todo--${o.status}`">
              <button
                v-if="!isEvent(o.commitment)"
                type="button"
                class="check"
                :class="{ 'check--on': o.status === 'done' }"
                :disabled="o.projected"
                :aria-pressed="o.status === 'done'"
                :aria-label="o.status === 'done' ? `Segna «${o.commitment.title}» come da fare` : `Segna «${o.commitment.title}» come fatto`"
                :title="o.projected ? 'Data stimata: si potrà segnare quando sarà la prossima scadenza' : o.status === 'done' ? 'Segna come da fare' : 'Segna come fatto'"
                @click="toggleTask(o)"
              >
                <UiIcon name="check" :size="14" />
              </button>
              <span v-else class="check check--evt" title="Evento" aria-hidden="true"><UiIcon name="calendar" :size="13" /></span>
              <span class="todo__emoji" :style="{ '--c': `var(${categoryOf(o.commitment.category).color})` }" aria-hidden="true">{{ categoryOf(o.commitment.category).emoji }}</span>
              <span class="todo__body">
                <span class="todo__title">{{ o.commitment.title }}</span>
                <span class="todo__meta">{{ todoMeta(o) }}</span>
              </span>
            </li>
          </ul>
          <div v-else class="empty"><UiIcon name="sun" />Niente in programma per oggi.</div>
          <RouterLink :to="{ name: 'agenda-today' }" class="more">
            {{ todayMore ? `Altri ${todayMore} da fare: apri la giornata` : 'Apri la giornata' }}
            <UiIcon name="chevronRight" :size="15" />
          </RouterLink>
        </div>

        <div class="today__side">
          <!-- Abitudini di oggi, da spuntare -->
          <div class="block">
            <div class="cap">
              <h2>Abitudini</h2>
              <span v-if="todayHabits.length" class="cap__meta num">{{ habitsDone }}/{{ todayHabits.length }}</span>
            </div>
            <ul v-if="todayHabits.length" class="chips">
              <li v-for="h in todayHabits" :key="h.id">
                <button type="button" class="chip" :class="{ 'chip--done': habits.isDone(h.id, today) }" :aria-pressed="habits.isDone(h.id, today)" @click="habits.toggle(h.id, today)">
                  <span aria-hidden="true">{{ h.emoji }}</span>{{ h.name }}
                  <UiIcon v-if="habits.isDone(h.id, today)" name="check" :size="13" />
                </button>
              </li>
            </ul>
            <p v-else class="muted small">Nessuna abitudine prevista oggi.</p>
          </div>

          <!-- Check-in della giornata e diario -->
          <div class="block">
            <div class="cap">
              <h2>La giornata</h2>
              <span class="cap__meta num">{{ todayFilled.size }}/{{ SECTIONS.length }}</span>
            </div>
            <ol class="checkin" :aria-label="`${todayFilled.size} sezioni su ${SECTIONS.length} compilate oggi`">
              <li v-for="s in SECTIONS" :key="s.id" class="checkin__step" :class="{ on: todayFilled.has(s.id) }" :title="`${s.label}${todayFilled.has(s.id) ? ' · compilato' : ''}`">
                <span aria-hidden="true">{{ s.emoji }}</span>
              </li>
            </ol>
            <div class="actions">
              <RouterLink :to="{ name: 'agenda-today' }" class="cta"><UiIcon name="edit" :size="16" />{{ dayCta }}</RouterLink>
              <RouterLink :to="{ name: 'agenda-today', query: { nuovo: '1' } }" class="cta cta--soft" :title="todayFilled.has('journal') ? 'Rileggi il diario di oggi' : 'Scrivi il diario di oggi'">
                <UiIcon name="book" :size="16" />Diario
              </RouterLink>
            </div>
          </div>

          <!-- Missioni di oggi: si completano da sole compilando la giornata -->
          <div class="block">
            <div class="cap">
              <h2>Missioni</h2>
              <span class="cap__meta num">{{ questsDone }}/{{ game.today.quests.length }} · +{{ game.today.xp.total }} XP oggi</span>
            </div>
            <ul class="quests">
              <li v-for="q in game.today.quests" :key="q.quest.id" :class="{ done: q.done }">
                <span class="quests__check" aria-hidden="true">{{ q.done ? '✓' : q.quest.emoji }}</span>
                <span class="quests__label">{{ q.quest.label }}</span>
                <span class="quests__xp num">+{{ XP.quest }}</span>
                <span class="sr-only">{{ q.done ? 'completata' : 'da fare' }}</span>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </section>

    <div class="bento">
      <!-- Prossimi giorni -->
      <section class="tile tile--next" style="--mod: var(--series-4)" aria-labelledby="h-next">
        <header class="tile__head">
          <span class="tile__icon" aria-hidden="true"><UiIcon name="calendar" /></span>
          <h2 id="h-next">Prossimi giorni</h2>
          <RouterLink :to="{ name: 'agenda-calendar' }" class="tile__open" aria-label="Apri il calendario"><UiIcon name="arrowUpRight" :size="18" /></RouterLink>
        </header>
        <UiSkeleton v-if="waiting.agenda" variant="list" :count="3" label="Caricamento dell'agenda…" />
        <ol v-if="!waiting.agenda" class="load" aria-label="Impegni nelle prossime due settimane">
          <li v-for="d in load14" :key="d.date">
            <RouterLink :to="{ name: 'agenda-today', query: { giorno: d.date } }" class="load__day" :class="[`lv${d.level}`, { we: d.weekend }]" :title="d.title" :aria-label="d.title">
              <span class="load__l" aria-hidden="true">{{ d.letter }}</span>
              <span class="load__n num" aria-hidden="true">{{ dayNum(d.date) }}</span>
              <span class="load__dots" aria-hidden="true"><i v-for="k in Math.min(d.n, 3)" :key="k" /></span>
            </RouterLink>
          </li>
        </ol>
        <ul v-if="!waiting.agenda && nextList.length" class="events">
          <li v-for="o in nextList" :key="`${o.commitment.id}-${o.date}`" v-context-menu="() => occurrenceMenu(o)">
            <RouterLink
              :to="{ name: 'agenda-today', query: { giorno: o.date } }"
              class="event"
              :class="`event--${o.status}`"
              :title="o.status === 'soon' ? 'Entro il preavviso che hai impostato' : undefined"
            >
              <span class="event__date" aria-hidden="true">
                <strong class="num">{{ dayNum(o.date) }}</strong>
                <span>{{ monthShort(o.date) }}</span>
              </span>
              <span class="event__body">
                <span class="event__title">{{ o.commitment.title }}</span>
                <span class="event__when">{{ relativeDays(o.date, today) }}<template v-if="isEvent(o.commitment)"> · evento</template></span>
              </span>
              <UiIcon name="chevronRight" :size="16" class="event__go" />
            </RouterLink>
          </li>
        </ul>
        <div v-else-if="!waiting.agenda" class="empty"><UiIcon name="sun" />Niente in programma nelle prossime due settimane.</div>
      </section>

      <!-- La tua settimana: benessere e diario -->
      <section class="tile tile--week" style="--mod: var(--series-5)" aria-labelledby="h-week">
        <header class="tile__head">
          <span class="tile__icon" aria-hidden="true"><UiIcon name="sun" /></span>
          <h2 id="h-week">La tua settimana</h2>
          <RouterLink :to="{ name: 'home', hash: '#benessere' }" class="tile__open" aria-label="Vai al riepilogo del benessere"><UiIcon name="arrowDown" :size="18" /></RouterLink>
        </header>
        <UiSkeleton v-if="waiting.journal" variant="lines" :count="5" label="Caricamento del benessere…" />
        <div v-else class="wk">
          <div class="wk__days">
            <ol class="strip" aria-label="Ultimi 7 giorni: sonno e umore">
              <li v-for="d in weekDays" :key="d.date" class="strip__col" :class="{ 'strip__col--today': d.isToday }" :title="d.title">
                <span class="sr-only">{{ d.title }}</span>
                <span class="strip__track" aria-hidden="true">
                  <span class="strip__bar" :class="{ good: (d.min ?? 0) >= 420, none: d.min === null }" :style="{ height: d.min === null ? '4px' : `${(d.min / sleepMax) * 100}%` }" />
                </span>
                <span class="strip__mood" :class="{ on: d.entry }" :style="d.mood ? { background: d.mood.color } : undefined" aria-hidden="true">
                  <template v-if="d.mood">{{ d.mood.emoji }}</template>
                  <UiIcon v-else-if="d.entry" name="check" :size="12" />
                </span>
                <span class="strip__day" aria-hidden="true">{{ d.letter }}</span>
              </li>
            </ol>
            <p class="muted small">
              😴 Ore di sonno, in verde da 7 ore in su · sotto, l'umore del diario ·
              <strong class="num">{{ weekPages }}</strong> {{ weekPages === 1 ? 'pagina' : 'pagine' }} su 7
            </p>
          </div>
          <dl class="kpis">
            <div v-for="k in wellTrends" :key="k.label" class="kpi">
              <dt><span aria-hidden="true">{{ k.emoji }}</span> {{ k.label }}</dt>
              <dd class="num">{{ k.value }}</dd>
              <span v-if="k.hint" class="kpi__hint">{{ k.hint }}</span>
              <HomeSpark :values="k.values" :titles="k.titles" :color="k.color" :min="'min' in k ? k.min : undefined" />
              <span v-if="k.delta" class="kpi__delta" :class="k.delta.tone">{{ k.delta.text }}</span>
            </div>
          </dl>
        </div>
      </section>

      <!-- Obiettivi -->
      <section class="tile tile--goals" style="--mod: var(--series-3)" aria-labelledby="h-goals">
        <header class="tile__head">
          <span class="tile__icon" aria-hidden="true"><UiIcon name="target" /></span>
          <h2 id="h-goals">Obiettivi</h2>
          <RouterLink :to="{ name: 'goals' }" class="tile__open" aria-label="Apri Obiettivi"><UiIcon name="arrowUpRight" :size="18" /></RouterLink>
        </header>
        <UiSkeleton v-if="waiting.goals" variant="list" :count="3" label="Caricamento degli obiettivi…" />
        <template v-else>
          <div class="gsum">
            <HomeRing :value="avgProgress ?? 0" color="var(--series-3)" :size="84" :stroke="9" :label="formatPercent(avgProgress, 0)" />
            <div class="gsum__text">
              <span class="eyebrow">Avanzamento medio</span>
              <span class="gsum__counts"><strong class="num">{{ activeGoals.length }}</strong> attivi · <strong class="num">{{ doneGoals }}</strong> raggiunti</span>
            </div>
          </div>
          <ul v-if="topGoals.length" class="goals">
            <li v-for="g in topGoals" :key="g.goal.id" class="goal">
              <span class="goal__emoji" :style="{ '--area': `var(${g.area.color})` }" aria-hidden="true">{{ g.area.emoji }}</span>
              <div class="goal__body">
                <div class="goal__row">
                  <span class="goal__title">{{ g.goal.title }}</span>
                  <span class="goal__pct num">{{ formatPercent(g.progress, 0) }}</span>
                </div>
                <div class="bar" role="progressbar" :aria-valuenow="Math.round(g.progress * 100)" aria-valuemin="0" aria-valuemax="100" :aria-label="g.goal.title">
                  <span :style="{ width: `${g.progress * 100}%`, background: `var(${g.area.color})` }" />
                </div>
                <span v-if="g.auto" class="goal__auto" :class="AUTO_STATUS[g.auto.current.status].tone">
                  <i aria-hidden="true" />{{ autoLine(g.auto) }}
                </span>
                <span v-else-if="g.next" class="goal__next">{{ g.next.title }}<template v-if="g.next.due"> · {{ fmtShortDay(g.next.due) }}</template></span>
              </div>
            </li>
          </ul>
          <div v-else class="empty"><UiIcon name="flag" />Nessun obiettivo attivo.</div>
        </template>
      </section>

      <!-- Finanze -->
      <section class="tile tile--fin" style="--mod: var(--series-8)" aria-labelledby="h-fin">
        <header class="tile__head">
          <span class="tile__icon" aria-hidden="true"><UiIcon name="wallet" /></span>
          <h2 id="h-fin">Finanze</h2>
          <RouterLink to="/finanze" class="tile__open" aria-label="Apri Finanze"><UiIcon name="arrowUpRight" :size="18" /></RouterLink>
        </header>

        <div v-if="fin" class="fin">
          <!-- 1. Com'è andato il mese finora: un numero e una barra -->
          <div class="fin__now">
            <div class="fin__head">
              <span class="eyebrow">{{ fin.monthLabel }}, fino a oggi</span>
              <span v-if="fin.demo" class="tag">Dati dimostrativi</span>
            </div>

            <div class="fin__hero">
              <div class="fin__save">
                <span class="fin__big num" :class="fin.flow.savings >= 0 ? 'pos' : 'neg'">{{ money(fin.flow.savings, fin.currency, true) }}</span>
                <span class="fin__caption">{{ fin.flow.savings >= 0 ? 'messi da parte' : 'spesi più di quanto è entrato' }}</span>
              </div>
              <dl class="fin__io">
                <div><dt><i class="dot" style="background: var(--flow-income)" />Entrate</dt><dd class="num">{{ money(fin.flow.income, fin.currency) }}</dd></div>
                <div><dt><i class="dot" style="background: var(--flow-necessary)" />Spese</dt><dd class="num">{{ money(fin.flow.expenses, fin.currency) }}</dd></div>
              </dl>
            </div>

            <div class="mbar">
              <div class="mbar__track" role="img" :aria-label="fin.barLabel">
                <span v-for="b in fin.bar" :key="b.key" :style="{ width: b.width, background: b.color }" :title="`${b.label}: ${money(b.value, fin.currency)}`" />
              </div>
              <span
                v-if="fin.pace"
                class="mbar__mark"
                :style="{ left: fin.pace.markAt }"
                :title="`Spese di ${fin.prevLabel} allo stesso giorno: ${money(fin.pace.prev, fin.currency)}`"
              />
            </div>
            <ul class="mlegend">
              <li v-for="b in fin.bar" :key="b.key"><i class="dot" :style="{ background: b.color }" />{{ b.label }} <strong class="num">{{ money(b.value, fin.currency) }}</strong></li>
              <li v-if="fin.pace"><i class="mlegend__mark" />{{ fin.prevLabel }} allo stesso giorno</li>
            </ul>

            <ul class="fin__notes">
              <li v-if="fin.pace" :class="fin.pace.diff <= 0 ? 'good' : 'bad'">
                <UiIcon :name="fin.pace.diff <= 0 ? 'check' : 'alert'" :size="15" />
                <span>
                  <strong class="num">{{ money(Math.abs(fin.pace.diff), fin.currency) }}</strong>
                  {{ fin.pace.diff <= 0 ? 'di spese in meno' : 'di spese in più' }} rispetto a {{ fin.prevLabel }} allo stesso giorno
                </span>
              </li>
              <li v-if="fin.over > 0" class="bad">
                <UiIcon name="alert" :size="15" />
                <span>Le uscite superano le entrate di <strong class="num">{{ money(fin.over, fin.currency) }}</strong></span>
              </li>
              <li v-if="fin.projected">
                <UiIcon name="trend" :size="15" />
                <span>A questo ritmo, a fine mese circa <strong class="num">{{ money(fin.projected, fin.currency) }}</strong> di spese</span>
              </li>
            </ul>
          </div>

          <div class="fin__cols">
            <!-- 2. Dove vanno i soldi: una barra divisa per categoria -->
            <div class="cats">
              <span class="eyebrow">Dove vanno i soldi</span>
              <template v-if="fin.cats.length">
                <div class="cats__bar" role="img" :aria-label="fin.catsLabel">
                  <span v-for="c in fin.cats" :key="c.full" :style="{ width: c.width, background: c.color }" :title="`${c.full}: ${money(c.total, fin.currency)}`" />
                </div>
                <ul>
                  <li v-for="c in fin.cats" :key="c.full" :title="c.full">
                    <i class="dot" :style="{ background: c.color }" />
                    <span class="cats__name">{{ c.name }}</span>
                    <span class="cats__pct num">{{ formatPercent(c.share, 0) }}</span>
                    <strong class="cats__val num">{{ money(c.total, fin.currency) }}</strong>
                  </li>
                </ul>
              </template>
              <p v-else class="muted small">Ancora nessuna spesa questo mese.</p>
            </div>

            <!-- 3. Risparmio mese per mese -->
            <div class="sav">
              <div class="sav__head">
                <span class="eyebrow">Risparmio, ultimi 6 mesi</span>
                <span v-if="fin.savings.avg !== null" class="sav__avg">media <strong class="num" :class="fin.savings.avg >= 0 ? 'pos' : 'neg'">{{ money(fin.savings.avg, fin.currency, true) }}</strong>/mese</span>
              </div>
              <ol class="sav__plot" :style="{ '--zero': fin.savings.zero }">
                <li v-for="m in fin.savings.months" :key="m.month" :class="{ 'is-current': m.current }" :title="`${m.label}${m.current ? ' (in corso)' : ''}: ${money(m.value, fin.currency, true)}`">
                  <span class="sav__bar" :class="{ 'is-neg': m.neg }" :style="{ top: m.top, height: m.height }" />
                  <span class="sr-only">{{ m.label }}: {{ money(m.value, fin.currency, true) }}</span>
                </li>
              </ol>
              <ol class="sav__labels" aria-hidden="true">
                <li v-for="m in fin.savings.months" :key="m.month" :class="{ 'is-current': m.current }">{{ m.label }}</li>
              </ol>
            </div>
          </div>

          <!-- 4. Patrimonio, in una riga -->
          <div class="fin__worth">
            <span>Patrimonio netto <strong class="num">{{ money(fin.worth.netWorth, fin.currency) }}</strong></span>
            <span class="fin__worth-split">
              <span><i class="dot" style="background: var(--series-5)" />Liquidità <span class="num">{{ money(fin.worth.liquidity, fin.currency) }}</span></span>
              <span><i class="dot" style="background: var(--flow-investment)" />Investimenti <span class="num">{{ money(fin.worth.investments, fin.currency) }}</span></span>
            </span>
          </div>
        </div>
        <UiSkeleton v-else-if="waiting.finance" variant="lines" :count="4" label="Caricamento delle finanze…" />
        <div v-else class="empty">
          <UiIcon name="wallet" />
          {{ finance.loading ? 'Le finanze arrivano appena il database risponde.' : 'Nessun dato finanziario.' }}
        </div>

        <nav class="links" aria-label="Pagine Finanze">
          <RouterLink v-for="l in financeLinks" :key="l.label" :to="l.to" class="link"><UiIcon :name="l.icon" :size="15" />{{ l.label }}</RouterLink>
        </nav>
      </section>
    </div>

    <!-- Benessere: medie, costanza, sonno, peso e motivi di gratitudine, per periodo -->
    <section id="benessere" class="wbh" aria-labelledby="h-wb">
      <header class="wbh__head">
        <span class="wbh__icon" aria-hidden="true"><UiIcon name="trend" /></span>
        <h2 id="h-wb">Benessere</h2>
        <RouterLink :to="{ name: 'agenda-journal' }" class="wbh__link"><UiIcon name="book" :size="15" />Diario</RouterLink>
      </header>
      <UiSkeleton v-if="waiting.journal" variant="page" label="Caricamento del benessere…" />
      <WellbeingOverview v-else />
    </section>

    <!-- Una spunta dalla Home può far salire di livello: si festeggia qui, non alla prossima apertura dell'agenda. -->
    <GameCelebration />
  </div>
</template>

<style scoped>
.home { display: flex; flex-direction: column; gap: var(--space-4); }

.eyebrow { font-size: 0.76rem; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-muted); }
.dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 6px; flex: none; }
.tag { align-self: flex-start; padding: 2px 10px; border-radius: 999px; background: var(--surface-2); color: var(--text-secondary); font-size: 0.76rem; font-weight: 600; }
.tag--pos { background: var(--positive-soft); color: var(--positive-strong); }
.tag--neg { background: var(--negative-soft); color: var(--negative); }
.empty { display: flex; align-items: center; gap: 10px; padding: 18px; border-radius: var(--radius-sm); background: var(--surface-2); color: var(--text-muted); font-size: 0.88rem; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.bar { height: 6px; border-radius: 999px; background: var(--grid); overflow: hidden; }
.bar span { display: block; height: 100%; border-radius: inherit; transition: width 0.6s var(--ease-out); transform-origin: left; animation: home-grow 0.9s var(--ease-out) 0.15s backwards; }
@keyframes home-grow { from { transform: scaleX(0); } }

/* ---- Oggi: riquadro di benvenuto con la giornata dentro ---- */
.hero {
  container-type: inline-size;
  position: relative;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  padding: 26px 28px 28px;
  border-radius: var(--radius-lg);
  background: linear-gradient(135deg, var(--brand) 0%, var(--brand-tile) 55%, var(--brand-soft) 100%);
  color: var(--on-brand);
  animation: rise-in var(--dur-slow) var(--ease-out) backwards;
}
.hero::after {
  content: '';
  position: absolute;
  right: -60px;
  top: -80px;
  width: 260px;
  height: 260px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.28);
  pointer-events: none;
}
/* Tutto sopra il cerchio decorativo (::after), che altrimenti lo sbiadisce. */
.hero > * { position: relative; z-index: 1; }
.hero__head { display: flex; justify-content: space-between; align-items: flex-end; gap: var(--space-3) var(--space-5); flex-wrap: wrap; }
.hero__text { display: flex; flex-direction: column; gap: 4px; }
.hero__date { font-size: 0.9rem; font-weight: 500; opacity: 0.8; }
.hero h1 { font-size: clamp(1.7rem, 2.8vw, 2.4rem); font-weight: 500; letter-spacing: -0.035em; }

/* Livello e serie: porta ai traguardi. */
.hero__lvl {
  display: flex; align-items: center; gap: 10px; min-width: 0; max-width: 100%; padding: 6px 14px 6px 6px; border-radius: 999px;
  background: rgba(255, 255, 255, 0.7); color: var(--on-brand); backdrop-filter: blur(6px);
  transition: background 0.15s ease, transform 0.15s ease;
}
.hero__lvl:hover { background: #fff; text-decoration: none; transform: translateY(-1px); }
.hero__lvl:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.hero__lvl-emoji { width: 36px; height: 36px; border-radius: 50%; display: grid; place-items: center; background: var(--brand-soft); font-size: 1.15rem; flex: none; }
.hero__lvl-body { display: flex; flex-direction: column; gap: 5px; min-width: 110px; }
.hero__lvl-row { display: flex; align-items: baseline; gap: 6px; font-size: 0.84rem; white-space: nowrap; min-width: 0; }
.hero__lvl-row strong { font-weight: 650; }
.hero__lvl-title { opacity: 0.75; overflow: hidden; text-overflow: ellipsis; }
.hero__lvl-bar { height: 6px; border-radius: 999px; background: color-mix(in srgb, var(--on-brand) 14%, transparent); overflow: hidden; }
.hero__lvl-bar span { display: block; height: 100%; border-radius: inherit; background: linear-gradient(90deg, var(--series-6), var(--series-4)); transform-origin: left; animation: home-grow 0.9s var(--ease-out) 0.15s backwards; }
.hero__lvl-streak { padding-left: 10px; border-left: 1px solid color-mix(in srgb, var(--on-brand) 18%, transparent); font-size: 0.9rem; white-space: nowrap; }
.hero__lvl-streak strong { font-weight: 650; }
.hero__lvl-streak--off { filter: grayscale(1); opacity: 0.7; }

/* La giornata: a sinistra le cose da fare, a destra abitudini, check-in e missioni. */
.today {
  --mod: var(--series-5);
  --mod-soft: color-mix(in srgb, var(--mod) 13%, var(--surface));
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--text-primary);
  box-shadow: 0 8px 24px rgba(23, 34, 32, 0.08);
}
.today--loading { display: block; padding: 20px 22px; }
.today__todo, .today__side { display: flex; flex-direction: column; min-width: 0; padding: 20px 22px; }
.today__todo { gap: 10px; }
.today__side { gap: 16px; border-left: 1px solid var(--border); }
.block { display: flex; flex-direction: column; gap: 10px; }
.block + .block { padding-top: 16px; border-top: 1px solid var(--border); }
.cap { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.cap h2 { font-size: 0.98rem; font-weight: 600; }
.cap__meta { font-size: 0.8rem; color: var(--text-muted); text-align: right; }
@container (max-width: 720px) {
  .today { grid-template-columns: minmax(0, 1fr); }
  .today__side { border-left: 0; border-top: 1px solid var(--border); }
}

/* Righe da spuntare. */
.todos { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.todo { display: flex; align-items: center; gap: 12px; padding: 9px 2px; border-bottom: 1px solid var(--border); min-width: 0; }
.todo:last-child { border-bottom: 0; }
.todo__emoji { width: 32px; height: 32px; border-radius: 10px; display: grid; place-items: center; flex: none; font-size: 1rem; background: color-mix(in srgb, var(--c) 16%, transparent); }
.todo__body { display: flex; flex-direction: column; min-width: 0; }
.todo__title { font-weight: 550; font-size: 0.92rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; transition: color 0.2s ease; }
.todo__meta { font-size: 0.78rem; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.todo--overdue .todo__meta { color: var(--negative); font-weight: 550; }
.todo--done .todo__title { color: var(--text-muted); text-decoration: line-through; }
.check {
  width: 24px; height: 24px; border-radius: 50%; flex: none; display: grid; place-items: center;
  border: 1.5px solid var(--border-strong); background: var(--surface); color: transparent; cursor: pointer;
  transition: border-color 0.15s ease, color 0.15s ease, background 0.15s ease, transform 0.2s var(--ease-spring);
}
.check:hover:not(:disabled) { border-color: var(--positive); color: var(--positive); transform: scale(1.08); }
.check:active:not(:disabled) { transform: scale(0.88); }
.check:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.check:disabled { cursor: default; border-style: dashed; }
.check--on, .check--on:hover:not(:disabled) { background: var(--positive); border-color: var(--positive); color: #fff; }
.todo--overdue .check { border-color: var(--negative); }
.check--evt { border: 0; border-radius: 7px; background: var(--surface-2); color: var(--text-secondary); cursor: default; }
.more { align-self: flex-start; display: inline-flex; align-items: center; gap: 4px; margin-top: auto; padding-top: 4px; font-size: 0.84rem; font-weight: 600; color: var(--text-secondary); }
.more:hover { color: var(--text-primary); text-decoration: none; }

/* Abitudini da spuntare. */
.chips { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
.chip {
  display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; border: 0; border-radius: 999px;
  background: var(--surface-2); font: inherit; font-size: 0.82rem; color: var(--text-secondary); cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease, transform 0.2s var(--ease-spring);
}
.chip:hover { background: color-mix(in srgb, var(--mod) 10%, var(--surface-2)); color: var(--text-primary); }
.chip:active { transform: scale(0.95); }
.chip:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.chip--done, .chip--done:hover { background: var(--mod-soft); color: var(--positive-strong); }

/* Check-in della giornata. */
.checkin { list-style: none; margin: 0; padding: 0; display: flex; gap: 5px; flex-wrap: wrap; }
.checkin__step { width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; font-size: 0.95rem; background: var(--surface-2); filter: grayscale(1); opacity: 0.5; }
.checkin__step.on { filter: none; opacity: 1; background: var(--positive-soft); box-shadow: inset 0 0 0 2px var(--positive); }
.actions { display: flex; gap: 8px; flex-wrap: wrap; }
.cta {
  flex: 3 1 auto; display: flex; align-items: center; justify-content: center; gap: 8px; padding: 10px 16px; border-radius: 999px;
  background: var(--mod-soft); color: var(--text-primary); font-weight: 600; font-size: 0.88rem; white-space: nowrap;
  transition: background 0.15s ease;
}
.cta:hover { background: color-mix(in srgb, var(--mod) 22%, var(--surface)); text-decoration: none; }
.cta :deep(svg) { color: var(--mod); }
/* Se non c'è posto va a capo e occupa tutta la riga, come il pulsante principale. */
.cta--soft { flex-grow: 1; background: var(--surface-2); }
.cta--soft:hover { background: color-mix(in srgb, var(--mod) 12%, var(--surface-2)); }

/* Missioni. */
.quests { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.quests li { display: flex; align-items: center; gap: 10px; font-size: 0.86rem; }
.quests__check { width: 26px; height: 26px; border-radius: 50%; display: grid; place-items: center; background: var(--surface-2); flex: none; font-size: 0.85rem; }
.quests__label { flex: 1; min-width: 0; }
.quests__xp { font-size: 0.78rem; font-weight: 600; color: var(--text-muted); }
.quests li.done .quests__check { background: var(--positive); color: #fff; font-weight: 700; }
.quests li.done .quests__label { text-decoration: line-through; color: var(--text-muted); }
.quests li.done .quests__xp { color: var(--positive); }

/* ---- Griglia dei riquadri ---- */
.bento {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  grid-template-areas:
    'next week week'
    'goals fin fin';
  gap: var(--space-4);
}
.tile--next { grid-area: next; }
.tile--week { grid-area: week; }
.tile--goals { grid-area: goals; }
.tile--fin { grid-area: fin; }

.tile {
  container-type: inline-size;
  --mod-soft: color-mix(in srgb, var(--mod) 13%, var(--surface));
  background: var(--surface);
  border-radius: var(--radius-lg);
  padding: 22px 24px;
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  min-width: 0;
  box-shadow: var(--shadow);
  transition: box-shadow var(--dur) var(--ease-out), transform var(--dur) var(--ease-out);
  animation: rise-in var(--dur-slow) var(--ease-out) backwards;
}
.tile:nth-child(1) { animation-delay: 50ms; }
.tile:nth-child(2) { animation-delay: 100ms; }
.tile:nth-child(3) { animation-delay: 150ms; }
.tile:nth-child(n + 4) { animation-delay: 200ms; }
.tile:hover { transform: translateY(-3px); box-shadow: 0 14px 34px rgba(23, 34, 32, 0.08); }
.tile__icon { transition: transform 0.35s var(--ease-spring); }
.tile:hover .tile__icon { transform: rotate(-8deg) scale(1.08); }
.tile__open :deep(svg) { transition: transform 0.25s var(--ease-spring); }
.tile__open:hover :deep(svg) { transform: translateX(3px); }
.tile__head { display: flex; align-items: center; gap: var(--space-3); }
.tile__head h2 { flex: 1; font-size: 1.05rem; }
.tile__icon { display: grid; place-items: center; width: 38px; height: 38px; border-radius: 12px; background: var(--mod-soft); color: var(--mod); flex: none; }
.tile__open { display: grid; place-items: center; width: 34px; height: 34px; border-radius: 50%; color: var(--text-muted); transition: background 0.15s ease, color 0.15s ease; }
.tile__open:hover { background: var(--mod-soft); color: var(--mod); text-decoration: none; }

/* ---- Prossimi giorni ---- */
.events { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
.event { display: flex; align-items: center; gap: var(--space-3); padding: 6px; border-radius: var(--radius-sm); color: inherit; transition: background 0.15s ease; }
.event:hover { background: var(--surface-2); text-decoration: none; }
.event:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.event__date { display: flex; flex-direction: column; align-items: center; justify-content: center; width: 44px; height: 46px; border-radius: 12px; background: var(--surface-2); flex: none; line-height: 1.1; }
.event__date strong { font-size: 1.05rem; font-weight: 600; }
.event__date span { font-size: 0.68rem; text-transform: uppercase; color: var(--text-muted); letter-spacing: 0.04em; }
.event--soon .event__date { background: var(--warning-soft); color: var(--status-warning); }
.event--soon .event__date span { color: inherit; }
.event__body { display: flex; flex-direction: column; min-width: 0; flex: 1; }
.event__title { font-weight: 550; font-size: 0.9rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.event__when { font-size: 0.78rem; color: var(--text-muted); }
.event__go { flex: none; color: var(--text-muted); opacity: 0; transition: opacity 0.15s ease, transform 0.2s var(--ease-spring); }
.event:hover .event__go, .event:focus-visible .event__go { opacity: 1; transform: translateX(2px); }

/* ---- La tua settimana ---- */
/* Sopra i giorni (si allungano fino a riempire il riquadro, alto quanto il vicino), sotto le medie in una fila. */
.wk { display: flex; flex-direction: column; gap: var(--space-4); flex: 1; }
.wk__days { flex: 1; display: flex; flex-direction: column; gap: 10px; padding: 18px; border-radius: var(--radius); background: var(--mod-soft); min-width: 0; }
.strip { flex: 1; list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px; }
.strip__col { display: flex; flex-direction: column; align-items: center; gap: 6px; min-width: 0; }
.strip__track { flex: 1; min-height: 72px; width: 100%; display: flex; align-items: flex-end; justify-content: center; }
.strip__bar { width: min(100%, 24px); border-radius: 4px 4px 2px 2px; background: color-mix(in srgb, var(--mod) 45%, var(--surface)); transform-origin: bottom; animation: home-rise 0.8s var(--ease-out) 0.15s backwards; }
.strip__bar.good { background: var(--mod); }
.strip__bar.none { background: var(--border-strong); }
@keyframes home-rise { from { transform: scaleY(0); } }
.strip__mood { width: 30px; height: 30px; max-width: 100%; border-radius: 50%; display: grid; place-items: center; font-size: 0.9rem; border: 2px dashed var(--border-strong); color: var(--mod); }
.strip__mood.on { border: 0; background: var(--surface); }
.strip__day { font-size: 0.7rem; font-weight: 600; color: var(--text-muted); }
.strip__col--today .strip__day { color: var(--text-primary); }
.strip__col--today .strip__mood { box-shadow: 0 0 0 2px var(--mod-soft), 0 0 0 4px var(--mod); }
.kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(96px, 1fr)); gap: 8px; margin: 0; }
.kpi { display: flex; flex-direction: column; gap: 2px; padding: 12px; border-radius: var(--radius-sm); background: var(--surface-2); min-width: 0; }
.kpi dt { font-size: 0.76rem; color: var(--text-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.kpi dd { margin: 0; font-size: 1.3rem; font-weight: 500; letter-spacing: -0.02em; }
.kpi__hint { font-size: 0.72rem; color: var(--text-muted); }
.kpi__delta { font-size: 0.72rem; font-weight: 600; color: var(--text-secondary); margin-top: 2px; }
.kpi__delta.pos { color: var(--positive-strong); }
.kpi__delta.neg { color: var(--negative); }

/* ---- Prossime due settimane: carico per giorno ---- */
.load { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px; }
.load__day {
  display: flex; flex-direction: column; align-items: center; gap: 1px; padding: 5px 0 6px; border-radius: 10px;
  background: var(--surface-2); color: var(--text-secondary); line-height: 1.1; transition: transform 0.15s var(--ease-spring), box-shadow 0.15s ease;
}
.load__day:hover { text-decoration: none; transform: translateY(-2px); box-shadow: 0 0 0 1.5px var(--mod); }
.load__day:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.load__day.we { background: color-mix(in srgb, var(--surface-2) 60%, var(--surface)); }
.load__day.lv1 { background: color-mix(in srgb, var(--mod) 18%, var(--surface)); color: var(--text-primary); }
.load__day.lv2 { background: color-mix(in srgb, var(--mod) 38%, var(--surface)); color: var(--text-primary); }
.load__day.lv3 { background: color-mix(in srgb, var(--mod) 62%, var(--surface)); color: var(--text-primary); }
.load__l { font-size: 0.62rem; font-weight: 600; text-transform: uppercase; opacity: 0.75; }
.load__n { font-size: 0.86rem; font-weight: 600; }
.load__dots { display: flex; gap: 2px; height: 4px; }
.load__dots i { width: 4px; height: 4px; border-radius: 50%; background: var(--text-primary); opacity: 0.7; }

/* ---- Anelli di oggi ---- */
.rings { list-style: none; margin: 0 0 0 auto; padding: 0; display: flex; gap: 14px; }
.rings__item { display: flex; flex-direction: column; align-items: center; gap: 4px; }
.rings__item :deep(.ring) { background: rgba(255, 255, 255, 0.7); border-radius: 50%; }
.rings__item :deep(.ring__track) { stroke: color-mix(in srgb, var(--on-brand) 12%, transparent); }
.rings__ok { color: var(--positive-strong); }
.rings__label { font-size: 0.74rem; font-weight: 600; opacity: 0.85; }

/* ---- Riepilogo obiettivi: anello dell'avanzamento medio ---- */
.gsum { display: flex; align-items: center; gap: var(--space-4); padding: 14px 16px; border-radius: var(--radius); background: var(--mod-soft); }
.gsum :deep(.ring__label) { font-size: 1.05rem; }
.gsum__text { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.gsum__counts { font-size: 0.86rem; color: var(--text-secondary); }
.gsum__counts strong { font-size: 1.1rem; font-weight: 600; color: var(--text-primary); }
.goal__auto { display: inline-flex; align-items: center; gap: 6px; font-size: 0.76rem; color: var(--text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.goal__auto i { width: 8px; height: 8px; border-radius: 50%; background: var(--text-muted); flex: none; }
.goal__auto.pos i { background: var(--positive); }
.goal__auto.warn i { background: var(--status-warning); }
.goal__auto.neg i { background: var(--negative); }

/* ---- Obiettivi ---- */
.goals { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--space-3); }
.goal { display: flex; gap: var(--space-3); align-items: flex-start; }
.goal__emoji { display: grid; place-items: center; width: 36px; height: 36px; border-radius: 11px; background: color-mix(in srgb, var(--area) 15%, var(--surface)); flex: none; font-size: 1.05rem; }
.goal__body { display: flex; flex-direction: column; gap: 5px; flex: 1; min-width: 0; }
.goal__row { display: flex; justify-content: space-between; gap: var(--space-2); }
.goal__title { font-weight: 550; font-size: 0.9rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.goal__pct { font-size: 0.82rem; color: var(--text-secondary); font-weight: 550; }
.goal__next { font-size: 0.76rem; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* ---- Finanze ---- */
.fin { display: flex; flex-direction: column; gap: var(--space-5); }
.fin__now { display: flex; flex-direction: column; gap: 12px; }
.fin__head { display: flex; justify-content: space-between; align-items: center; gap: var(--space-2); }
.fin__hero { display: flex; justify-content: space-between; align-items: flex-end; gap: var(--space-4); flex-wrap: wrap; }
.fin__save { display: flex; flex-direction: column; min-width: 0; }
.fin__big { font-size: clamp(2rem, 3.4vw, 2.7rem); font-weight: 600; letter-spacing: -0.04em; line-height: 1.05; white-space: nowrap; }
.fin__big.pos { color: var(--positive-strong); }
.fin__caption { font-size: 0.86rem; color: var(--text-secondary); }
.fin__io { display: flex; gap: var(--space-5); margin: 0; }
.fin__io dt { display: flex; align-items: center; font-size: 0.78rem; color: var(--text-secondary); }
.fin__io dd { margin: 2px 0 0; font-size: 1.1rem; font-weight: 550; letter-spacing: -0.02em; white-space: nowrap; }

.mbar { position: relative; padding: 4px 0; }
.mbar__track { display: flex; gap: 2px; height: 16px; border-radius: 6px; background: var(--grid); overflow: hidden; }
.mbar__track span { height: 100%; transform-origin: left; animation: home-grow 0.9s var(--ease-out) 0.15s backwards; }
.mbar__mark { position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px; border-radius: 2px; background: var(--text-primary); box-shadow: 0 0 0 2px var(--surface); }
.mlegend { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 4px 16px; font-size: 0.78rem; color: var(--text-secondary); }
.mlegend li { display: inline-flex; align-items: center; gap: 4px; }
.mlegend strong { font-weight: 600; color: var(--text-primary); }
.mlegend__mark { width: 2px; height: 12px; margin-right: 4px; border-radius: 2px; background: var(--text-primary); }

.fin__notes { list-style: none; margin: 2px 0 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.fin__notes li { display: flex; align-items: flex-start; gap: 8px; padding: 8px 12px; border-radius: var(--radius-sm); background: var(--surface-2); font-size: 0.84rem; color: var(--text-secondary); }
.fin__notes li :deep(svg) { flex: none; margin-top: 2px; color: var(--text-muted); }
.fin__notes li.good { background: var(--positive-soft); }
.fin__notes li.good :deep(svg) { color: var(--positive-strong); }
.fin__notes li.bad { background: var(--negative-soft); }
.fin__notes li.bad :deep(svg) { color: var(--negative); }
.fin__notes strong { color: var(--text-primary); font-weight: 600; }

.fin__cols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: var(--space-5); padding-top: var(--space-4); border-top: 1px solid var(--border); }
.cats, .sav { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.cats__bar { display: flex; gap: 2px; height: 10px; border-radius: 5px; overflow: hidden; }
.cats__bar span { height: 100%; transform-origin: left; animation: home-grow 0.9s var(--ease-out) 0.15s backwards; }
.cats ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.cats li { display: flex; align-items: center; gap: 2px; font-size: 0.82rem; }
.cats__name { flex: 1; min-width: 0; color: var(--text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cats__pct { width: 3.2em; text-align: right; color: var(--text-muted); }
.cats__val { min-width: 5.5em; text-align: right; font-weight: 600; white-space: nowrap; }

.sav__head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.sav__avg { font-size: 0.78rem; color: var(--text-muted); }
.sav__avg strong { font-weight: 600; }
.sav__plot, .sav__labels { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 8px; }
.sav__plot { position: relative; height: 96px; }
.sav__plot::after { content: ''; position: absolute; left: 0; right: 0; top: var(--zero); height: 1px; background: var(--border-strong); }
.sav__plot li { position: relative; }
.sav__bar { position: absolute; left: 50%; width: min(22px, 100%); transform: translateX(-50%); border-radius: 4px; background: var(--positive); }
.sav__bar.is-neg { background: var(--negative); }
.is-current .sav__bar { opacity: 0.55; }
.sav__labels li { text-align: center; font-size: 0.72rem; color: var(--text-muted); text-transform: capitalize; }
.sav__labels li.is-current { color: var(--text-primary); font-weight: 600; }

.fin__worth { display: flex; justify-content: space-between; align-items: center; gap: 6px 16px; flex-wrap: wrap; padding: 12px 16px; border-radius: var(--radius-sm); background: var(--mod-soft); font-size: 0.86rem; color: var(--text-secondary); }
.fin__worth strong { margin-left: 4px; font-size: 1.05rem; font-weight: 600; color: var(--text-primary); }
.fin__worth-split { display: flex; flex-wrap: wrap; gap: 4px 16px; font-size: 0.8rem; }
.fin__worth-split > span { display: inline-flex; align-items: center; gap: 2px; }
.fin__worth-split .num { color: var(--text-primary); font-weight: 550; }
.links { display: flex; flex-wrap: wrap; gap: 6px; margin-top: auto; }
.link {
  display: inline-flex; align-items: center; gap: 6px; padding: 7px 12px; border-radius: 999px;
  background: var(--surface-2); font-size: 0.82rem; font-weight: 550; color: var(--text-secondary);
  transition: background 0.15s ease, color 0.15s ease;
}
.link:hover { background: var(--mod-soft); color: var(--text-primary); text-decoration: none; }
.link :deep(svg) { color: var(--mod); }

/* Riquadri stretti (in base alla loro larghezza, non a quella della finestra): le due metà vanno una sotto l'altra. */
@container (max-width: 600px) {
  .fin__cols { grid-template-columns: minmax(0, 1fr); }
}
@container (max-width: 420px) {
  .fin__io dd { font-size: 1rem; }
}

/* ---- Benessere ---- */
.wbh { display: flex; flex-direction: column; gap: var(--space-4); margin-top: var(--space-2); scroll-margin-top: 16px; }
.wbh__head { display: flex; align-items: center; gap: var(--space-3); }
.wbh__head h2 { flex: 1; font-size: 1.25rem; }
.wbh__icon { display: grid; place-items: center; width: 38px; height: 38px; border-radius: 12px; flex: none; background: color-mix(in srgb, var(--series-1) 13%, var(--surface)); color: var(--series-1); }
.wbh__link { display: inline-flex; align-items: center; gap: 6px; padding: 7px 12px; border-radius: 999px; background: var(--surface); color: var(--text-secondary); font-size: 0.85rem; font-weight: 500; }
.wbh__link:hover { color: var(--text-primary); text-decoration: none; }

/* ---- Responsive ---- */
@media (max-width: 1200px) {
  .bento {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-template-areas:
      'next goals'
      'week week'
      'fin fin';
  }
}
@media (max-width: 760px) {
  .bento { grid-template-columns: minmax(0, 1fr); grid-template-areas: none; }
  .tile--next, .tile--week, .tile--goals, .tile--fin { grid-area: auto; }
  .hero { padding: 22px 16px 16px; border-radius: 22px; }
  .today__todo, .today__side { padding: 16px; }
  .rings { margin: 0; width: 100%; justify-content: space-around; }
}
@media (max-width: 480px) {
  .tile { padding: 16px; }
  .strip__mood { width: 28px; height: 28px; font-size: 0.85rem; }
}
@media (prefers-reduced-motion: reduce) {
  .hero__lvl, .tile, .bar span, .check, .chip { transition: none; }
  .hero__lvl-bar span, .strip__bar, .mbar__track span, .cats__bar span { animation: none; }
  .load__day { transition: none; }
}
</style>
