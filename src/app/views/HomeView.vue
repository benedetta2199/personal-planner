<script setup lang="ts">
/**
 * Home: prima la giornata di oggi (cose da fare e abitudini da spuntare qui, check-in e missioni),
 * poi i prossimi giorni, la settimana, gli obiettivi e le finanze.
 */
import { computed, onMounted } from 'vue'
import UiIcon from '@/core/ui/UiIcon.vue'
import UiSkeleton from '@/core/ui/UiSkeleton.vue'
import { toast } from '@/core/ui/toast'
import { awaitingFirstLoad } from '@/core/db/tableSync'
import type { IconName } from '@/core/ui/icons'
import { addDaysTo, fmtDayMonth, fmtLongDay, fmtMonthYear, fmtShortDay, isoWeekday, relativeDays, todayDay, WEEKDAY_LETTERS } from '@/core/utils/dates'
import { formatMoney, formatPercent } from '@/core/utils/format'
import { useFinanceStore } from '@/modules/finance/store/financeStore'
import { computeAccountBalances, computeFlowSummary, computeNetWorth } from '@/modules/finance/domain'
import { useAgendaStore } from '@/modules/agenda/store/agendaStore'
import { categoryOf } from '@/modules/agenda/domain/catalog'
import { isEvent, type Occurrence } from '@/modules/agenda/domain/recurrence'
import { ACTIVE_DAY_XP, XP } from '@/modules/agenda/domain/gamification'
import GameCelebration from '@/modules/agenda/components/game/GameCelebration.vue'
import { useGoalsStore } from '@/modules/goals/store'
import { areaOf, nextMilestone } from '@/modules/goals/domain'
import { useAutoGoals } from '@/modules/goals/useAutoGoals'
import { useHabitsStore } from '@/modules/habits/store'
import { isDueOn } from '@/modules/habits/domain'
import { useDayStore } from '@/modules/agenda/store/dayStore'
import { useGameStore } from '@/modules/agenda/store/gameStore'
import { MOODS, SECTIONS, filledSections, fmtDuration, sleepMinutes, summarize } from '@/modules/agenda/domain/daylog'

const finance = useFinanceStore()
const agenda = useAgendaStore()
const goals = useGoalsStore()
const autoGoals = useAutoGoals()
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
const dayNum = (d: string) => Number(d.slice(8, 10))
const monthShort = (d: string) => new Intl.DateTimeFormat('it-IT', { month: 'short', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`))

// ---- La tua settimana -------------------------------------------------------------
const week7 = computed(() => summarize(journal.get, addDaysTo(today.value, -6), today.value))
const fmt1 = (v: number | null) => (v === null ? '—' : v.toFixed(1).replace('.', ','))
const wellKpis = computed(() => {
  const s = week7.value
  return [
    { emoji: '😴', label: 'Sonno', value: s.sleepMinutes === null ? '—' : fmtDuration(Math.round(s.sleepMinutes)), hint: s.sleepMinutes === null ? '' : `a notte${s.sleepScore === null ? '' : ` · punteggio ${Math.round(s.sleepScore)}`}` },
    { emoji: '🏋️', label: 'Allenamenti', value: String(s.workoutsByType.reduce((n, w) => n + w.count, 0)), hint: s.workoutMinutes ? `${s.workoutMinutes} min` : '' },
    { emoji: '🧠', label: 'Brain', value: s.brainMinutes ? fmtDuration(s.brainMinutes) : '—', hint: s.brainDays ? `${s.brainDays} giorni` : '' },
    { emoji: '💧', label: 'Acqua', value: fmt1(s.water), hint: s.water === null ? '' : 'bicchieri al giorno' },
    { emoji: '🧴', label: 'Cura di sé', value: `${s.careDays}/7`, hint: 'giorni' },
    { emoji: '🤝', label: 'Solidarietà', value: String(s.solidarityCount), hint: s.solidarityMinutes ? fmtDuration(s.solidarityMinutes) : '' },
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
    .map((g) => ({ goal: g, area: areaOf(g.area), progress: autoGoals.progressOf(g), next: nextMilestone(g) })),
)

// ---- Finanze ----------------------------------------------------------------------
interface QuickLink {
  label: string
  to: string | { name: string }
  icon: IconName
}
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
            <li v-for="o in todayList" :key="`${o.commitment.id}-${o.date}`" class="todo" :class="`todo--${o.status}`">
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
        <ul v-else-if="nextList.length" class="events">
          <li v-for="o in nextList" :key="`${o.commitment.id}-${o.date}`">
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
        <div v-else class="empty"><UiIcon name="sun" />Niente in programma nelle prossime due settimane.</div>
      </section>

      <!-- La tua settimana: benessere e diario -->
      <section class="tile tile--week" style="--mod: var(--series-5)" aria-labelledby="h-week">
        <header class="tile__head">
          <span class="tile__icon" aria-hidden="true"><UiIcon name="sun" /></span>
          <h2 id="h-week">La tua settimana</h2>
          <RouterLink :to="{ name: 'agenda-wellbeing' }" class="tile__open" aria-label="Apri l'andamento del benessere"><UiIcon name="arrowUpRight" :size="18" /></RouterLink>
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
            <div v-for="k in wellKpis" :key="k.label" class="kpi">
              <dt><span aria-hidden="true">{{ k.emoji }}</span> {{ k.label }}</dt>
              <dd class="num">{{ k.value }}</dd>
              <span v-if="k.hint" class="kpi__hint">{{ k.hint }}</span>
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
    </div>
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

/* ---- Contatori ---- */
.counters { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border-radius: var(--radius-sm); background: var(--surface-2); }
.counters div { display: flex; flex-direction: column; align-items: center; padding: 12px 6px; min-width: 0; }
.counters div + div { border-left: 1px solid var(--border); }
.counters strong { font-size: 1.35rem; font-weight: 500; letter-spacing: -0.02em; }
.counters span { font-size: 0.74rem; color: var(--text-muted); }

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
  .fin { grid-template-columns: minmax(0, 1fr); }
}
@container (max-width: 420px) {
  .flows dd { font-size: 1rem; }
}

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
}
@media (max-width: 480px) {
  .tile { padding: 16px; }
  .strip__mood { width: 28px; height: 28px; font-size: 0.85rem; }
}
@media (prefers-reduced-motion: reduce) {
  .hero__lvl, .tile, .flowbar span, .bar span, .check, .chip { transition: none; }
  .hero__lvl-bar span, .strip__bar { animation: none; }
}
</style>
