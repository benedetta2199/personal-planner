<script setup lang="ts">
/** `embedded`: sotto-sezione del Planner, senza titolo di pagina proprio. */
const props = defineProps<{ embedded?: boolean }>()
import { computed, ref } from 'vue'
import UiPageHeader from '@/core/ui/UiPageHeader.vue'
import UiButton from '@/core/ui/UiButton.vue'
import UiSegmented from '@/core/ui/UiSegmented.vue'
import UiEmpty from '@/core/ui/UiEmpty.vue'
import UiIcon from '@/core/ui/UiIcon.vue'
import UiAlert from '@/core/ui/UiAlert.vue'
import { addDaysTo, daysBetween, fmtDayMonth, fmtFullDate, fmtShortDay, relativeDays, todayDay } from '@/core/utils/dates'
import { useOpenFromQuery, usePrimaryAction } from '@/core/ui/primaryAction'
import { SEPARATOR, vContextMenu, type MenuEntries } from '@/core/ui/contextMenu'
import { toast } from '@/core/ui/toast'
import GoalDialog from './GoalDialog.vue'
import SuggestionsPanel from './SuggestionsPanel.vue'
import { areaOf, linkLabel, nextMilestone, safeUrl, type Goal, type GoalStatus } from './domain'
import { useGoalsStore } from './store'
import { useAutoGoals } from './useAutoGoals'
import { isSpendingRule, type AutoRule, type MonthCheck, type MonthStatus, type RuleEvaluation } from './autoRules'
import { METRICS } from './wellbeing'

const store = useGoalsStore()
const auto = useAutoGoals()
const today = todayDay()
const filter = ref<GoalStatus | 'all'>('active')
const FILTERS = [
  { value: 'active' as const, label: 'In corso' },
  { value: 'paused' as const, label: 'In pausa' },
  { value: 'done' as const, label: 'Raggiunti' },
  { value: 'all' as const, label: 'Tutti' },
]

const list = computed(() =>
  store.goals
    .filter((g) => filter.value === 'all' || g.status === filter.value)
    .sort((a, b) => (a.targetDate ?? '9999').localeCompare(b.targetDate ?? '9999') || a.title.localeCompare(b.title, 'it')),
)
const active = computed(() => store.goals.filter((g) => g.status === 'active'))
const doneThisYear = computed(() => store.goals.filter((g) => g.status === 'done' && g.completedAt?.startsWith(today.slice(0, 4))).length)
const avgProgress = computed(() => (active.value.length ? active.value.reduce((s, g) => s + auto.progressOf(g), 0) / active.value.length : 0))
const dueSoon = computed(() => store.datedItems(today, addDaysTo(today, 30)).filter((i) => !i.done && i.goal.status === 'active').length)

const dialog = ref<{ open: boolean; goal: Goal | null; draft: AutoRule | null }>({ open: false, goal: null, draft: null })
const edit = (goal: Goal | null) => (dialog.value = { open: true, goal, draft: null })
/** «Modifica» su un suggerimento: nuovo obiettivo con la regola proposta già compilata. */
const customize = (draft: AutoRule) => (dialog.value = { open: true, goal: null, draft })
usePrimaryAction({ label: 'Nuovo obiettivo', run: () => edit(null) })
useOpenFromQuery(() => edit(null))

/** Tasto destro (o pressione prolungata) su un obiettivo: le stesse azioni dei pulsanti, più l'eliminazione con «Annulla». */
function goalMenu(g: Goal): MenuEntries {
  return [
    { heading: g.title },
    { label: 'Modifica', icon: 'edit', key: 'm', run: () => edit(g) },
    g.status === 'active' && { label: 'Raggiunto', icon: 'check', key: 'r', run: () => store.setStatus(g.id, 'done') },
    g.status === 'active' && { label: 'Metti in pausa', icon: 'clock', key: 'p', run: () => store.setStatus(g.id, 'paused') },
    g.status === 'paused' && { label: 'Riprendi', icon: 'refresh', key: 'p', run: () => store.setStatus(g.id, 'active') },
    g.status === 'done' && { label: 'Riapri', icon: 'refresh', key: 'r', run: () => store.setStatus(g.id, 'active') },
    SEPARATOR,
    {
      label: 'Elimina',
      icon: 'trash',
      danger: true,
      run: () => toast({ message: `Obiettivo eliminato: «${g.title}»`, icon: 'trash', action: { label: 'Annulla', run: store.remove(g.id) } }),
    },
  ]
}

/** Card con i testi lunghi (motivazione, descrizione) aperti per intero. */
const expanded = ref(new Set<string>())
function toggleExpand(id: string) {
  const s = new Set(expanded.value)
  if (s.has(id)) s.delete(id)
  else s.add(id)
  expanded.value = s
}
/** Mostra «Leggi tutto» solo se i testi possono superare le righe visibili. */
const isLong = (g: Goal) => (g.why?.length ?? 0) > 140 || (g.description?.length ?? 0) > 160 || (g.description?.split('\n').length ?? 0) > 3

const quick = ref<Record<string, string>>({})
function addQuick(g: Goal) {
  const t = quick.value[g.id]?.trim()
  if (!t) return
  store.addMilestone(g.id, t)
  quick.value[g.id] = ''
}

function deadline(g: Goal) {
  if (!g.targetDate) return null
  const n = daysBetween(today, g.targetDate)
  return { text: `${fmtFullDate(g.targetDate)} · ${relativeDays(g.targetDate, today)}`, late: n < 0 && g.status !== 'done' }
}
const pct = (v: number) => `${Math.round(v * 100)}%`

// ---- Obiettivi automatici ---------------------------------------------------------------
const STATUS_LABEL: Record<MonthStatus, string> = { met: 'Rispettato', missed: 'Non rispettato', 'on-track': 'In linea', 'at-risk': 'A rischio', 'no-data': 'Nessun dato' }
/** Periodi: mese («AAAA-MM», finanze) o settimana dal lunedì («AAAA-MM-GG», benessere). */
const isWeek = (p: string) => p.length === 10
const monthShort = (p: string) =>
  isWeek(p) ? fmtDayMonth(p).replace('.', '') : new Date(`${p}-15T12:00:00`).toLocaleDateString('it-IT', { month: 'short' }).replace('.', '')
const monthLong = (p: string) => (isWeek(p) ? `Settimana dal ${fmtDayMonth(p)}` : new Date(`${p}-15T12:00:00`).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' }))
const fmt = (g: Goal, v: number) => auto.format(g.auto!, v)
/** Riga del mese in corso: quanto speso/risparmiato rispetto alla soglia. */
function currentText(g: Goal, c: MonthCheck): string {
  const r = g.auto!
  const v = fmt(g, c.value)
  if (c.target === null) return r.kind === 'save-more' ? `Risparmiato finora ${v} · manca il mese precedente per il confronto` : `Speso finora ${v} · manca il mese precedente per il confronto`
  const t = fmt(g, c.target)
  switch (r.kind) {
    case 'category-less': return `Speso ${v} su ${t} il mese scorso`
    case 'save-more': return `Risparmiato finora ${v} · ${t} il mese scorso`
    case 'save-min': return `Risparmiato finora ${v} · obiettivo ${t}`
    case 'save-rate': return `Tasso di risparmio previsto a fine mese ≈ ${v} · obiettivo ${t}`
    case 'liquidity-target': return `Liquidità ${v} su ${t}`
    case 'category-count': return `${v} su ${Math.round(c.target)} al massimo`
    case 'habit': return `Questa settimana: ${v} su ${Math.round(c.target)} con ${METRICS[r.metric].fmt(r.min)}`
    default: return `Speso ${v} su ${t}`
  }
}
/** Seconda riga: stima a fine mese, margine settimanale o, se sforato, come limitare il danno. */
function paceText(g: Goal, c: MonthCheck): string | null {
  const r = g.auto!
  if (c.target === null) return null
  if (isSpendingRule(r)) {
    if (c.status === 'missed') return r.kind === 'category-less' ? null : `Soglia superata di ${fmt(g, c.value - c.target)}: limitare il danno nei giorni che restano conta comunque.`
    const parts: string[] = []
    if (c.projected !== null) parts.push(`a fine mese ≈ ${fmt(g, c.projected)}`)
    if (c.weekly !== null) parts.push(`margine: ${fmt(g, c.weekly)} a settimana`)
    return parts.length ? parts.join(' · ') : null
  }
  if (r.kind === 'habit') {
    if (c.value >= c.target) return 'Obiettivo della settimana raggiunto: i giorni in più consolidano l\'abitudine.'
    const need = c.target - c.value
    if (c.status === 'missed') return 'Questa settimana non si arriva più alla soglia: ogni giorno fatto conta comunque per l\'abitudine.'
    return `Mancano ${need} ${need === 1 ? 'giorno' : 'giorni'}, ne restano ${c.remaining ?? 0} (oggi compreso, se non ancora fatto).`
  }
  if (r.kind === 'save-min' || r.kind === 'save-more') return c.projected !== null ? `a fine mese ≈ ${fmt(g, c.projected)}, con le entrate e le spese fisse attese` : null
  if (r.kind === 'liquidity-target' && g.targetDate && c.value < c.target) {
    const left = Math.max(1, (Number(g.targetDate.slice(0, 4)) - Number(today.slice(0, 4))) * 12 + Number(g.targetDate.slice(5, 7)) - Number(today.slice(5, 7)))
    return `Servono circa ${auto.money(Math.ceil((c.target - c.value) / left))} al mese per arrivarci entro ${fmtFullDate(g.targetDate)}`
  }
  return null
}
/** Riempimento della barra del mese in corso: quota della soglia usata (spese) o raggiunta (risparmio). */
const usage = (c: MonthCheck) => (c.target && c.target > 0 ? Math.min(1, Math.max(0, c.value / c.target)) : c.value > 0 ? 1 : 0)
const historyTitle = (g: Goal, h: MonthCheck) => {
  if (h.status === 'no-data') return `${monthLong(h.month)} · ${STATUS_LABEL[h.status]}`
  const what = isSpendingRule(g.auto!) ? 'speso' : g.auto!.kind === 'liquidity-target' ? 'liquidità' : g.auto!.kind === 'save-rate' ? 'tasso' : g.auto!.kind === 'habit' ? 'fatto' : 'risparmiato'
  return `${monthLong(h.month)} · ${STATUS_LABEL[h.status]} · ${what} ${fmt(g, h.value)}${h.target !== null ? ` (soglia ${fmt(g, h.target)})` : ''}`
}
const summaryText = (e: RuleEvaluation) => {
  const week = isWeek(e.current.month)
  const unit = (n: number) => (week ? (n === 1 ? 'settimana' : 'settimane') : n === 1 ? 'mese' : 'mesi')
  return e.evaluated
    ? `Rispettato ${e.met} ${e.met === 1 ? (week ? 'settimana' : 'mese') : unit(e.met)} su ${e.evaluated}${e.streak > 1 ? ` · ${e.streak} di fila` : ''}`
    : week ? 'Ancora nessuna settimana chiusa da valutare' : 'Ancora nessun mese chiuso da valutare'
}
</script>

<template>
  <div class="gv">
    <!-- Dentro l'agenda «Nuovo obiettivo» è il pulsante principale dell'intestazione (AgendaAddMenu): qui non si ripete. -->
    <UiPageHeader :title="props.embedded ? undefined : 'Obiettivi'" subtitle="Mete a lungo termine, divise in tappe concrete">
      <UiButton v-if="!props.embedded" variant="primary" icon="plus" @click="edit(null)">Nuovo obiettivo</UiButton>
    </UiPageHeader>
    <UiAlert v-if="store.saveFailed" tone="critical" title="Salvataggio non riuscito">Il browser non permette di salvare i dati: le ultime modifiche andranno perse alla chiusura.</UiAlert>

    <div class="grid grid-kpi">
      <div class="kpi kpi--brand"><span class="kpi__label">In corso</span><span class="kpi__value num">{{ active.length }}</span></div>
      <div class="kpi"><span class="kpi__label">Avanzamento medio</span><span class="kpi__value num">{{ pct(avgProgress) }}</span></div>
      <div class="kpi"><span class="kpi__label">Scadenze nei prossimi 30 giorni</span><span class="kpi__value num">{{ dueSoon }}</span></div>
      <div class="kpi"><span class="kpi__label">Raggiunti nel {{ today.slice(0, 4) }}</span><span class="kpi__value num">{{ doneThisYear }}</span></div>
    </div>

    <SuggestionsPanel @customize="customize" />

    <UiSegmented v-model="filter" :options="FILTERS" label="Filtra obiettivi" class="gv__filter" />

    <section v-if="!list.length" class="panel">
      <UiEmpty :title="store.goals.length ? 'Nessun obiettivo in questa vista' : 'Definisci il tuo primo obiettivo'" icon="target">
        Un buon obiettivo ha una data e qualche tappa intermedia: le tappe con una data compaiono anche nel calendario dell'Agenda.
        <template #actions><UiButton variant="primary" icon="plus" @click="edit(null)">Nuovo obiettivo</UiButton></template>
      </UiEmpty>
    </section>

    <div v-else class="gv__grid">
      <article v-for="g in list" :key="g.id" v-context-menu="() => goalMenu(g)" class="goal" :class="`goal--${g.status}`" :style="{ '--c': `var(${areaOf(g.area).color})` }">
        <header class="goal__head">
          <span class="goal__emoji" aria-hidden="true">{{ areaOf(g.area).emoji }}</span>
          <div class="goal__title">
            <h2 :title="g.title">{{ g.title }}</h2>
            <span class="muted small">{{ areaOf(g.area).label }}</span>
          </div>
          <UiButton size="sm" variant="ghost" icon="edit" aria-label="Modifica obiettivo" @click="edit(g)" />
        </header>

        <div v-if="g.why || g.description || safeUrl(g.link)" class="goal__info" :class="{ open: expanded.has(g.id) }">
          <p v-if="g.why" class="goal__why clamp">«{{ g.why }}»</p>
          <p v-if="g.description" class="goal__desc clamp">{{ g.description }}</p>
          <button v-if="isLong(g)" type="button" class="goal__more small" :aria-expanded="expanded.has(g.id)" @click="toggleExpand(g.id)">
            {{ expanded.has(g.id) ? 'Mostra meno' : 'Leggi tutto' }}
          </button>
          <a v-if="safeUrl(g.link)" :href="safeUrl(g.link)!" target="_blank" rel="noopener noreferrer" class="goal__link small" :title="safeUrl(g.link)!">
            <UiIcon name="link" :size="14" />
            <span>{{ linkLabel(safeUrl(g.link)!) }}</span>
          </a>
        </div>

        <div class="goal__progress">
          <div class="bar" role="progressbar" :aria-valuenow="Math.round(auto.progressOf(g) * 100)" aria-valuemin="0" aria-valuemax="100" :aria-label="`Avanzamento di ${g.title}`"><span :style="{ width: pct(auto.progressOf(g)) }" /></div>
          <strong class="num">{{ pct(auto.progressOf(g)) }}</strong>
        </div>
        <div v-if="g.auto && auto.evaluationOf(g)" class="auto">
          <template v-for="e in [auto.evaluationOf(g)!]" :key="e.current.month">
            <p v-if="auto.loadingOf(g)" class="muted small">{{ g.auto.kind === 'habit' ? 'Caricamento delle pagine del giorno…' : 'Caricamento dei movimenti…' }}</p>
            <template v-else>
              <div class="auto__now">
                <span class="auto__month small">{{ isWeek(e.current.month) ? 'Questa settimana' : monthLong(e.current.month) }}</span>
                <span v-if="g.auto.graduated" class="auto__badge small is-graduated" title="Abitudine consolidata: avviso solo se sforato">Consolidato</span>
                <span class="auto__badge small" :class="`is-${e.current.status}`">{{ STATUS_LABEL[e.current.status] }}</span>
              </div>
              <div class="auto__bar" :class="`is-${e.current.status}`" role="img" :aria-label="currentText(g, e.current)"><span :style="{ width: pct(usage(e.current)) }" /></div>
              <p class="small auto__text">{{ currentText(g, e.current) }}</p>
              <p v-if="paceText(g, e.current)" class="small auto__pace" :class="{ 'is-missed': e.current.status === 'missed' }">{{ paceText(g, e.current) }}</p>
              <ol class="auto__hist" :aria-label="summaryText(e)">
                <li v-for="h in e.history" :key="h.month" :class="`is-${h.status}`" :title="historyTitle(g, h)">
                  <span class="auto__dot" aria-hidden="true"><UiIcon v-if="h.status === 'met'" name="check" :size="12" /><UiIcon v-else-if="h.status === 'missed'" name="close" :size="12" /></span>
                  <span class="auto__m">{{ monthShort(h.month) }}</span>
                  <span class="sr-only">{{ historyTitle(g, h) }}</span>
                </li>
              </ol>
              <p class="muted small">{{ summaryText(e) }}</p>
            </template>
          </template>
        </div>

        <p v-if="deadline(g)" class="goal__deadline small" :class="{ late: deadline(g)!.late }"><UiIcon name="flag" :size="14" /> {{ deadline(g)!.text }}</p>

        <ul v-if="g.milestones.length" class="ms">
          <li v-for="m in g.milestones" :key="m.id" :class="{ done: m.done, next: nextMilestone(g)?.id === m.id }">
            <label :title="m.title">
              <input type="checkbox" :checked="m.done" @change="store.toggleMilestone(g.id, m.id)" />
              <span>{{ m.title }}</span>
            </label>
            <span v-if="m.due" class="ms__due small" :class="{ late: !m.done && m.due < today }">{{ fmtShortDay(m.due) }}</span>
          </li>
        </ul>
        <form v-if="g.status === 'active' && !g.auto" class="goal__quick" @submit.prevent="addQuick(g)">
          <input v-model="quick[g.id]" class="input" placeholder="+ Aggiungi tappa" :aria-label="`Nuova tappa per ${g.title}`" maxlength="140" />
        </form>

        <footer class="goal__foot">
          <template v-if="g.status === 'active'">
            <UiButton size="sm" icon="check" @click="store.setStatus(g.id, 'done')">Raggiunto</UiButton>
            <UiButton size="sm" variant="ghost" @click="store.setStatus(g.id, 'paused')">Metti in pausa</UiButton>
          </template>
          <template v-else-if="g.status === 'paused'">
            <UiButton size="sm" @click="store.setStatus(g.id, 'active')">Riprendi</UiButton>
          </template>
          <template v-else>
            <span class="goal__done small"><UiIcon name="checkCircle" :size="15" /> Raggiunto{{ g.completedAt ? ` il ${fmtFullDate(g.completedAt.slice(0, 10))}` : '' }}</span>
            <UiButton size="sm" variant="ghost" @click="store.setStatus(g.id, 'active')">Riapri</UiButton>
          </template>
        </footer>
      </article>
    </div>

    <GoalDialog :open="dialog.open" :goal="dialog.goal" :draft="dialog.draft" @close="dialog.open = false" />
  </div>
</template>

<style scoped>
.gv { display: flex; flex-direction: column; gap: 20px; }
.gv__filter { align-self: flex-start; background: var(--surface); }
.kpi { background: var(--surface); border-radius: var(--radius-lg); padding: 18px 22px; display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.kpi__label { font-size: 0.84rem; color: var(--text-secondary); }
.kpi__value { font-size: 2.1rem; letter-spacing: -0.03em; line-height: 1; }
.kpi--brand { background: var(--brand); color: var(--on-brand); }
.kpi--brand .kpi__label { color: var(--on-brand); }
.gv__grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: var(--space-4); align-items: start; }
.goal { background: var(--surface); border-radius: var(--radius-lg); padding: 20px 22px; display: flex; flex-direction: column; gap: 12px; border-top: 4px solid var(--c); min-width: 0; }
.goal--paused { opacity: 0.7; }
.goal__head { display: flex; align-items: flex-start; gap: 12px; }
.goal__emoji { width: 42px; height: 42px; border-radius: 14px; display: grid; place-items: center; font-size: 1.3rem; background: color-mix(in srgb, var(--c) 16%, transparent); flex-shrink: 0; }
.goal__title { flex: 1; min-width: 0; }
/* Testi lunghi troncati con «…»: il titolo su 2 righe, i testi su 3 (aperti con «Leggi tutto»). */
.goal__title h2 {
  font-size: 1.08rem; font-weight: 600; overflow-wrap: anywhere;
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden;
}
.goal__info { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.clamp { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; line-clamp: 3; overflow: hidden; overflow-wrap: anywhere; }
.goal__info.open .clamp { display: block; -webkit-line-clamp: unset; line-clamp: none; }
.goal__why { font-size: 0.88rem; color: var(--text-secondary); font-style: italic; }
.goal__desc { font-size: 0.88rem; color: var(--text-primary); white-space: pre-line; }
.goal__more { all: unset; align-self: flex-start; cursor: pointer; color: var(--accent); font-weight: 500; }
.goal__more:hover { text-decoration: underline; }
.goal__more:focus-visible { outline: 2px solid var(--accent); border-radius: 4px; }
.goal__link { display: inline-flex; align-items: center; gap: 6px; align-self: flex-start; max-width: 100%; padding: 3px 10px; border-radius: 999px; background: var(--surface-2); color: var(--text-secondary); }
.goal__link span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.goal__link:hover { color: var(--text-primary); text-decoration: none; background: color-mix(in srgb, var(--c) 14%, var(--surface)); }
.goal__progress { display: flex; align-items: center; gap: 10px; }
.bar { flex: 1; height: 8px; border-radius: 999px; background: var(--surface-2); overflow: hidden; }
.bar span { display: block; height: 100%; background: var(--c); border-radius: inherit; transition: width 0.3s ease; }
.goal--done .bar span { background: var(--positive); }
.goal__deadline { display: flex; align-items: center; gap: 6px; color: var(--text-secondary); margin-top: -4px; }
.goal__deadline.late { color: var(--negative); }
.ms { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
.ms li { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 5px 8px; border-radius: 10px; }
.ms li.next { background: var(--surface-2); }
.ms label { display: flex; align-items: center; gap: 8px; cursor: pointer; min-width: 0; font-size: 0.9rem; }
.ms label span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.ms label input { flex: none; }
.ms li.done label span { text-decoration: line-through; color: var(--text-muted); }
.ms__due { color: var(--text-muted); white-space: nowrap; }
.ms__due.late { color: var(--negative); font-weight: 500; }
.goal__quick .input { width: 100%; height: 34px; border-style: dashed; font-size: 0.86rem; }
.goal__foot { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; border-top: 1px solid var(--border); padding-top: 12px; }
.goal__done { display: inline-flex; align-items: center; gap: 6px; color: var(--positive); margin-right: auto; }
.auto { display: flex; flex-direction: column; gap: 8px; padding: 12px 14px; border-radius: var(--radius); background: var(--surface-2); }
.auto__now { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.auto__month { color: var(--text-secondary); text-transform: capitalize; }
.auto__badge { padding: 2px 10px; border-radius: 999px; font-weight: 600; background: var(--surface); }
.auto__badge.is-met, .auto__badge.is-on-track { color: var(--positive); }
.auto__badge.is-at-risk { color: var(--status-warning, var(--series-6)); }
.auto__badge.is-missed { color: var(--negative); }
.auto__badge.is-no-data { color: var(--text-muted); }
.auto__bar { height: 6px; border-radius: 999px; background: var(--surface); overflow: hidden; }
.auto__bar span { display: block; height: 100%; border-radius: inherit; background: var(--positive); transition: width 0.3s ease; }
.auto__bar.is-at-risk span { background: var(--status-warning, var(--series-6)); }
.auto__bar.is-missed span { background: var(--negative); }
.auto__bar.is-no-data span { background: var(--text-muted); }
.auto__text { color: var(--text-primary); }
.auto__pace { color: var(--text-secondary); margin-top: -4px; }
.auto__pace.is-missed { color: var(--negative); }
.auto__now .auto__badge.is-graduated { margin-left: auto; color: var(--text-secondary); }
.auto__hist { list-style: none; margin: 4px 0 0; padding: 0; display: flex; gap: 6px; }
.auto__hist li { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 3px; min-width: 0; }
.auto__dot { width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center; background: var(--surface); border: 1px dashed var(--border-strong); color: #fff; }
.auto__hist li.is-met .auto__dot { background: var(--positive); border: 0; }
.auto__hist li.is-missed .auto__dot { background: var(--negative); border: 0; }
.auto__m { font-size: 0.7rem; color: var(--text-muted); }
@media (max-width: 420px) { .gv__grid { grid-template-columns: minmax(0, 1fr); } }
</style>
