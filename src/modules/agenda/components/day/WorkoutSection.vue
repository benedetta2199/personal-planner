<script setup lang="ts">
import { computed, nextTick } from 'vue'
import { uid } from '@/core/utils/persisted'
import UiIcon from '@/core/ui/UiIcon.vue'
import DaySection from './DaySection.vue'
import CategoryChips from './CategoryChips.vue'
import { INTENSITIES, type Workout } from '../../domain/daylog'
import { useDayStore } from '../../store/dayStore'

const workouts = defineModel<Workout[]>({ required: true })
const store = useDayStore()

const total = computed(() => workouts.value.reduce((a, w) => a + (w.minutes ?? 0), 0))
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
  <DaySection section="workouts" emoji="🏋️" title="Allenamento" :filled="filled" :summary="total ? `${total} min` : ''">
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
  </DaySection>
</template>
