<script setup lang="ts">
/** Home: un riepilogo di ogni modulo con collegamenti diretti alle sue pagine. */
import { computed, onMounted } from 'vue'
import UiIcon from '@/core/ui/UiIcon.vue'
import UiSkeleton from '@/core/ui/UiSkeleton.vue'
import { toast } from '@/core/ui/toast'
import { awaitingFirstLoad } from '@/core/db/tableSync'
import type { IconName } from '@/core/ui/icons'
import { addDaysTo, fmtLongDay, fmtMonthYear, fmtShortDay, isoWeekday, relativeDays, todayDay, WEEKDAY_LETTERS } from '@/core/utils/dates'
import { formatMoney, formatPercent } from '@/core/utils/format'
import { useFinanceStore } from '@/modules/finance/store/financeStore'
import { computeAccountBalances, computeFlowSummary, computeNetWorth } from '@/modules/finance/domain'
import { useAgendaStore } from '@/modules/agenda/store/agendaStore'
import { isEvent, type Occurrence } from '@/modules/agenda/domain/recurrence'
import GameCelebration from '@/modules/agenda/components/game/GameCelebration.vue'
import { useGoalsStore } from '@/modules/goals/store'
import { areaOf, goalProgress, nextMilestone } from '@/modules/goals/domain'
import { useHabitsStore } from '@/modules/habits/store'
import { isDueOn, isPeriodic, streak } from '@/modules/habits/domain'
import { useDayStore } from '@/modules/agenda/store/dayStore'
import { useGameStore } from '@/modules/agenda/store/gameStore'
import { MOODS, SECTIONS, filledSections, fmtDuration, sleepMinutes, summarize } from '@/modules/agenda/domain/daylog'
import { TIERS, goalText } from '@/modules/agenda/domain/gamification'

const finance = useFinanceStore()
const agenda = useAgendaStore()
const goals = useGoalsStore()
const habits = useHabitsStore()
const journal = useDayStore()
const game = useGameStore()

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
const greeting = computed(() => {
  const h = new Date().getHours()
  return h < 5 ? 'Buonanotte' : h < 13 ? 'Buongiorno' : h < 18 ? 'Buon pomeriggio' : 'Buonasera'
})

interface QuickLink {
  label: string
  to: string | { name: string }
  icon: IconName
}

// ---- Finanze ----------------------------------------------------------------
const fin = computed(() => {
  const ds = finance.hasData ? finance.dataset : null
  if (!ds) return null
  const day = todayDay()
  const ops = ds.operations.filter((o) => o.date.startsWith(day.slice(0, 7)) && o.date <= day)
  const flow = computeFlowSummary(ds, ops)
  const worth = computeNetWorth(ds, computeAccountBalances(ds, { useMarketValue: true }))
  // Barra dei flussi: uscite del mese in proporzione alle entrate (o al totale uscite, se maggiore).
  const invested = Math.max(flow.invested, 0)
  const scale = Math.max(flow.income, flow.necessary + flow.additional + invested, 1)
  const pct = (v: number) => `${Math.max(0, (v / scale) * 100)}%`
  return {
    flow,
    worth,
    currency: ds.baseCurrency,
    demo: finance.source === 'demo',
    rate: flow.income > 0 ? flow.savings / flow.income : null,
    bar: [
      { key: 'necessary', label: 'Necessarie', value: flow.necessary, width: pct(flow.necessary), color: 'var(--flow-necessary)' },
      { key: 'additional', label: 'Aggiuntive', value: flow.additional, width: pct(flow.additional), color: 'var(--flow-additional)' },
      { key: 'invested', label: 'Investite', value: invested, width: pct(invested), color: 'var(--flow-investment)' },
    ],
  }
})
const financeLinks: QuickLink[] = [
  { label: 'Spese del mese', to: { name: 'finance-month' }, icon: 'calendar' },
  { label: 'Panoramica finanze', to: { name: 'finance-dashboard' }, icon: 'dashboard' },
  { label: 'Movimenti', to: { name: 'finance-operations' }, icon: 'list' },
  { label: 'Investimenti', to: { name: 'finance-investments' }, icon: 'trend' },
]

// ---- Agenda -----------------------------------------------------------------
const todayOpen = computed(() => agenda.occurrences(today.value, today.value).filter((o) => o.status !== 'done'))
/** Task di oggi ancora da fare. Gli eventi non si spuntano: si contano a parte, altrimenti il conto non arriverebbe mai a zero. */
const todayTasks = computed(() => todayOpen.value.filter((o) => !isEvent(o.commitment)).length)
const todayEvents = computed(() => todayOpen.value.length - todayTasks.value)
const agendaNext = computed(() => {
  // Solo ciò che inizia da domani: gli eventi su più giorni già in corso sono tra quelli di oggi.
  const week = agenda.occurrences(addDaysTo(today.value, 1), addDaysTo(today.value, 14)).filter((o) => !o.projected && o.status !== 'done' && o.date > today.value)
  return [...agenda.overdue, ...todayOpen.value, ...week].slice(0, 5)
})
/** Spunta dalla Home: il task esce dall'elenco, la notifica permette di tornare indietro. */
function markDone(o: Occurrence) {
  const { id, title } = o.commitment
  agenda.complete(id, o.date)
  toast({ message: `«${title}» fatto`, tone: 'good', icon: 'check', action: { label: 'Annulla', run: () => agenda.uncomplete(id, o.date) } })
}
const dayNum = (d: string) => Number(d.slice(8, 10))
const monthShort = (d: string) => new Intl.DateTimeFormat('it-IT', { month: 'short', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`))
const agendaLinks: QuickLink[] = [
  { label: 'Oggi', to: { name: 'agenda-today' }, icon: 'sun' },
  { label: 'Impegni', to: { name: 'agenda-tasks' }, icon: 'checkCircle' },
  { label: 'Calendario', to: { name: 'agenda-calendar' }, icon: 'calendar' },
  { label: 'Tutti gli impegni', to: { name: 'agenda-commitments' }, icon: 'list' },
]

// ---- Benessere ----------------------------------------------------------------
/** Sezioni della giornata di oggi già compilate. */
const todayFilled = computed(() => new Set<string>(todayEntry.value ? filledSections(todayEntry.value) : []))
const week7 = computed(() => summarize(journal.get, addDaysTo(today.value, -6), today.value))
const fmt1 = (v: number | null) => (v === null ? '—' : v.toFixed(1).replace('.', ','))
const wellKpis = computed(() => {
  const s = week7.value
  return [
    { emoji: '😴', label: 'Sonno medio', value: s.sleepMinutes === null ? '—' : fmtDuration(Math.round(s.sleepMinutes)), hint: s.sleepScore === null ? '' : `punteggio ${Math.round(s.sleepScore)}` },
    { emoji: '🏋️', label: 'Allenamenti', value: String(s.workoutsByType.reduce((n, w) => n + w.count, 0)), hint: s.workoutMinutes ? `${s.workoutMinutes} min` : '' },
    { emoji: '🧠', label: 'Brain', value: s.brainMinutes ? fmtDuration(s.brainMinutes) : '—', hint: s.brainDays ? `${s.brainDays} giorni` : '' },
    { emoji: '💧', label: 'Acqua', value: fmt1(s.water), hint: s.water === null ? '' : 'bicchieri al giorno' },
    { emoji: '🧴', label: 'Cura di sé', value: `${s.careDays}/7`, hint: 'giorni' },
    { emoji: '🤝', label: 'Solidarietà', value: String(s.solidarityCount), hint: s.solidarityMinutes ? fmtDuration(s.solidarityMinutes) : '' },
  ]
})
/** Ore di sonno degli ultimi 7 giorni, per il mini grafico (una barra per notte). */
const sleepWeek = computed(() =>
  Array.from({ length: 7 }, (_, i) => {
    const date = addDaysTo(today.value, i - 6)
    const e = journal.get(date)
    const min = e ? sleepMinutes(e.sleep) : null
    return { date, letter: WEEKDAY_LETTERS[isoWeekday(date) - 1], min, isToday: date === today.value }
  }),
)
const sleepMax = computed(() => Math.max(540, ...sleepWeek.value.map((d) => d.min ?? 0)))

// ---- Traguardi ----------------------------------------------------------------
const questsDone = computed(() => game.today.quests.filter((q) => q.done).length)
/** La medaglia più vicina a essere ottenuta. */
const nextBadge = computed(() => [...game.badges].filter((b) => b.next !== null && b.value > 0).sort((a, b) => b.progress - a.progress)[0] ?? game.badges.find((b) => b.next !== null) ?? null)

// ---- Obiettivi --------------------------------------------------------------
const activeGoals = computed(() => goals.goals.filter((g) => g.status === 'active'))
const doneGoals = computed(() => goals.goals.filter((g) => g.status === 'done').length)
const avgProgress = computed(() => (activeGoals.value.length ? activeGoals.value.reduce((s, g) => s + goalProgress(g), 0) / activeGoals.value.length : null))
const topGoals = computed(() =>
  [...activeGoals.value]
    .sort((a, b) => (a.targetDate ?? '9999').localeCompare(b.targetDate ?? '9999'))
    .slice(0, 3)
    .map((g) => ({ goal: g, area: areaOf(g.area), progress: goalProgress(g), next: nextMilestone(g) })),
)

// ---- Abitudini --------------------------------------------------------------
const todayHabits = computed(() => habits.habits.filter((h) => isDueOn(h, habits.doneSet(h.id), today.value)))
const habitsDone = computed(() => todayHabits.value.filter((h) => habits.isDone(h.id, today.value)).length)
const habitsRatio = computed(() => (todayHabits.value.length ? habitsDone.value / todayHabits.value.length : 0))
const RING = 2 * Math.PI * 34
const bestStreak = computed(() =>
  // Serie in giorni: solo le abitudini settimanali (le mensili/quindicinali si contano in periodi).
  habits.habits.filter((h) => !isPeriodic(h)).reduce<{ name: string; emoji: string; n: number } | null>((best, h) => {
    const n = streak(h, habits.doneSet(h.id), today.value)
    return n > (best?.n ?? 0) ? { name: h.name, emoji: h.emoji, n } : best
  }, null),
)

// ---- Diario -----------------------------------------------------------------
const todayEntry = computed(() => journal.get(today.value))
const journalWeek = computed(() =>
  Array.from({ length: 7 }, (_, i) => {
    const date = addDaysTo(today.value, i - 6)
    const entry = journal.get(date)
    const mood = MOODS.find((m) => m.value === entry?.mood) ?? null
    return { date, letter: WEEKDAY_LETTERS[isoWeekday(date) - 1], entry, mood, isToday: date === today.value }
  }),
)
const weekEntries = computed(() => journalWeek.value.filter((d) => d.entry).length)
/** Ore di sonno della notte scorsa (dalla pagina di oggi). */
const lastSleep = computed(() => (todayEntry.value ? sleepMinutes(todayEntry.value.sleep) : null))
const journalStreak = computed(() => {
  let n = 0
  let d = todayEntry.value ? today.value : addDaysTo(today.value, -1)
  while (journal.get(d)) {
    n++
    d = addDaysTo(d, -1)
  }
  return n
})
</script>

<template>
  <div class="home">
    <!-- Benvenuto + la giornata in sintesi -->
    <header class="hero">
      <div class="hero__text">
        <p class="hero__date">{{ fmtLongDay(today) }}</p>
        <h1>{{ greeting }}</h1>
      </div>
      <div v-if="waiting.agenda || waiting.habits || waiting.journal" class="hero__pills" role="status" aria-label="Caricamento della giornata…">
        <span v-for="i in 4" :key="i" class="sk hero__skpill" :style="{ width: `${[150, 120, 130, 140][i - 1]}px` }" aria-hidden="true" />
      </div>
      <nav v-else class="hero__pills" aria-label="La tua giornata">
        <RouterLink :to="{ name: 'agenda-today' }" class="pill">
          <UiIcon name="calendar" :size="16" />
          <span>
            <strong class="num">{{ todayTasks }}</strong> task da fare<template v-if="todayEvents"> · <strong class="num">{{ todayEvents }}</strong> {{ todayEvents === 1 ? 'evento' : 'eventi' }}</template>
          </span>
          <span v-if="agenda.overdue.length" class="pill__warn">{{ agenda.overdue.length }} in ritardo</span>
        </RouterLink>
        <RouterLink :to="{ name: 'habits' }" class="pill">
          <UiIcon name="repeat" :size="16" />
          <span><strong class="num">{{ habitsDone }}/{{ todayHabits.length }}</strong> abitudini</span>
        </RouterLink>
        <RouterLink :to="{ name: 'agenda-today' }" class="pill">
          <UiIcon :name="todayFilled.size === SECTIONS.length ? 'checkCircle' : 'edit'" :size="16" />
          <span>Giornata <strong class="num">{{ todayFilled.size }}/{{ SECTIONS.length }}</strong></span>
        </RouterLink>
        <RouterLink :to="{ name: 'agenda-rewards' }" class="pill" :title="`${game.totalXp} XP · +${game.today.xp.total} oggi`">
          <span aria-hidden="true">{{ game.level.emoji }}</span>
          <span><strong class="num">Liv. {{ game.level.level }}</strong> · 🔥 <strong class="num">{{ game.streak.days }}</strong></span>
        </RouterLink>
      </nav>
    </header>

    <div class="bento">
      <!-- Finanze -->
      <section class="tile tile--fin" style="--mod: var(--series-8)" aria-labelledby="h-fin">
        <header class="tile__head">
          <span class="tile__icon" aria-hidden="true"><UiIcon name="wallet" /></span>
          <h2 id="h-fin">Finanze</h2>
          <RouterLink to="/finanze" class="tile__open" aria-label="Apri Finanze"><UiIcon name="arrowUpRight" :size="18" /></RouterLink>
        </header>

        <div v-if="fin" class="fin">
          <div class="fin__worth">
            <span class="eyebrow">Patrimonio netto</span>
            <span class="fin__big num">{{ formatMoney(fin.worth.netWorth, fin.currency) }}</span>
            <div class="fin__split">
              <span><i class="dot" style="background: var(--series-5)" />Liquidità <strong class="num">{{ formatMoney(fin.worth.liquidity, fin.currency) }}</strong></span>
              <span><i class="dot" style="background: var(--flow-investment)" />Investimenti <strong class="num">{{ formatMoney(fin.worth.investments, fin.currency) }}</strong></span>
            </div>
            <span v-if="fin.demo" class="tag">Dati dimostrativi</span>
          </div>

          <div class="fin__month">
            <div class="fin__month-head">
              <span class="eyebrow">{{ fmtMonthYear(today) }}</span>
              <span v-if="fin.rate !== null" class="tag" :class="fin.rate >= 0 ? 'tag--pos' : 'tag--neg'">Risparmio {{ formatPercent(fin.rate, 0) }}</span>
            </div>
            <dl class="flows">
              <div><dt><i class="dot" style="background: var(--flow-income)" />Entrate</dt><dd class="num">{{ formatMoney(fin.flow.income, fin.currency) }}</dd></div>
              <div><dt><i class="dot" style="background: var(--flow-necessary)" />Spese</dt><dd class="num">{{ formatMoney(fin.flow.expenses, fin.currency) }}</dd></div>
              <div><dt>Risparmio</dt><dd class="num" :class="fin.flow.savings >= 0 ? 'pos' : 'neg'">{{ formatMoney(fin.flow.savings, fin.currency, { sign: true }) }}</dd></div>
            </dl>
            <div class="flowbar" role="img" :aria-label="`Uscite del mese rispetto alle entrate`">
              <span v-for="s in fin.bar" :key="s.key" :style="{ width: s.width, background: s.color }" :title="`${s.label}: ${formatMoney(s.value, fin.currency)}`" />
            </div>
            <div class="legend">
              <span v-for="s in fin.bar" :key="s.key"><i class="dot" :style="{ background: s.color }" />{{ s.label }}</span>
            </div>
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

      <!-- Agenda -->
      <section class="tile tile--agenda" style="--mod: var(--series-4)" aria-labelledby="h-agenda">
        <header class="tile__head">
          <span class="tile__icon" aria-hidden="true"><UiIcon name="calendar" /></span>
          <h2 id="h-agenda">Agenda</h2>
          <RouterLink :to="{ name: 'agenda-today' }" class="tile__open" aria-label="Apri Agenda"><UiIcon name="arrowUpRight" :size="18" /></RouterLink>
        </header>
        <UiSkeleton v-if="waiting.agenda" variant="list" :count="3" label="Caricamento dell'agenda…" />
        <template v-else>
        <div class="counters">
          <div><strong class="num">{{ todayTasks }}</strong><span>da fare oggi</span></div>
          <div :class="{ 'is-warn': agenda.overdue.length }"><strong class="num">{{ agenda.overdue.length }}</strong><span>in ritardo</span></div>
          <div :class="{ 'is-soon': agenda.upcoming.length }" title="Impegni dei prossimi giorni entro il preavviso che hai impostato: in giallo nell'elenco">
            <strong class="num">{{ agenda.upcoming.length }}</strong><span>imminenti</span>
          </div>
        </div>
        <ul v-if="agendaNext.length" class="events">
          <li v-for="o in agendaNext" :key="`${o.commitment.id}-${o.date}`" class="event" :class="`event--${o.status}`">
            <button
              v-if="!isEvent(o.commitment)"
              type="button"
              class="event__check"
              :disabled="o.projected"
              :aria-label="`Segna «${o.commitment.title}» come fatto`"
              :title="o.projected ? 'Data stimata: si potrà segnare quando sarà la prossima scadenza' : 'Segna come fatto'"
              @click="markDone(o)"
            >
              <UiIcon name="check" :size="14" />
            </button>
            <span v-else class="event__check event__check--evt" title="Evento" aria-hidden="true"><UiIcon name="calendar" :size="13" /></span>
            <span class="event__date" aria-hidden="true">
              <strong class="num">{{ dayNum(o.date) }}</strong>
              <span>{{ monthShort(o.date) }}</span>
            </span>
            <span class="event__body">
              <span class="event__title">{{ o.commitment.title }}</span>
              <span class="event__when">{{ relativeDays(o.date, today) }}</span>
            </span>
          </li>
        </ul>
        <div v-else class="empty"><UiIcon name="sun" />Niente in programma nelle prossime due settimane.</div>
        </template>
        <nav class="links" aria-label="Pagine Agenda">
          <RouterLink v-for="l in agendaLinks" :key="l.label" :to="l.to" class="link"><UiIcon :name="l.icon" :size="15" />{{ l.label }}</RouterLink>
        </nav>
      </section>

      <!-- Benessere -->
      <section class="tile tile--well" style="--mod: var(--series-5)" aria-labelledby="h-well">
        <header class="tile__head">
          <span class="tile__icon" aria-hidden="true"><UiIcon name="sun" /></span>
          <h2 id="h-well">Benessere</h2>
          <RouterLink :to="{ name: 'agenda-wellbeing' }" class="tile__open" aria-label="Apri Benessere"><UiIcon name="arrowUpRight" :size="18" /></RouterLink>
        </header>
        <UiSkeleton v-if="waiting.journal" variant="lines" :count="5" label="Caricamento del benessere…" />
        <div v-else class="well">
          <div class="well__today">
            <span class="eyebrow">Check-in di oggi</span>
            <ol class="checkin" :aria-label="`${todayFilled.size} sezioni su ${SECTIONS.length} compilate oggi`">
              <li v-for="s in SECTIONS" :key="s.id" class="checkin__step" :class="{ on: todayFilled.has(s.id) }" :title="`${s.label}${todayFilled.has(s.id) ? ' · compilato' : ''}`">
                <span aria-hidden="true">{{ s.emoji }}</span>
              </li>
            </ol>
            <div class="sleepbars" role="img" :aria-label="`Ore di sonno degli ultimi 7 giorni: ${sleepWeek.map((d) => (d.min === null ? 'nessun dato' : fmtDuration(d.min))).join(', ')}`">
              <div v-for="d in sleepWeek" :key="d.date" class="sleepbars__col" :class="{ today: d.isToday }" :title="`${fmtShortDay(d.date)}: ${d.min === null ? 'nessun dato' : fmtDuration(d.min)}`">
                <span class="sleepbars__bar" :class="{ good: (d.min ?? 0) >= 420, none: d.min === null }" :style="{ height: d.min === null ? '4px' : `${(d.min / sleepMax) * 100}%` }" />
                <span class="sleepbars__day">{{ d.letter }}</span>
              </div>
            </div>
            <span class="muted small">😴 Ore di sonno · in verde le notti da almeno 7 ore</span>
            <RouterLink :to="{ name: 'agenda-today' }" class="cta">
              <UiIcon name="edit" :size="16" />
              {{ todayFilled.size === SECTIONS.length ? 'Giornata completa! Rivedila' : todayFilled.size ? 'Completa la giornata' : 'Compila la giornata' }}
            </RouterLink>
          </div>
          <div class="well__week">
            <span class="eyebrow">Ultimi 7 giorni</span>
            <dl class="kpis">
              <div v-for="k in wellKpis" :key="k.label" class="kpi">
                <dt><span aria-hidden="true">{{ k.emoji }}</span> {{ k.label }}</dt>
                <dd class="num">{{ k.value }}</dd>
                <span v-if="k.hint" class="kpi__hint">{{ k.hint }}</span>
              </div>
            </dl>
          </div>
        </div>
      </section>

      <!-- Traguardi -->
      <section class="tile tile--game" style="--mod: var(--series-6)" aria-labelledby="h-game">
        <header class="tile__head">
          <span class="tile__icon" aria-hidden="true"><UiIcon name="flame" /></span>
          <h2 id="h-game">Traguardi</h2>
          <RouterLink :to="{ name: 'agenda-rewards' }" class="tile__open" aria-label="Apri Traguardi"><UiIcon name="arrowUpRight" :size="18" /></RouterLink>
        </header>
        <UiSkeleton v-if="waiting.agenda || waiting.journal || waiting.habits" variant="list" :count="3" label="Caricamento dei traguardi…" />
        <template v-else>
        <div class="lvl">
          <span class="lvl__emoji" aria-hidden="true">{{ game.level.emoji }}</span>
          <div class="lvl__body">
            <div class="lvl__row">
              <strong>Liv. {{ game.level.level }} · {{ game.level.title }}</strong>
              <span class="muted small num">{{ game.totalXp }} XP</span>
            </div>
            <div class="bar bar--xp" role="progressbar" :aria-valuenow="Math.round(game.level.progress * 100)" aria-valuemin="0" aria-valuemax="100" :aria-label="`Verso il livello ${game.level.level + 1}`">
              <span :style="{ width: `${game.level.progress * 100}%` }" />
            </div>
            <span class="muted small">mancano <strong class="num">{{ game.level.to - game.totalXp }}</strong> XP al livello {{ game.level.level + 1 }}</span>
          </div>
        </div>
        <div class="counters">
          <div :class="{ 'is-hot': game.streak.todayDone }"><strong class="num">🔥 {{ game.streak.days }}</strong><span>serie</span></div>
          <div><strong class="num">+{{ game.today.xp.total }}</strong><span>XP oggi</span></div>
          <div><strong class="num">{{ questsDone }}/{{ game.today.quests.length }}</strong><span>missioni</span></div>
        </div>
        <ul class="quests">
          <li v-for="q in game.today.quests" :key="q.quest.id" :class="{ done: q.done }">
            <span class="quests__check" aria-hidden="true">{{ q.done ? '✓' : q.quest.emoji }}</span>
            <span class="quests__label">{{ q.quest.label }}</span>
            <span class="sr-only">{{ q.done ? 'completata' : 'da fare' }}</span>
          </li>
        </ul>
        <div v-if="nextBadge" class="badge-next">
          <span class="badge-next__emoji" aria-hidden="true">{{ nextBadge.family.emoji }}</span>
          <div class="badge-next__body">
            <span class="small"><strong>{{ nextBadge.family.label }}</strong> · verso {{ TIERS[nextBadge.tier].emoji }} {{ TIERS[nextBadge.tier].name }}</span>
            <div class="bar"><span :style="{ width: `${nextBadge.progress * 100}%`, background: 'var(--series-1)' }" /></div>
            <span class="muted small num">{{ nextBadge.value }} / {{ nextBadge.next }} — {{ goalText(nextBadge.family, nextBadge.next!) }}</span>
          </div>
        </div>
        </template>
      </section>

      <!-- Obiettivi -->
      <section class="tile" style="--mod: var(--series-3)" aria-labelledby="h-goals">
        <header class="tile__head">
          <span class="tile__icon" aria-hidden="true"><UiIcon name="target" /></span>
          <h2 id="h-goals">Obiettivi</h2>
          <RouterLink :to="{ name: 'goals' }" class="tile__open" aria-label="Apri Obiettivi"><UiIcon name="arrowUpRight" :size="18" /></RouterLink>
        </header>
        <UiSkeleton v-if="waiting.goals" variant="list" :count="3" label="Caricamento degli obiettivi…" />
        <template v-else>
        <div class="counters">
          <div><strong class="num">{{ activeGoals.length }}</strong><span>attivi</span></div>
          <div><strong class="num">{{ formatPercent(avgProgress, 0) }}</strong><span>avanzamento</span></div>
          <div><strong class="num">{{ doneGoals }}</strong><span>raggiunti</span></div>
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
              <span v-if="g.next" class="goal__next">{{ g.next.title }}<template v-if="g.next.due"> · {{ fmtShortDay(g.next.due) }}</template></span>
            </div>
          </li>
        </ul>
        <div v-else class="empty"><UiIcon name="flag" />Nessun obiettivo attivo.</div>
        </template>
      </section>

      <!-- Abitudini -->
      <section class="tile" style="--mod: var(--series-1)" aria-labelledby="h-habits">
        <header class="tile__head">
          <span class="tile__icon" aria-hidden="true"><UiIcon name="repeat" /></span>
          <h2 id="h-habits">Abitudini</h2>
          <RouterLink :to="{ name: 'habits' }" class="tile__open" aria-label="Apri Abitudini"><UiIcon name="arrowUpRight" :size="18" /></RouterLink>
        </header>
        <UiSkeleton v-if="waiting.habits" variant="list" :count="3" label="Caricamento delle abitudini…" />
        <template v-else>
        <div class="habits">
          <div class="ring" role="img" :aria-label="`${habitsDone} abitudini su ${todayHabits.length} fatte oggi`">
            <svg viewBox="0 0 80 80" aria-hidden="true">
              <circle cx="40" cy="40" r="34" class="ring__track" />
              <circle cx="40" cy="40" r="34" class="ring__fill" :stroke-dasharray="RING" :stroke-dashoffset="RING * (1 - habitsRatio)" />
            </svg>
            <span class="ring__label"><strong class="num">{{ habitsDone }}</strong><span class="num">/{{ todayHabits.length }}</span></span>
          </div>
          <div class="streak">
            <span class="eyebrow">Serie migliore</span>
            <span class="streak__value"><UiIcon name="flame" :size="20" /><strong class="num">{{ bestStreak?.n ?? 0 }}</strong> giorni</span>
            <span v-if="bestStreak" class="muted small">{{ bestStreak.emoji }} {{ bestStreak.name }}</span>
          </div>
        </div>
        <ul v-if="todayHabits.length" class="chips">
          <li v-for="h in todayHabits" :key="h.id">
            <button type="button" class="chip" :class="{ 'chip--done': habits.isDone(h.id, today) }" :aria-pressed="habits.isDone(h.id, today)" @click="habits.toggle(h.id, today)">
              <span aria-hidden="true">{{ h.emoji }}</span>{{ h.name }}
              <UiIcon v-if="habits.isDone(h.id, today)" name="check" :size="13" />
            </button>
          </li>
        </ul>
        <div v-else class="empty"><UiIcon name="sun" />Nessuna abitudine prevista oggi.</div>
        </template>
      </section>

      <!-- Diario -->
      <section class="tile tile--journal" style="--mod: var(--series-7)" aria-labelledby="h-journal">
        <header class="tile__head">
          <span class="tile__icon" aria-hidden="true"><UiIcon name="book" /></span>
          <h2 id="h-journal">Diario</h2>
          <RouterLink :to="{ name: 'agenda-journal' }" class="tile__open" aria-label="Apri il Diario"><UiIcon name="arrowUpRight" :size="18" /></RouterLink>
        </header>
        <UiSkeleton v-if="waiting.journal" variant="lines" :count="3" label="Caricamento del diario…" />
        <template v-else>
        <ol class="week" aria-label="Ultimi 7 giorni">
          <li v-for="d in journalWeek" :key="d.date" class="week__day" :class="{ 'week__day--today': d.isToday }">
            <span class="week__letter">{{ d.letter }}</span>
            <span
              class="week__dot"
              :class="{ 'week__dot--on': d.entry }"
              :style="d.mood ? { background: d.mood.color } : undefined"
              :title="`${fmtShortDay(d.date)}: ${d.entry ? (d.mood?.label ?? 'pagina scritta') : 'nessuna pagina'}`"
            >
              <template v-if="d.mood">{{ d.mood.emoji }}</template>
              <UiIcon v-else-if="d.entry" name="check" :size="13" />
            </span>
          </li>
        </ol>
        <p class="muted small">
          <strong class="num">{{ weekEntries }}</strong> pagine questa settimana · <strong class="num">{{ journalStreak }}</strong> giorni di fila<template v-if="lastSleep !== null"> · 😴 <strong class="num">{{ fmtDuration(lastSleep) }}</strong> stanotte</template>
        </p>
        </template>
        <RouterLink :to="{ name: 'agenda-today', query: { nuovo: '1' } }" class="cta">
          <UiIcon :name="todayFilled.has('journal') ? 'book' : 'edit'" :size="16" />
          {{ todayFilled.has('journal') ? 'Rileggi il diario di oggi' : 'Scrivi il diario di oggi' }}
        </RouterLink>
      </section>
    </div>
    <!-- Una spunta dalla Home può far salire di livello: si festeggia qui, non alla prossima apertura dell'agenda. -->
    <GameCelebration />
  </div>
</template>

<style scoped>
.home { display: flex; flex-direction: column; gap: var(--space-4); }

/* ---- Benvenuto ---- */
.hero {
  position: relative;
  overflow: hidden;
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: var(--space-5);
  flex-wrap: wrap;
  padding: 30px 32px;
  border-radius: var(--radius-lg);
  background: linear-gradient(135deg, var(--brand) 0%, var(--brand-tile) 55%, var(--brand-soft) 100%);
  color: var(--on-brand);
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
/* Testo e pillole sopra il cerchio decorativo (::after), che altrimenti li sbiadisce su mobile. */
.hero__text { position: relative; z-index: 1; display: flex; flex-direction: column; gap: 4px; }
.hero__date { font-size: 0.9rem; font-weight: 500; opacity: 0.8; }
.hero h1 { font-size: clamp(1.9rem, 3vw, 2.6rem); font-weight: 500; letter-spacing: -0.035em; }
.hero__pills { position: relative; z-index: 1; display: flex; flex-wrap: wrap; gap: var(--space-2); }
.pill {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 9px 14px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.7);
  color: var(--on-brand);
  font-size: 0.88rem;
  backdrop-filter: blur(6px);
  transition: background 0.15s ease, transform 0.15s ease;
}
.pill:hover { background: #fff; text-decoration: none; transform: translateY(-1px); }
.pill strong { font-weight: 650; }
.hero__skpill.sk { height: 38px; border-radius: 999px; background-color: rgba(255, 255, 255, 0.5); }
.pill__warn { padding: 1px 8px; border-radius: 999px; background: var(--negative-soft); color: var(--negative); font-size: 0.76rem; font-weight: 600; }

/* ---- Griglia ---- */
.bento {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  grid-template-areas:
    'fin fin agenda'
    'well well game'
    'goals habits journal';
  gap: var(--space-4);
}
.tile--fin { grid-area: fin; }
.tile--agenda { grid-area: agenda; }
.tile--well { grid-area: well; }
.tile--game { grid-area: game; }
.tile--journal { grid-area: journal; }

.tile {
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
.tile:nth-child(2) { animation-delay: 50ms; }
.tile:nth-child(3) { animation-delay: 100ms; }
.tile:nth-child(4) { animation-delay: 150ms; }
.tile:nth-child(5) { animation-delay: 200ms; }
.tile:nth-child(n + 6) { animation-delay: 250ms; }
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

.eyebrow { font-size: 0.76rem; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-muted); }
.dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 6px; flex: none; }
.tag { align-self: flex-start; padding: 2px 10px; border-radius: 999px; background: var(--surface-2); color: var(--text-secondary); font-size: 0.76rem; font-weight: 600; }
.tag--pos { background: var(--positive-soft); color: var(--positive-strong); }
.tag--neg { background: var(--negative-soft); color: var(--negative); }
.empty { display: flex; align-items: center; gap: 10px; padding: 18px; border-radius: var(--radius-sm); background: var(--surface-2); color: var(--text-muted); font-size: 0.88rem; }

/* ---- Finanze ---- */
.fin { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr); gap: var(--space-4); }
.fin__worth { display: flex; flex-direction: column; gap: 6px; padding: 20px; border-radius: var(--radius); background: var(--mod-soft); }
.fin__big { font-size: clamp(1.7rem, 2.6vw, 2.3rem); font-weight: 500; letter-spacing: -0.04em; line-height: 1.15; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.fin__split { display: flex; flex-direction: column; gap: 4px; margin-top: auto; padding-top: var(--space-3); font-size: 0.84rem; color: var(--text-secondary); }
.fin__split span { display: flex; align-items: center; }
.fin__split strong { margin-left: auto; font-weight: 550; color: var(--text-primary); }
.fin__month { display: flex; flex-direction: column; gap: var(--space-3); padding: 4px 4px 0; }
.fin__month-head { display: flex; justify-content: space-between; align-items: center; gap: var(--space-2); }
.flows { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-3); margin: 0; }
.flows div { min-width: 0; }
.flows dt { display: flex; align-items: center; font-size: 0.8rem; color: var(--text-secondary); }
.flows dd { margin: 2px 0 0; font-size: 1.15rem; font-weight: 500; letter-spacing: -0.02em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.flowbar { display: flex; height: 12px; border-radius: 999px; background: var(--grid); overflow: hidden; gap: 2px; }
.flowbar span { height: 100%; transition: width 0.6s var(--ease-out); transform-origin: left; animation: home-grow 0.9s var(--ease-out) 0.15s backwards; }
.legend { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 0.78rem; color: var(--text-muted); }
.legend span { display: inline-flex; align-items: center; }

/* ---- Link rapidi ---- */
.links { display: flex; flex-wrap: wrap; gap: 6px; margin-top: auto; }
.link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 12px;
  border-radius: 999px;
  background: var(--surface-2);
  font-size: 0.82rem;
  font-weight: 550;
  color: var(--text-secondary);
  transition: background 0.15s ease, color 0.15s ease;
}
.link:hover { background: var(--mod-soft); color: var(--text-primary); text-decoration: none; }
.link :deep(svg) { color: var(--mod); }

/* ---- Contatori ---- */
.counters { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border-radius: var(--radius-sm); background: var(--surface-2); }
.counters div { display: flex; flex-direction: column; align-items: center; padding: 12px 6px; min-width: 0; }
.counters div + div { border-left: 1px solid var(--border); }
.counters strong { font-size: 1.35rem; font-weight: 500; letter-spacing: -0.02em; }
.counters span { font-size: 0.74rem; color: var(--text-muted); }
.counters .is-warn strong { color: var(--negative); }
.counters .is-soon strong { color: var(--status-warning); }

/* ---- Agenda ---- */
.events { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.event { display: flex; align-items: center; gap: var(--space-3); padding: 6px; border-radius: var(--radius-sm); }
.event:hover { background: var(--surface-2); }
/* Spunta dei task (gli eventi hanno al suo posto un'icona, per tenere allineate le righe). */
.event__check {
  width: 24px; height: 24px; border-radius: 50%; flex: none; display: grid; place-items: center;
  border: 1.5px solid var(--border-strong); background: var(--surface); color: transparent; cursor: pointer;
  transition: border-color 0.15s ease, color 0.15s ease, background 0.15s ease, transform 0.2s var(--ease-spring);
}
.event__check:hover:not(:disabled) { border-color: var(--positive); color: var(--positive); transform: scale(1.08); }
.event__check:active:not(:disabled) { transform: scale(0.88); }
.event__check:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.event__check:disabled { cursor: default; border-style: dashed; }
.event__check--evt { border: 0; border-radius: 7px; background: var(--surface-2); color: var(--text-secondary); cursor: default; }
.event__date { display: flex; flex-direction: column; align-items: center; justify-content: center; width: 44px; height: 46px; border-radius: 12px; background: var(--surface-2); flex: none; line-height: 1.1; }
.event__date strong { font-size: 1.05rem; font-weight: 600; }
.event__date span { font-size: 0.68rem; text-transform: uppercase; color: var(--text-muted); letter-spacing: 0.04em; }
.event--today .event__date { background: var(--mod-soft); color: var(--mod); }
.event--overdue .event__date { background: var(--negative-soft); color: var(--negative); }
.event--overdue .event__date span { color: inherit; }
.event--soon .event__date { background: var(--warning-soft); color: var(--status-warning); }
.event--soon .event__date span { color: inherit; }
.event__body { display: flex; flex-direction: column; min-width: 0; }
.event__title { font-weight: 550; font-size: 0.9rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.event__when { font-size: 0.78rem; color: var(--text-muted); }
.event--overdue .event__when { color: var(--negative); }

/* ---- Obiettivi ---- */
.goals { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--space-3); }
.goal { display: flex; gap: var(--space-3); align-items: flex-start; }
.goal__emoji { display: grid; place-items: center; width: 36px; height: 36px; border-radius: 11px; background: color-mix(in srgb, var(--area) 15%, var(--surface)); flex: none; font-size: 1.05rem; }
.goal__body { display: flex; flex-direction: column; gap: 5px; flex: 1; min-width: 0; }
.goal__row { display: flex; justify-content: space-between; gap: var(--space-2); }
.goal__title { font-weight: 550; font-size: 0.9rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.goal__pct { font-size: 0.82rem; color: var(--text-secondary); font-weight: 550; }
.goal__next { font-size: 0.76rem; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bar { height: 6px; border-radius: 999px; background: var(--grid); overflow: hidden; }
.bar span { display: block; height: 100%; border-radius: inherit; transition: width 0.6s var(--ease-out); transform-origin: left; animation: home-grow 0.9s var(--ease-out) 0.15s backwards; }
@keyframes home-grow { from { transform: scaleX(0); } }

/* ---- Abitudini ---- */
.habits { display: flex; align-items: center; gap: var(--space-5); }
.ring { position: relative; width: 96px; height: 96px; flex: none; }
.ring svg { width: 100%; height: 100%; transform: rotate(-90deg); }
.ring circle { fill: none; stroke-width: 8; }
.ring__track { stroke: var(--grid); }
.ring__fill { stroke: var(--mod); stroke-linecap: round; transition: stroke-dashoffset 0.6s var(--ease-out); animation: home-ring 1s var(--ease-out) 0.2s backwards; }
/* Il cerchio si riempie partendo da vuoto (offset = circonferenza, r = 34). */
@keyframes home-ring { from { stroke-dashoffset: 213.63; } }
.ring__label { position: absolute; inset: 0; display: grid; place-content: center; grid-auto-flow: column; align-items: baseline; }
.ring__label strong { font-size: 1.5rem; font-weight: 550; }
.ring__label span { font-size: 0.9rem; color: var(--text-muted); }
.streak { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.streak__value { display: flex; align-items: center; gap: 6px; font-size: 0.9rem; color: var(--text-secondary); }
.streak__value :deep(svg) { color: var(--orange); }
.streak__value strong { font-size: 1.5rem; font-weight: 500; color: var(--text-primary); }
.chips { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
.chip {
  display: inline-flex; align-items: center; gap: 6px; padding: 5px 11px; border: 0; border-radius: 999px;
  background: var(--surface-2); font: inherit; font-size: 0.8rem; color: var(--text-secondary); cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease, transform 0.2s var(--ease-spring);
}
.chip:hover { background: color-mix(in srgb, var(--mod) 10%, var(--surface-2)); color: var(--text-primary); }
.chip:active { transform: scale(0.95); }
.chip:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.chip--done, .chip--done:hover { background: var(--mod-soft); color: var(--positive-strong); }

/* ---- Diario ---- */
.week { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px; }
.week__day { display: flex; flex-direction: column; align-items: center; gap: 6px; }
.week__letter { font-size: 0.72rem; font-weight: 600; color: var(--text-muted); }
.week__day--today .week__letter { color: var(--mod); }
.week__dot {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  max-width: 100%;
  border-radius: 50%;
  border: 2px dashed var(--border-strong);
  font-size: 1rem;
}
.week__dot--on { border: 0; background: var(--mod-soft); color: var(--mod); }
.week__day--today .week__dot { box-shadow: 0 0 0 2px var(--surface), 0 0 0 4px var(--mod); }
.cta {
  margin-top: auto;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 11px 16px;
  border-radius: 999px;
  background: var(--mod-soft);
  color: var(--text-primary);
  font-weight: 600;
  font-size: 0.88rem;
  transition: background 0.15s ease;
}
.cta:hover { background: color-mix(in srgb, var(--mod) 22%, var(--surface)); text-decoration: none; }
.cta :deep(svg) { color: var(--mod); }

/* ---- Benessere ---- */
.well { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr); gap: var(--space-4); flex: 1; }
.well__today, .well__week { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.well__today { padding: 18px; border-radius: var(--radius); background: var(--mod-soft); }
.checkin { list-style: none; margin: 0; padding: 0; display: flex; gap: 5px; flex-wrap: wrap; }
.checkin__step {
  width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; font-size: 0.95rem;
  background: var(--surface); filter: grayscale(1); opacity: 0.5;
}
.checkin__step.on { filter: none; opacity: 1; box-shadow: inset 0 0 0 2px var(--positive); }
.sleepbars { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; height: 86px; align-items: end; margin-top: 4px; }
.sleepbars__col { height: 100%; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; gap: 4px; }
.sleepbars__bar { width: min(100%, 18px); max-height: calc(100% - 18px); border-radius: 4px 4px 2px 2px; background: color-mix(in srgb, var(--mod) 45%, var(--surface)); }
.sleepbars__bar.good { background: var(--mod); }
.sleepbars__bar.none { background: var(--border-strong); }
.sleepbars__day { font-size: 0.68rem; font-weight: 600; color: var(--text-muted); }
.sleepbars__col.today .sleepbars__day { color: var(--text-primary); }
.well__today .cta { background: var(--surface); }
.kpis { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin: 0; }
.kpi { display: flex; flex-direction: column; gap: 2px; padding: 12px; border-radius: var(--radius-sm); background: var(--surface-2); min-width: 0; }
.kpi dt { font-size: 0.76rem; color: var(--text-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.kpi dd { margin: 0; font-size: 1.3rem; font-weight: 500; letter-spacing: -0.02em; }
.kpi__hint { font-size: 0.72rem; color: var(--text-muted); }

/* ---- Traguardi ---- */
.lvl { display: flex; align-items: center; gap: var(--space-3); }
.lvl__emoji { width: 54px; height: 54px; border-radius: 50%; display: grid; place-items: center; font-size: 1.7rem; background: var(--mod-soft); flex: none; }
.lvl__body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 5px; }
.lvl__row { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
.lvl__row strong { font-weight: 600; font-size: 0.95rem; }
.bar--xp { height: 8px; }
.bar--xp span { background: linear-gradient(90deg, var(--series-6), var(--series-4)); }
.counters .is-hot strong { color: var(--series-4); display: inline-block; animation: home-flame 2.4s ease-in-out infinite; transform-origin: bottom center; }
@keyframes home-flame { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.06) rotate(-2deg); } }
.quests { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.quests li { display: flex; align-items: center; gap: 10px; font-size: 0.86rem; }
.quests__check { width: 26px; height: 26px; border-radius: 50%; display: grid; place-items: center; background: var(--surface-2); flex: none; font-size: 0.85rem; }
.quests li.done .quests__check { background: var(--positive); color: #fff; font-weight: 700; }
.quests li.done .quests__label { text-decoration: line-through; color: var(--text-muted); }
.badge-next { display: flex; gap: 10px; align-items: center; padding: 12px; border-radius: var(--radius-sm); background: var(--surface-2); margin-top: auto; }
.badge-next__emoji { font-size: 1.5rem; }
.badge-next__body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.badge-next__body .bar { background: var(--surface); }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

/* ---- Responsive ---- */
@media (max-width: 1200px) {
  .bento {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-template-areas:
      'fin fin'
      'well well'
      'agenda game'
      'goals habits'
      'journal journal';
  }
}
@media (max-width: 760px) {
  .bento { grid-template-columns: minmax(0, 1fr); grid-template-areas: none; }
  .tile--fin, .tile--agenda, .tile--well, .tile--game, .tile--journal { grid-area: auto; }
  .fin, .well { grid-template-columns: minmax(0, 1fr); }
  .hero { padding: 24px 20px; }
}
@media (max-width: 480px) {
  .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 480px) {
  .tile { padding: 16px; }
  .flows dd { font-size: 1rem; }
  .habits { gap: var(--space-4); }
  .ring { width: 80px; height: 80px; }
  .week__dot { width: 32px; height: 32px; font-size: 0.9rem; }
}
@media (prefers-reduced-motion: reduce) {
  .pill, .tile, .flowbar span, .bar span, .ring__fill { transition: none; }
}
</style>
