<script setup lang="ts">
/** Mini-barre giornaliere (una per giorno) sotto un numero: mostrano l'andamento senza assi. */
import { computed } from 'vue'

/** `min`: base della scala (per valori che non partono da zero, come il peso); di solito 0. */
const props = defineProps<{ values: (number | null)[]; titles: string[]; color: string; max?: number; min?: number }>()
const nums = computed(() => props.values.filter((v): v is number => v !== null))
const low = computed(() => props.min ?? 0)
const top = computed(() => props.max ?? Math.max(low.value + 1, ...nums.value))
const height = (v: number) => `${Math.max(12, ((v - low.value) / (top.value - low.value || 1)) * 100)}%`
</script>

<template>
  <span class="spark" aria-hidden="true">
    <span v-for="(v, i) in values" :key="i" class="spark__col" :title="titles[i]">
      <span class="spark__bar" :class="{ none: !v }" :style="{ height: v ? height(v) : '3px', background: v ? color : undefined }" />
    </span>
  </span>
</template>

<style scoped>
.spark { display: grid; grid-template-columns: repeat(v-bind('values.length'), minmax(0, 1fr)); gap: 2px; height: 26px; margin-top: 6px; }
.spark__col { display: flex; align-items: flex-end; height: 100%; }
.spark__bar { width: 100%; border-radius: 3px 3px 1px 1px; transform-origin: bottom; animation: spark-rise 0.7s var(--ease-out) 0.2s backwards; }
.spark__bar.none { background: var(--border-strong); opacity: 0.6; }
@keyframes spark-rise { from { transform: scaleY(0); } }
@media (prefers-reduced-motion: reduce) { .spark__bar { animation: none; } }
</style>
