<script setup lang="ts">
/** Anello di avanzamento (0–1) con un valore al centro: per «quanto manca» a colpo d'occhio. */
import { computed } from 'vue'

const props = withDefaults(defineProps<{ value: number; color: string; size?: number; stroke?: number; label?: string }>(), { size: 64, stroke: 7, label: '' })
const r = computed(() => (props.size - props.stroke) / 2)
const c = computed(() => 2 * Math.PI * r.value)
const v = computed(() => Math.min(1, Math.max(0, Number.isFinite(props.value) ? props.value : 0)))
</script>

<template>
  <span class="ring" :style="{ width: `${size}px`, height: `${size}px` }">
    <svg :viewBox="`0 0 ${size} ${size}`" aria-hidden="true">
      <circle :cx="size / 2" :cy="size / 2" :r="r" class="ring__track" :stroke-width="stroke" />
      <circle
        :cx="size / 2"
        :cy="size / 2"
        :r="r"
        class="ring__val"
        :stroke="color"
        :stroke-width="stroke"
        :stroke-dasharray="c"
        :stroke-dashoffset="c * (1 - v)"
        :style="{ '--c': c }"
      />
    </svg>
    <span v-if="label || $slots.default" class="ring__label num"><slot>{{ label }}</slot></span>
  </span>
</template>

<style scoped>
.ring { position: relative; display: inline-grid; place-items: center; flex: none; }
.ring svg { position: absolute; inset: 0; width: 100%; height: 100%; transform: rotate(-90deg); }
.ring__track { fill: none; stroke: var(--grid); }
.ring__val { fill: none; stroke-linecap: round; transition: stroke-dashoffset 0.7s var(--ease-out); animation: ring-in 1s var(--ease-out) 0.15s backwards; }
@keyframes ring-in { from { stroke-dashoffset: var(--c); } }
.ring__label { position: relative; font-weight: 600; font-size: 0.85rem; letter-spacing: -0.02em; color: var(--text-primary); }
@media (prefers-reduced-motion: reduce) { .ring__val { animation: none; transition: none; } }
</style>
