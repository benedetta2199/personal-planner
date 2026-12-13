<script setup lang="ts">
import { computed } from 'vue'
import DaySection from './DaySection.vue'
import CategoryChips from './CategoryChips.vue'
import { careHas, type CareLog } from '../../domain/daylog'

const care = defineModel<CareLog>({ required: true })
/** Le prime due voci fatte, e quante altre. */
const summary = computed(() => (care.value.length ? care.value.slice(0, 2).join(', ') + (care.value.length > 2 ? ` +${care.value.length - 2}` : '') : ''))
/** Giorni dall'ultima volta prima del giorno mostrato (null = mai). */
defineProps<{ daysSince: (item: string) => number | null }>()

const ago = (n: number | null) => (n === null ? '' : n === 1 ? 'ieri' : `${n} gg fa`)

function toggle(item: string) {
  const i = care.value.findIndex((c) => c.toLowerCase() === item.toLowerCase())
  if (i >= 0) care.value.splice(i, 1)
  else care.value.push(item)
}
/** Una voce appena creata si considera fatta oggi. */
function added(item: string) {
  if (!careHas(care.value, item)) care.value.push(item)
}
</script>

<template>
  <DaySection section="care" emoji="🧴" title="Cura di sé" :filled="care.length > 0" :summary="summary">
    <CategoryChips
      section="care"
      toggle
      placeholder="Es. Maschera viso, Manicure…"
      :extra="care"
      :active="(n) => careHas(care, n)"
      :hint="(n) => ago(daysSince(n))"
      @pick="toggle"
      @added="added"
    />
  </DaySection>
</template>
