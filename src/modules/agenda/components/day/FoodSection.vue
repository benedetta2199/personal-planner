<script setup lang="ts">
import { computed } from 'vue'
import UiIcon from '@/core/ui/UiIcon.vue'
import DaySection from './DaySection.vue'
import { FOOD_FLAGS, type FoodLog } from '../../domain/daylog'

const food = defineModel<FoodLog>({ required: true })
const filled = computed(() => !!(food.value.water || food.value.flags.length || food.value.notes.trim()))
const summary = computed(() => (food.value.water ? `💧 ${food.value.water}` : ''))

function toggleFlag(id: string) {
  const i = food.value.flags.indexOf(id)
  if (i >= 0) food.value.flags.splice(i, 1)
  else food.value.flags.push(id)
}
function water(delta: number) {
  const n = Math.max(0, (food.value.water ?? 0) + delta)
  food.value.water = n || null
}
</script>

<template>
  <DaySection section="food" emoji="🥗" title="Alimentazione" :filled="filled" :summary="summary">
    <div class="dy-field">
      <span class="dy-label">Segnali della giornata</span>
      <div class="dy-chips">
        <button v-for="f in FOOD_FLAGS" :key="f.id" type="button" class="dy-chip" :class="{ on: food.flags.includes(f.id) }" :aria-pressed="food.flags.includes(f.id)" @click="toggleFlag(f.id)">
          <span aria-hidden="true">{{ f.emoji }}</span>{{ f.label }}
        </button>
      </div>
    </div>

    <div class="dy-field">
      <span class="dy-label">Acqua (bicchieri da 250 ml)</span>
      <div class="fd__water">
        <button type="button" class="fd__step" aria-label="Un bicchiere in meno" :disabled="!food.water" @click="water(-1)"><UiIcon name="minus" :size="16" /></button>
        <span class="num fd__glasses" aria-live="polite">{{ food.water ?? 0 }}</span>
        <button type="button" class="fd__step" aria-label="Un bicchiere in più" @click="water(1)"><UiIcon name="plus" :size="16" /></button>
        <span class="dy-hint">≈ {{ (((food.water ?? 0) * 250) / 1000).toFixed(2).replace('.', ',') }} l</span>
      </div>
    </div>

    <label class="dy-field">
      <span class="dy-label">Descrizione</span>
      <textarea v-model="food.notes" class="input fd__notes" rows="3" placeholder="Cosa hai mangiato, come ti sei sentito/a…" maxlength="1500" />
    </label>
  </DaySection>
</template>

<style scoped>
.fd__water { display: flex; align-items: center; gap: 10px; }
.fd__step { width: 36px; height: 36px; border-radius: 50%; border: 1px solid var(--border-strong); background: var(--surface); display: grid; place-items: center; cursor: pointer; color: var(--text-primary); }
.fd__step:hover:not(:disabled) { background: var(--brand-soft); }
.fd__step:disabled { opacity: 0.4; cursor: default; }
.fd__glasses { font-size: 1.4rem; min-width: 2ch; text-align: center; font-weight: 500; }
.fd__notes { height: auto; padding: 10px 12px; line-height: 1.5; resize: vertical; }
</style>
