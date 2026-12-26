<script setup lang="ts">
import { computed, nextTick } from 'vue'
import { uid } from '@/core/utils/persisted'
import UiIcon from '@/core/ui/UiIcon.vue'
import DaySection from './DaySection.vue'
import CategoryChips from './CategoryChips.vue'
import { INTENSITIES, fmtSteps, fmtWeight, normalizeSteps, normalizeWeight, type Workout } from '../../domain/daylog'
import { useDayStore } from '../../store/dayStore'

/** `lastWeight`: ultima pesata prima di questo giorno, per mostrare la differenza. */
const props = defineProps<{ lastWeight?: { date: string; kg: number } | null }>()
const workouts = defineModel<Workout[]>({ required: true })
/** Peso del giorno (kg), facoltativo: sta con l'attività fisica. */
const weight = defineModel<number | null>('weight', { default: null })
/** Passi del giorno, facoltativi. */
const steps = defineModel<number | null>('steps', { default: null })
const store = useDayStore()

const total = computed(() => workouts.value.reduce((a, w) => a + (w.minutes ?? 0), 0))
const summary = computed(() =>
  [total.value ? `${total.value} min` : '', steps.value !== null ? `👣 ${fmtSteps(steps.value)}` : '', weight.value !== null ? `⚖️ ${fmtWeight(weight.value)}` : ''].filter(Boolean).join(' · '),
)

function setWeight(v: string) {
  weight.value = v.trim() === '' ? null : normalizeWeight(v)
}
function setSteps(input: HTMLInputElement) {
  steps.value = input.value.trim() === '' ? null : normalizeSteps(input.value)
  // Riscrive il valore normalizzato (o lo svuota se non valido).
  input.value = steps.value === null ? '' : fmtSteps(steps.value)
}
const delta = computed(() => {
  if (weight.value === null || !props.lastWeight) return null
  const d = Math.round((weight.value - props.lastWeight.kg) * 10) / 10
  return d === 0 ? 'invariato' : `${d > 0 ? '+' : '−'}${fmtWeight(Math.abs(d))}`
})
const filled = computed(() => workouts.value.some((w) => w.type.trim() || w.minutes))

async function add(type: string) {
  const id = uid()
  workouts.value.push({ id, type, minutes: null, intensity: null, notes: '' })
  await nextTick()
  document.getElementById(`workout-min-${id}`)?.focus()
}
const setMinutes = (w: Workout, v: string) => (w.minutes = v === '' ? null : Math.max(0, Math.round(Number(v))) || null)
</script>

<template>
  <DaySection section="workouts" emoji="🏋️" title="Allenamento" :filled="filled" :summary="summary">
    <ul v-if="workouts.length" class="dy-list">
      <li v-for="(w, i) in workouts" :key="w.id" class="dy-item">
        <div class="dy-item__row">
          <span class="dy-cat"><span aria-hidden="true">{{ store.categoryEmoji('workouts', w.type) }}</span><span>{{ w.type || 'Allenamento' }}</span></span>
          <span class="dy-spacer" />
          <label class="dy-min">
            <input :id="`workout-min-${w.id}`" class="input num" type="number" min="0" inputmode="numeric" :value="w.minutes ?? ''" placeholder="0" :aria-label="`Minuti di ${w.type || 'allenamento'}`" @input="setMinutes(w, ($event.target as HTMLInputElement).value)" />
            <span>min</span>
          </label>
          <button type="button" class="dy-del" :aria-label="`Elimina ${w.type || 'allenamento'} ${i + 1}`" @click="workouts.splice(i, 1)"><UiIcon name="trash" :size="16" /></button>
        </div>
        <div class="dy-item__row">
          <div class="dy-chips" role="radiogroup" :aria-label="`Intensità di ${w.type || 'allenamento'}`">
            <button v-for="x in INTENSITIES" :key="x.value" type="button" role="radio" class="dy-chip" :class="{ on: w.intensity === x.value }" :aria-checked="w.intensity === x.value" @click="w.intensity = w.intensity === x.value ? null : x.value">{{ x.label }}</button>
          </div>
          <input v-model="w.notes" class="input" placeholder="Note (esercizi, distanza, sensazioni…)" :aria-label="`Note di ${w.type || 'allenamento'}`" maxlength="300" />
        </div>
      </li>
    </ul>
    <CategoryChips section="workouts" placeholder="Es. Tennis, Arrampicata…" @pick="add" @added="add" />

    <!-- Passi e peso, affiancati -->
    <div class="wk__extra">
      <div class="dy-field">
        <label class="dy-label" for="day-steps">👣 Passi <em class="wk__opt">(facoltativo)</em></label>
        <span class="wk__kg">
          <input id="day-steps" type="text" inputmode="numeric" class="input num" :value="steps === null ? '' : fmtSteps(steps)" placeholder="—" autocomplete="off" @change="setSteps($event.target as HTMLInputElement)" />
          <span aria-hidden="true">passi</span>
        </span>
      </div>

      <div class="dy-field">
        <label class="dy-label" for="day-weight">⚖️ Peso <em class="wk__opt">(facoltativo)</em></label>
        <span class="wk__kg">
          <input id="day-weight" type="text" inputmode="decimal" class="input num" :value="weight === null ? '' : String(weight).replace('.', ',')" placeholder="—" autocomplete="off" @change="setWeight(($event.target as HTMLInputElement).value)" />
          <span aria-hidden="true">kg</span>
        </span>
        <span v-if="delta" class="dy-hint">{{ delta }} dall'ultima pesata</span>
        <span v-else-if="lastWeight && weight === null" class="dy-hint">Ultima: {{ fmtWeight(lastWeight.kg) }}</span>
      </div>
    </div>
  </DaySection>
</template>

<style scoped>
.wk__extra { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; padding-top: 14px; border-top: 1px solid var(--border); align-items: start; }
.wk__opt { font-style: normal; color: var(--text-muted); }
.wk__kg { display: flex; align-items: center; gap: 6px; color: var(--text-secondary); min-width: 0; }
.wk__kg .input { flex: 1; min-width: 0; max-width: 120px; text-align: center; }
</style>
