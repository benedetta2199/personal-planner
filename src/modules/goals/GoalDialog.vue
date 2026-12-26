<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import UiDialog from '@/core/ui/UiDialog.vue'
import UiButton from '@/core/ui/UiButton.vue'
import UiCombobox, { type ComboOption } from '@/core/ui/UiCombobox.vue'
import UiDatePicker from '@/core/ui/UiDatePicker.vue'
import UiSegmented from '@/core/ui/UiSegmented.vue'
import { toast } from '@/core/ui/toast'
import { uid } from '@/core/utils/persisted'
import { GOAL_AREAS, safeUrl, type Goal } from './domain'
import { useGoalsStore } from './store'
import { AUTO_RULES, normalizeRule, reviseRule, ruleCategory, ruleMeta, ruleTitle, type AutoRule, type AutoRuleKind } from './autoRules'
import { catKey } from './insights'
import { METRICS, WELL_METRICS, type WellMetric } from './wellbeing'
import { useAutoGoals } from './useAutoGoals'

/** `draft`: regola proposta da un suggerimento, da rivedere prima di creare l'obiettivo. */
const props = defineProps<{ open: boolean; goal: Goal | null; draft?: AutoRule | null }>()
const emit = defineEmits<{ close: [] }>()
const store = useGoalsStore()
const auto = useAutoGoals()

type GoalMode = 'manual' | 'auto'
const MODES: { value: GoalMode; label: string }[] = [
  { value: 'manual', label: 'Con tappe' },
  { value: 'auto', label: 'Automatico' },
]
const mode = ref<GoalMode>('manual')
const rule = reactive({ kind: 'category-cap' as string, category: '', amount: '', metric: 'water' as WellMetric, min: '' })
const metricOptions: ComboOption[] = WELL_METRICS.map((m) => ({ value: m, label: METRICS[m].label, emoji: METRICS[m].emoji }))
const isHabit = computed(() => rule.kind === 'habit')
/** Soglia giornaliera: il sonno si scrive in ore («7,5») e si salva in minuti. */
const minValue = computed(() => {
  const n = Number(rule.min.replace(/\./g, rule.metric === 'sleep' ? '.' : '').replace(',', '.').trim())
  if (!rule.min.trim() || !Number.isFinite(n) || n <= 0) return null
  return rule.metric === 'sleep' ? Math.round(n * 60) : Math.round(n)
})
const minToInput = (r: AutoRule) => (r.kind !== 'habit' ? '' : r.metric === 'sleep' ? String(Math.round((r.min / 60) * 100) / 100).replace('.', ',') : String(r.min))
/** Le regole superate restano selezionabili solo per gli obiettivi che già le usano. */
const ruleOptions = computed<ComboOption[]>(() => AUTO_RULES.filter((r) => !r.legacy || props.goal?.auto?.kind === r.kind).map((r) => ({ value: r.kind, label: r.label })))
const categoryOptions = computed<ComboOption[]>(() => auto.categories.value.map((c) => ({ value: c, label: c })))
const meta = computed(() => ruleMeta(rule.kind as AutoRuleKind) ?? AUTO_RULES[0])
/** Importo scritto dall'utente nell'unità della regola: euro («299,90») → centesimi; percentuale o numero di acquisti → intero. */
const amountValue = computed(() => {
  const n = Number(rule.amount.replace(/\./g, '').replace(',', '.').replace('%', '').trim())
  if (!rule.amount.trim() || !Number.isFinite(n) || n < 0) return null
  return meta.value.unit === 'money' ? Math.round(n * 100) : Math.round(n)
})
const toInput = (r: AutoRule) => ('amount' in r ? ((ruleMeta(r.kind)?.unit ?? 'money') === 'money' ? String(r.amount / 100).replace('.', ',') : String(r.amount)) : '')
const amountLabel = computed(() => {
  switch (rule.kind) {
    case 'save-rate': return 'Almeno (% delle entrate)'
    case 'category-count': return 'Al massimo (acquisti al mese)'
    case 'save-min': return `Almeno (${auto.baseCurrency.value} al mese)`
    case 'liquidity-target': return `Liquidità da raggiungere (${auto.baseCurrency.value})`
    case 'habit': return 'Giorni a settimana (1–7)'
    default: return `Al massimo (${auto.baseCurrency.value} al mese)`
  }
})
const builtRule = computed(() => (mode.value === 'auto' ? normalizeRule({ kind: rule.kind, category: rule.category, amount: amountValue.value, metric: rule.metric, min: minValue.value }) : null))
const titlePlaceholder = computed(() => (builtRule.value ? ruleTitle(builtRule.value, auto.money) : mode.value === 'auto' ? 'Es. Meno di 200 € al mese in Ristoranti' : 'Es. Correre una mezza maratona'))

interface MilestoneForm { id: string; title: string; due: string; done: boolean }
const form = reactive({ title: '', area: 'crescita', why: '', description: '', link: '', targetDate: '', manualProgress: 0, milestones: [] as MilestoneForm[] })
const newMilestone = ref('')
const confirmDelete = ref(false)

watch(
  () => props.open,
  (o) => {
    if (!o) return
    const g = props.goal
    confirmDelete.value = false
    newMilestone.value = ''
    form.title = g?.title ?? ''
    form.area = g?.area ?? 'crescita'
    form.why = g?.why ?? ''
    form.description = g?.description ?? ''
    form.link = g?.link ?? ''
    form.targetDate = g?.targetDate ?? ''
    form.manualProgress = g?.manualProgress ?? 0
    form.milestones = (g?.milestones ?? []).map((m) => ({ ...m, due: m.due ?? '' }))
    const r = g?.auto ?? (g ? null : props.draft ?? null)
    mode.value = r ? 'auto' : 'manual'
    rule.kind = r?.kind ?? 'category-cap'
    rule.category = r ? ruleCategory(r) ?? '' : ''
    rule.metric = r?.kind === 'habit' ? r.metric : 'water'
    rule.min = r ? minToInput(r) : ''
    rule.amount = r ? toInput(r) : ''
  },
  { immediate: true },
)

const areaOptions: ComboOption[] = GOAL_AREAS.map((a) => ({ value: a.id, label: a.label, emoji: a.emoji }))
const linkInvalid = computed(() => !!form.link.trim() && !safeUrl(form.link))
const valid = computed(() => (mode.value === 'auto' ? !!builtRule.value : !!form.title.trim()) && !linkInvalid.value)

function addMilestone() {
  const t = newMilestone.value.trim()
  if (!t) return
  form.milestones.push({ id: uid(), title: t, due: '', done: false })
  newMilestone.value = ''
}
function move(i: number, d: number) {
  const j = i + d
  if (j < 0 || j >= form.milestones.length) return
  const [m] = form.milestones.splice(i, 1)
  form.milestones.splice(j, 0, m)
}

function save() {
  if (!valid.value) return
  const isAuto = mode.value === 'auto' && !!builtRule.value
  let autoRule: AutoRule | null = isAuto ? builtRule.value : null
  const cur = new Date().toISOString().slice(0, 7)
  if (autoRule && props.goal) {
    // Modifica: la nuova soglia vale da questo mese, i mesi passati restano valutati con la loro.
    autoRule = reviseRule(props.goal.auto, autoRule, cur, props.goal.createdAt?.slice(0, 7) || cur)
  } else if (autoRule && props.draft && props.draft.kind === autoRule.kind && catKey(ruleCategory(props.draft) ?? '') === catKey(ruleCategory(autoRule) ?? '')) {
    // Suggerimento ritoccato: resta «proposto» e conserva l'abitudine di partenza.
    autoRule = { ...autoRule, origin: props.draft.origin, ...(props.draft.baseline !== undefined ? { baseline: props.draft.baseline } : {}) } as AutoRule
  }
  const draft = {
    title: form.title.trim() || (autoRule ? ruleTitle(autoRule, auto.money) : ''),
    area: autoRule?.kind === 'habit' ? METRICS[autoRule.metric].area : isAuto ? 'finanze' : form.area,
    auto: autoRule,
    why: form.why.trim() || undefined,
    description: form.description.trim() || undefined,
    link: safeUrl(form.link) ?? undefined,
    targetDate: form.targetDate || null,
    manualProgress: Math.min(100, Math.max(0, Number(form.manualProgress) || 0)),
    milestones: isAuto ? [] : form.milestones.filter((m) => m.title.trim()).map((m) => ({ ...m, title: m.title.trim(), due: m.due || null })),
  }
  if (props.goal) store.update(props.goal.id, draft)
  else store.add(draft)
  emit('close')
}
function remove() {
  if (!props.goal) return
  if (!confirmDelete.value) {
    confirmDelete.value = true
    return
  }
  const { title } = props.goal
  const undo = store.remove(props.goal.id)
  emit('close')
  toast({ message: `Obiettivo eliminato: «${title}»`, icon: 'trash', action: { label: 'Annulla', run: undo } })
}
</script>

<template>
  <UiDialog :open="open" :title="goal ? 'Modifica obiettivo' : 'Nuovo obiettivo'" :width="620" guard @close="emit('close')">
    <form id="goal-form" class="gf" @submit.prevent="save">
      <UiSegmented v-model="mode" :options="MODES" label="Tipo di obiettivo" class="gf__mode" />

      <fieldset v-if="mode === 'auto'" class="gf__auto">
        <legend class="sr-only">Regola automatica</legend>
        <p v-if="isHabit" class="muted small">Ogni settimana l'app controlla le pagine del giorno dell'Agenda e conta i giorni in cui hai raggiunto la soglia. Se cambi il numero di giorni, vale da questa settimana.</p>
        <p v-else class="muted small">Ogni mese l'app controlla i movimenti delle Finanze e segna se la regola è stata rispettata. Se cambi la soglia, vale da questo mese: i mesi passati restano valutati con quella di allora.</p>
        <div class="gf__field">
          <span>Regola</span>
          <UiCombobox v-model="rule.kind" :options="ruleOptions" label="Regola" />
        </div>
        <div v-if="isHabit" class="gf__grid">
          <div class="gf__field">
            <span>Cosa</span>
            <UiCombobox v-model="rule.metric" :options="metricOptions" label="Abitudine" />
          </div>
          <label class="gf__field">
            <span>{{ METRICS[rule.metric].inputLabel }}</span>
            <input v-model="rule.min" class="input num" inputmode="decimal" :placeholder="rule.metric === 'steps' ? 'Es. 8000' : rule.metric === 'sleep' ? 'Es. 7' : 'Es. 8'" autocomplete="off" />
          </label>
        </div>
        <div v-if="meta.needsCategory || meta.needsAmount" class="gf__grid">
          <div v-if="meta.needsCategory" class="gf__field">
            <span>Categoria di spesa</span>
            <UiCombobox v-model="rule.category" :options="categoryOptions" label="Categoria di spesa" allow-create :empty-text="'Nessuna categoria di spesa'" />
          </div>
          <label v-if="meta.needsAmount" class="gf__field">
            <span>{{ amountLabel }}</span>
            <input v-model="rule.amount" class="input num" :inputmode="meta.unit === 'money' ? 'decimal' : 'numeric'" :placeholder="meta.unit === 'percent' ? 'Es. 15' : meta.unit === 'count' ? 'Es. 8' : meta.unit === 'days' ? 'Es. 5' : 'Es. 200'" autocomplete="off" />
          </label>
        </div>
      </fieldset>

      <label class="gf__field">
        <span>Obiettivo <em v-if="mode === 'auto'" class="muted">(facoltativo: si propone dalla regola)</em></span>
        <input v-model="form.title" class="input" :placeholder="titlePlaceholder" :required="mode === 'manual'" maxlength="140" autocomplete="off" />
      </label>
      <div class="gf__grid">
        <div v-if="mode === 'manual'" class="gf__field">
          <span>Area</span>
          <UiCombobox v-model="form.area" :options="areaOptions" label="Area" />
        </div>
        <div class="gf__field">
          <span>Entro il <em class="muted">(facoltativo)</em></span>
          <UiDatePicker v-model="form.targetDate" label="Data obiettivo" :shortcuts="false" />
        </div>
      </div>
      <label class="gf__field">
        <span>Perché è importante per me</span>
        <textarea v-model="form.why" class="input" rows="2" maxlength="600" placeholder="La motivazione da rileggere quando cala l'entusiasmo" />
      </label>
      <label class="gf__field">
        <span>Descrizione <em class="muted">(facoltativa)</em></span>
        <textarea v-model="form.description" class="input" rows="3" maxlength="2000" placeholder="Dettagli, criteri per considerarlo raggiunto, appunti…" />
      </label>
      <label class="gf__field">
        <span>Link <em class="muted">(facoltativo)</em></span>
        <input v-model="form.link" class="input" type="url" inputmode="url" maxlength="500" placeholder="https://… (documento, corso, iscrizione)" autocomplete="off" :aria-invalid="linkInvalid" />
        <small v-if="linkInvalid" class="gf__err">Indirizzo non valido: usa un link che inizi con http:// o https://</small>
      </label>

      <fieldset v-if="mode === 'manual'" class="gf__ms">
        <legend>Tappe</legend>
        <ol v-if="form.milestones.length">
          <li v-for="(m, i) in form.milestones" :key="m.id">
            <input v-model="m.done" type="checkbox" :aria-label="`Tappa ${i + 1} completata`" />
            <input v-model="m.title" class="input" :aria-label="`Tappa ${i + 1}`" maxlength="140" />
            <UiDatePicker v-model="m.due" :label="`Scadenza tappa ${i + 1}`" :shortcuts="false" class="gf__mdate" />
            <span class="gf__mact">
              <UiButton size="sm" variant="ghost" icon="arrowUp" aria-label="Sposta su" :disabled="i === 0" @click="move(i, -1)" />
              <UiButton size="sm" variant="ghost" icon="close" aria-label="Rimuovi tappa" @click="form.milestones.splice(i, 1)" />
            </span>
          </li>
        </ol>
        <div class="gf__add">
          <input v-model="newMilestone" class="input" placeholder="Aggiungi una tappa e premi Invio" maxlength="140" @keydown.enter.prevent="addMilestone" />
          <UiButton icon="plus" :disabled="!newMilestone.trim()" @click="addMilestone">Aggiungi</UiButton>
        </div>
        <p class="muted small">Le tappe con una data compaiono anche nel calendario dell'Agenda.</p>
      </fieldset>

      <label v-if="mode === 'manual' && !form.milestones.length" class="gf__field">
        <span>Avanzamento manuale: <strong class="num">{{ form.manualProgress }}%</strong></span>
        <input v-model.number="form.manualProgress" type="range" min="0" max="100" step="5" />
      </label>
    </form>
    <template #footer>
      <UiButton v-if="goal" variant="ghost" icon="trash" class="gf__del" @click="remove">{{ confirmDelete ? 'Conferma eliminazione' : 'Elimina' }}</UiButton>
      <UiButton @click="emit('close')">Annulla</UiButton>
      <UiButton type="submit" form="goal-form" variant="primary" :disabled="!valid">{{ goal ? 'Salva' : 'Crea obiettivo' }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.gf { display: flex; flex-direction: column; gap: 14px; }
.gf__field { display: flex; flex-direction: column; gap: 5px; font-size: 0.82rem; color: var(--text-secondary); min-width: 0; }
.gf__field em { font-style: normal; }
.gf__field .input { font-size: 0.95rem; color: var(--text-primary); }
.gf__grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; align-items: start; }
.gf__mode { align-self: flex-start; }
.gf__auto { border: 0; margin: 0; padding: 14px; border-radius: var(--radius); background: var(--surface-2); display: flex; flex-direction: column; gap: 12px; }
.gf__ms { border: 0; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.gf__ms legend { font-size: 0.82rem; color: var(--text-secondary); margin-bottom: 6px; padding: 0; }
.gf__ms ol { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.gf__ms li { display: grid; grid-template-columns: auto minmax(0, 1fr) 170px auto; gap: 6px; align-items: center; }
.gf__mact { display: flex; }
.gf__add { display: flex; gap: 8px; }
.gf__add .input { flex: 1; }
.gf__del { margin-right: auto; color: var(--negative); }
.gf__err { color: var(--negative); }
@media (max-width: 560px) {
  .gf__grid { grid-template-columns: 1fr; }
  .gf__ms li { grid-template-columns: auto minmax(0, 1fr) auto; }
  .gf__mdate { grid-column: 2 / -1; }
}
</style>
