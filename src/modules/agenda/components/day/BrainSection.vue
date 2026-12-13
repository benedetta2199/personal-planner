<script setup lang="ts">
import { computed, nextTick } from 'vue'
import { uid } from '@/core/utils/persisted'
import UiIcon from '@/core/ui/UiIcon.vue'
import DaySection from './DaySection.vue'
import CategoryChips from './CategoryChips.vue'
import { brainPlaceholder, type BrainActivity } from '../../domain/daylog'
import { useDayStore } from '../../store/dayStore'

const brain = defineModel<BrainActivity[]>({ required: true })
/** Titoli recenti per categoria (chiave in minuscolo): libro in lettura, corso in corso… */
const props = defineProps<{ recentTitles: Record<string, string[]> }>()
const store = useDayStore()

const total = computed(() => brain.value.reduce((a, b) => a + (b.minutes ?? 0), 0))
const filled = computed(() => brain.value.length > 0)
const titlesOf = (category: string) => props.recentTitles[category.trim().toLowerCase()] ?? []

async function add(category: string) {
  const id = uid()
  const title = titlesOf(category)[0] ?? ''
  brain.value.push({ id, category, title, minutes: null, notes: '' })
  await nextTick()
  document.getElementById(`brain-${title ? 'min' : 'title'}-${id}`)?.focus()
}
const setMinutes = (b: BrainActivity, v: string) => (b.minutes = v === '' ? null : Math.max(0, Math.round(Number(v))) || null)
</script>

<template>
  <DaySection section="brain" emoji="🧠" title="Brain" :filled="filled" :summary="total ? `${total} min` : ''">
    <ul v-if="brain.length" class="dy-list">
      <li v-for="(b, i) in brain" :key="b.id" class="dy-item">
        <div class="dy-item__row">
          <span class="dy-cat"><span aria-hidden="true">{{ store.categoryEmoji('brain', b.category) }}</span><span>{{ b.category || 'Altro' }}</span></span>
          <input :id="`brain-title-${b.id}`" v-model="b.title" class="input" :list="`brain-titles-${b.id}`" :placeholder="brainPlaceholder(b.category)" :aria-label="`${b.category}: titolo`" maxlength="120" />
          <label class="dy-min">
            <input :id="`brain-min-${b.id}`" class="input num" type="number" min="0" inputmode="numeric" :value="b.minutes ?? ''" placeholder="0" :aria-label="`${b.category}: minuti`" @input="setMinutes(b, ($event.target as HTMLInputElement).value)" />
            <span>min</span>
          </label>
          <button type="button" class="dy-del" :aria-label="`Elimina ${b.category} ${i + 1}`" @click="brain.splice(i, 1)"><UiIcon name="trash" :size="16" /></button>
          <datalist :id="`brain-titles-${b.id}`"><option v-for="t in titlesOf(b.category)" :key="t" :value="t" /></datalist>
        </div>
        <input v-model="b.notes" class="input br__notes" placeholder="Appunti, pagine lette, idee…" :aria-label="`${b.category}: appunti`" maxlength="500" />
      </li>
    </ul>
    <CategoryChips section="brain" placeholder="Es. Lingue, Documentari…" @pick="add" @added="add" />
  </DaySection>
</template>

<style scoped>
.br__notes { height: 36px; width: 100%; }
</style>
