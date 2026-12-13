<script setup lang="ts">
import { computed, nextTick } from 'vue'
import { uid } from '@/core/utils/persisted'
import UiIcon from '@/core/ui/UiIcon.vue'
import DaySection from './DaySection.vue'
import CategoryChips from './CategoryChips.vue'
import type { SolidarityActivity } from '../../domain/daylog'
import { useDayStore } from '../../store/dayStore'

const items = defineModel<SolidarityActivity[]>({ required: true })
const store = useDayStore()

const filled = computed(() => items.value.some((x) => x.what.trim() || x.minutes))
const total = computed(() => items.value.reduce((a, x) => a + (x.minutes ?? 0), 0))

async function add(what: string) {
  const id = uid()
  items.value.push({ id, what, minutes: null, notes: '' })
  await nextTick()
  document.getElementById(`solidarity-min-${id}`)?.focus()
}
const setMinutes = (x: SolidarityActivity, v: string) => (x.minutes = v === '' ? null : Math.max(0, Math.round(Number(v))) || null)
</script>

<template>
  <DaySection section="solidarity" emoji="🤝" title="Solidarietà" :filled="filled" :summary="total ? `${total} min` : ''">
    <ul v-if="items.length" class="dy-list">
      <li v-for="(x, i) in items" :key="x.id" class="dy-item">
        <div class="dy-item__row">
          <span class="dy-cat"><span aria-hidden="true">{{ store.categoryEmoji('solidarity', x.what) }}</span><span>{{ x.what || 'Attività solidale' }}</span></span>
          <span class="dy-spacer" />
          <label class="dy-min">
            <input :id="`solidarity-min-${x.id}`" class="input num" type="number" min="0" inputmode="numeric" :value="x.minutes ?? ''" placeholder="0" :aria-label="`Minuti con ${x.what || 'attività solidale'}`" @input="setMinutes(x, ($event.target as HTMLInputElement).value)" />
            <span>min</span>
          </label>
          <button type="button" class="dy-del" :aria-label="`Elimina ${x.what || 'attività solidale'} ${i + 1}`" @click="items.splice(i, 1)"><UiIcon name="trash" :size="16" /></button>
        </div>
        <input v-model="x.notes" class="input sd__notes" placeholder="Cosa avete fatto?" :aria-label="`Note: ${x.what || 'attività solidale'}`" maxlength="300" />
      </li>
    </ul>
    <CategoryChips section="solidarity" placeholder="Es. Canile, Vicina di casa…" @pick="add" @added="add" />
  </DaySection>
</template>

<style scoped>
.sd__notes { height: 36px; width: 100%; }
</style>
