<script setup lang="ts">
/**
 * Inserimento e modifica di un task o di un evento. In vista minima solo nome e data (o intervallo di
 * date per gli eventi su più giorni); «Altre opzioni», chiusa di default per un nuovo impegno, raccoglie
 * categoria (facoltativa), cadenza, modo di calcolo (date fisse / dal completamento), preavviso e note.
 */
import { computed, reactive, ref, watch } from 'vue'
import UiDialog from '@/core/ui/UiDialog.vue'
import UiButton from '@/core/ui/UiButton.vue'
import UiAlert from '@/core/ui/UiAlert.vue'
import UiSegmented from '@/core/ui/UiSegmented.vue'
import UiDatePicker from '@/core/ui/UiDatePicker.vue'
import UiIcon from '@/core/ui/UiIcon.vue'
import { toast } from '@/core/ui/toast'
import { addDaysTo, daysBetween, fmtShortDay, isoWeekday, WEEKDAY_SHORT } from '@/core/utils/dates'
import { CATEGORIES, categoryOf, REMIND_OPTIONS, remindLabel } from '../domain/catalog'
import { isValidDay, previewDates, recurrenceLabel, UNIT_LABEL, type CommitmentKind, type RepeatUnit, type ScheduleMode } from '../domain/recurrence'
import { useAgendaStore } from '../store/agendaStore'

const store = useAgendaStore()
const ed = store.editor

const KINDS: { value: CommitmentKind; label: string }[] = [
  { value: 'task', label: 'Task' },
  { value: 'event', label: 'Evento' },
]

/** Cadenze rapide; «custom» apre i campi «ogni N unità». */
const PRESETS: { id: string; label: string; unit: RepeatUnit; every: number }[] = [
  { id: 'none', label: 'Una volta', unit: 'none', every: 1 },
  { id: 'day', label: 'Ogni giorno', unit: 'day', every: 1 },
  { id: 'week', label: 'Ogni settimana', unit: 'week', every: 1 },
  { id: 'half', label: 'Ogni mezzo mese', unit: 'halfmonth', every: 1 },
  { id: 'month', label: 'Ogni mese', unit: 'month', every: 1 },
  { id: 'm3', label: 'Ogni 3 mesi', unit: 'month', every: 3 },
  { id: 'm6', label: 'Ogni 6 mesi', unit: 'month', every: 6 },
  { id: 'year', label: 'Ogni anno', unit: 'year', every: 1 },
  { id: 'y2', label: 'Ogni 2 anni', unit: 'year', every: 2 },
]

const form = reactive({
  kind: 'task' as CommitmentKind,
  title: '',
  /** Vuota = senza categoria (il default). */
  category: '',
  start: store.today,
  /** Solo eventi: ultimo giorno (vuoto = evento di un giorno). */
  end: '',
  unit: 'none' as RepeatUnit,
  every: 1,
  weekdays: [] as number[],
  mode: 'fixed' as ScheduleMode,
  remindDays: 7,
  notes: '',
  until: '',
})
const custom = ref(false)
const confirmDelete = ref(false)
/** «Altre opzioni» aperta. */
const more = ref(false)
const DEFAULT_REMIND = 7

watch(
  () => ed.open,
  (open) => {
    if (!open) return
    confirmDelete.value = false
    // «Duplica»: si parte da tutti i dati dell'originale, ma si salva come nuovo impegno.
    const c = ed.commitment ?? ed.copy
    const t = ed.template
    form.kind = ed.kind
    form.title = c?.title ?? t?.title ?? ''
    form.category = c?.category ?? t?.category ?? ''
    form.start = c?.start ?? ed.date ?? store.today
    form.end = c?.end ?? ''
    form.unit = c?.repeat.unit ?? t?.repeat.unit ?? 'none'
    form.every = c?.repeat.every ?? t?.repeat.every ?? 1
    form.weekdays = [...(c?.repeat.weekdays ?? [])]
    form.mode = c?.mode ?? t?.mode ?? 'fixed'
    form.remindDays = c?.remindDays ?? t?.remindDays ?? DEFAULT_REMIND
    form.notes = c?.notes ?? t?.notes ?? ''
    form.until = c?.until ?? ''
    custom.value = !PRESETS.some((p) => p.unit === form.unit && p.every === form.every)
    // Nuovo impegno: chiusa. In modifica (o da un modello) si apre se c'è già qualcosa oltre nome e data.
    more.value = !!(form.category || form.unit !== 'none' || form.notes || form.until || form.remindDays !== DEFAULT_REMIND)
  },
  { immediate: true },
)

const presetId = computed(() => (custom.value ? 'custom' : PRESETS.find((p) => p.unit === form.unit && p.every === form.every)?.id ?? 'custom'))
function pickPreset(id: string) {
  if (id === 'custom') {
    custom.value = true
    if (form.unit === 'none') form.unit = 'month'
    return
  }
  const p = PRESETS.find((x) => x.id === id)!
  custom.value = false
  form.unit = p.unit
  form.every = p.every
}

function toggleWeekday(d: number) {
  const days = form.weekdays.length ? form.weekdays : [isoWeekday(form.start)]
  form.weekdays = days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort()
}
const activeWeekdays = computed(() => (form.weekdays.length ? form.weekdays : isValidDay(form.start) ? [isoWeekday(form.start)] : []))

const isEvent = computed(() => form.kind === 'event')
const repeating = computed(() => form.unit !== 'none')
/** «Dal completamento» ha senso per i task con cadenze lunghe, non per eventi, attività quotidiane o su più giorni della settimana. */
const modeAllowed = computed(() => !isEvent.value && repeating.value && form.unit !== 'day' && !(form.unit === 'week' && activeWeekdays.value.length > 1))
const effectiveMode = computed<ScheduleMode>(() => (modeAllowed.value ? form.mode : 'fixed'))
const repeat = computed(() => ({ unit: form.unit, every: Math.max(1, Math.floor(Number(form.every) || 1)), ...(form.unit === 'week' && form.weekdays.length ? { weekdays: [...form.weekdays] } : {}) }))
const endBeforeStart = computed(() => isEvent.value && !!form.end && form.end < form.start)
const valid = computed(() => !!form.title.trim() && isValidDay(form.start) && (!form.until || form.until >= form.start) && !endBeforeStart.value)
/** Giorni in più dell'evento, per mostrare le anteprime come intervalli. */
const span = computed(() => (isEvent.value && form.end && form.end > form.start ? daysBetween(form.start, form.end) : 0))
/** Riepilogo delle opzioni extra, visibile con «Altre opzioni» chiusa. */
const extrasSummary = computed(() => {
  const cat = categoryOf(form.category)
  return [
    cat.id ? `${cat.emoji} ${cat.label}` : '',
    repeating.value ? recurrenceLabel(repeat.value, form.start) : '',
    remindLabel(form.remindDays),
    form.notes.trim() ? 'note' : '',
  ].filter(Boolean).join(' · ')
})
const preview = computed(() => (valid.value ? previewDates({ start: form.start, repeat: repeat.value, mode: effectiveMode.value }, 5) : []))
const previewLabel = (d: string) => {
  const year = (x: string) => (x.slice(0, 4) !== store.today.slice(0, 4) ? ` ${x.slice(0, 4)}` : '')
  if (!span.value) return `${fmtShortDay(d)}${year(d)}`
  const e = addDaysTo(d, span.value)
  return `${fmtShortDay(d)} → ${fmtShortDay(e)}${year(e)}`
}

function save() {
  if (!valid.value) return
  const draft = {
    kind: form.kind,
    title: form.title.trim(),
    category: form.category,
    start: form.start,
    end: isEvent.value && form.end && form.end > form.start ? form.end : null,
    repeat: repeat.value,
    mode: effectiveMode.value,
    remindDays: form.remindDays,
    notes: form.notes.trim() || undefined,
    until: repeating.value && form.until ? form.until : null,
    paused: ed.commitment?.paused ?? false,
  }
  if (ed.commitment) store.update(ed.commitment.id, draft)
  else store.add(draft)
  store.closeEditor()
}

function remove() {
  if (!ed.commitment) return
  if (!confirmDelete.value) {
    confirmDelete.value = true
    return
  }
  const undo = store.remove(ed.commitment.id)
  store.closeEditor()
  toast({ message: `${isEvent.value ? 'Evento eliminato' : 'Task eliminato'}: «${ed.commitment.title}»`, icon: 'trash', action: { label: 'Annulla', run: undo } })
}
</script>

<template>
  <UiDialog :open="ed.open" :title="`${ed.commitment ? 'Modifica' : 'Nuovo'} ${isEvent ? 'evento' : 'task'}`" :width="600" guard @close="store.closeEditor()">
    <form id="commitment-form" class="cf" @submit.prevent="save">
      <UiSegmented v-model="form.kind" :options="KINDS" label="Tipo" class="cf__kind" />
      <p class="muted small cf__kindhint">
        {{ isEvent ? 'Qualcosa che accade in una data o in più giorni (viaggio, compleanno, conferenza): niente da spuntare.' : 'Qualcosa da fare e segnare come fatto (scadenza, attività ricorrente).' }}
      </p>

      <label class="cf__field">
        <span>Cosa</span>
        <input
          v-model="form.title"
          class="input"
          :placeholder="isEvent ? 'Es. Vacanza in montagna, compleanno di Marta…' : 'Es. Revisione auto, cambio filtri condizionatore…'"
          required
          maxlength="120"
          autocomplete="off"
        />
      </label>

      <div v-if="isEvent" class="cf__grid">
        <div class="cf__field">
          <span>Dal</span>
          <UiDatePicker v-model="form.start" label="Primo giorno" required :shortcuts="false" />
        </div>
        <div class="cf__field">
          <span>Al <em class="muted">(facoltativo, per eventi su più giorni)</em></span>
          <UiDatePicker v-model="form.end" label="Ultimo giorno" :shortcuts="false" />
        </div>
      </div>
      <div v-else class="cf__field cf__half">
        <span>{{ repeating ? 'Prossima scadenza' : 'Data' }}</span>
        <UiDatePicker v-model="form.start" label="Prossima scadenza" required :shortcuts="false" />
      </div>
      <UiAlert v-if="endBeforeStart" tone="warning">L'ultimo giorno è precedente al primo.</UiAlert>

      <div class="cf__more" :class="{ open: more }">
        <button type="button" class="cf__toggle" :aria-expanded="more" aria-controls="cf-extra" @click="more = !more">
          <UiIcon name="chevron" :size="16" class="cf__chev" />
          <span class="cf__toggle-label">Altre opzioni</span>
          <span v-if="!more" class="muted small cf__sum">{{ extrasSummary }}</span>
        </button>
        <div v-show="more" id="cf-extra" class="cf__extra">
          <fieldset class="cf__set">
            <legend>Categoria <em class="muted">(facoltativa)</em></legend>
            <div class="cf__chips">
              <button type="button" class="chip" :class="{ on: !form.category }" :aria-pressed="!form.category" @click="form.category = ''">Nessuna</button>
              <button v-for="cat in CATEGORIES" :key="cat.id" type="button" class="chip" :class="{ on: form.category === cat.id }" :aria-pressed="form.category === cat.id" @click="form.category = cat.id">{{ cat.emoji }} {{ cat.label }}</button>
            </div>
          </fieldset>

          <fieldset class="cf__set">
            <legend>Si ripete</legend>
            <div class="cf__chips">
              <button v-for="p in PRESETS" :key="p.id" type="button" class="chip" :class="{ on: presetId === p.id }" :aria-pressed="presetId === p.id" @click="pickPreset(p.id)">{{ p.label }}</button>
              <button type="button" class="chip" :class="{ on: presetId === 'custom' }" :aria-pressed="presetId === 'custom'" @click="pickPreset('custom')">Personalizzata…</button>
            </div>
            <div v-if="presetId === 'custom'" class="cf__custom">
              <span>Ogni</span>
              <input v-model.number="form.every" class="input cf__num num" type="number" min="1" max="365" aria-label="Intervallo" />
              <select v-model="form.unit" class="input" aria-label="Unità">
                <option v-for="(l, u) in UNIT_LABEL" :key="u" :value="u">{{ form.every === 1 ? l[0] : l[1] }}</option>
              </select>
            </div>
            <div v-if="form.unit === 'week'" class="cf__days" role="group" aria-label="Giorni della settimana">
              <button v-for="(d, i) in WEEKDAY_SHORT" :key="d" type="button" class="day" :class="{ on: activeWeekdays.includes(i + 1) }" :aria-pressed="activeWeekdays.includes(i + 1)" @click="toggleWeekday(i + 1)">{{ d }}</button>
            </div>
          </fieldset>

          <fieldset v-if="modeAllowed" class="cf__set">
            <legend>Come si calcola la scadenza successiva</legend>
            <div class="cf__modes">
              <label class="mode" :class="{ on: form.mode === 'fixed' }">
                <input v-model="form.mode" type="radio" value="fixed" class="sr-only" />
                <strong>Date fisse</strong>
                <span>Sempre alla stessa data (es. bollo, assicurazione, revisione).</span>
              </label>
              <label class="mode" :class="{ on: form.mode === 'afterDone' }">
                <input v-model="form.mode" type="radio" value="afterDone" class="sr-only" />
                <strong>Dal completamento</strong>
                <span>Conta dal giorno in cui l'hai fatto (es. filtri, tagliando).</span>
              </label>
            </div>
          </fieldset>

          <div class="cf__grid">
            <label class="cf__field">
              <span>Avvisami</span>
              <select v-model.number="form.remindDays" class="input">
                <option v-for="n in REMIND_OPTIONS" :key="n" :value="n">{{ remindLabel(n) }}</option>
              </select>
            </label>
            <div v-if="repeating" class="cf__field">
              <span>Fino al <em class="muted">(facoltativo)</em></span>
              <UiDatePicker v-model="form.until" label="Ultima scadenza" :shortcuts="false" />
            </div>
          </div>

          <label class="cf__field">
            <span>Note</span>
            <textarea v-model="form.notes" class="input" rows="2" maxlength="1000" placeholder="Officina, costo, codice filtro…" />
          </label>

          <div v-if="preview.length" class="cf__preview">
            <p class="muted small">{{ recurrenceLabel(repeat, form.start) }}<template v-if="effectiveMode === 'afterDone'"> · date stimate, si aggiornano quando segni «fatto»</template></p>
            <ul>
              <li v-for="d in preview" :key="d">{{ previewLabel(d) }}</li>
            </ul>
          </div>
        </div>
      </div>
      <UiAlert v-if="form.until && form.until < form.start" tone="warning">La data di fine è precedente alla prima scadenza.</UiAlert>
    </form>
    <template #footer>
      <UiButton v-if="ed.commitment" variant="ghost" icon="trash" class="cf__del" @click="remove">{{ confirmDelete ? 'Conferma eliminazione' : 'Elimina' }}</UiButton>
      <UiButton @click="store.closeEditor()">Annulla</UiButton>
      <UiButton type="submit" form="commitment-form" variant="primary" :disabled="!valid">{{ ed.commitment ? 'Salva' : 'Aggiungi' }}</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.cf { display: flex; flex-direction: column; gap: 14px; }
.cf__field { display: flex; flex-direction: column; gap: 5px; font-size: 0.82rem; color: var(--text-secondary); min-width: 0; }
.cf__field em { font-style: normal; }
.cf__field .input { font-size: 0.95rem; color: var(--text-primary); }
.cf__grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; align-items: start; }
.cf__kind { align-self: flex-start; }
.cf__kindhint { margin-top: -6px; }
.cf__half { max-width: calc(50% - 6px); }
.cf__set { border: 0; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.cf__set legend { font-size: 0.82rem; color: var(--text-secondary); margin-bottom: 6px; padding: 0; }
.cf__set legend em { font-style: normal; }
.cf__more { border-top: 1px solid var(--border); padding-top: 4px; }
.cf__toggle {
  all: unset; box-sizing: border-box; width: 100%; display: flex; align-items: center; gap: 8px; min-width: 0;
  padding: 8px 2px; cursor: pointer; font-size: 0.88rem; font-weight: 500; color: var(--text-primary); border-radius: 10px;
}
.cf__toggle:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.cf__chev { flex: none; transform: rotate(-90deg); transition: transform 0.15s ease; color: var(--text-secondary); }
.cf__more.open .cf__chev { transform: none; }
.cf__toggle-label { flex: none; }
.cf__sum { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cf__extra { display: flex; flex-direction: column; gap: 14px; padding-top: 8px; }
.cf__chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip { border: 1px solid var(--border-strong); background: var(--surface); border-radius: 999px; padding: 6px 12px; font-size: 0.84rem; cursor: pointer; }
.chip:hover { background: var(--surface-2); }
.chip.on { background: var(--ink); color: var(--brand); border-color: var(--ink); }
.cf__custom { display: flex; align-items: center; gap: 8px; font-size: 0.9rem; }
.cf__num { width: 80px; }
.cf__days { display: flex; gap: 6px; flex-wrap: wrap; }
.day { width: 46px; height: 36px; border-radius: 12px; border: 1px solid var(--border-strong); background: var(--surface); cursor: pointer; font-size: 0.82rem; }
.day.on { background: var(--brand); border-color: var(--ink); color: var(--on-brand); font-weight: 600; }
.cf__modes { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.mode { display: flex; flex-direction: column; gap: 2px; padding: 10px 12px; border-radius: 16px; border: 1px solid var(--border-strong); cursor: pointer; font-size: 0.9rem; }
.mode span { font-size: 0.76rem; color: var(--text-muted); }
.mode.on { border-color: var(--ink); background: var(--brand-soft); box-shadow: inset 0 0 0 1px var(--ink); }
.mode:focus-within { outline: 2px solid var(--accent); outline-offset: 2px; }
.cf__preview { padding: 10px 12px; border-radius: 14px; background: var(--surface-2); display: flex; flex-direction: column; gap: 6px; }
.cf__preview ul { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
.cf__preview li { padding: 4px 10px; border-radius: 10px; background: var(--surface); font-size: 0.82rem; }
.cf__del { margin-right: auto; color: var(--negative); }
@media (max-width: 520px) {
  .cf__grid, .cf__modes { grid-template-columns: 1fr; }
  .cf__half { max-width: none; }
}
</style>
