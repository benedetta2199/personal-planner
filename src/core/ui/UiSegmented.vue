<script setup lang="ts" generic="T extends string">
import { ref } from 'vue'
import { useSlidingIndicator } from './slidingIndicator'

const props = defineProps<{ options: { value: T; label: string }[]; label: string }>()
const model = defineModel<T>({ required: true })

const root = ref<HTMLElement | null>(null)
const ind = useSlidingIndicator(root, '.seg__opt--on', () => [model.value, props.options.length])
</script>

<template>
  <div ref="root" class="seg" :class="{ 'seg--ready': ind.style.value }" role="radiogroup" :aria-label="label">
    <span v-if="ind.style.value" class="seg__ind" :class="{ 'seg__ind--anim': ind.animate.value }" :style="ind.style.value" aria-hidden="true" />
    <button
      v-for="o in options"
      :key="o.value"
      type="button"
      role="radio"
      :aria-checked="model === o.value"
      class="seg__opt"
      :class="{ 'seg__opt--on': model === o.value }"
      @click="model = o.value"
    >
      {{ o.label }}
    </button>
  </div>
</template>

<style scoped>
.seg {
  position: relative;
  display: inline-flex;
  background: var(--surface-2);
  border-radius: 999px;
  padding: 3px;
  gap: 2px;
  max-width: 100%;
  overflow-x: auto;
}
.seg__opt {
  border: 0;
  background: transparent;
  padding: 6px 14px;
  border-radius: 999px;
  font-size: 0.83rem;
  color: var(--text-secondary);
  cursor: pointer;
  white-space: nowrap;
  position: relative;
  z-index: 1;
  transition: color 0.2s ease, transform 0.2s var(--ease-spring);
}
.seg__opt:hover { color: var(--text-primary); }
.seg__opt:active { transform: scale(0.95); }
.seg__opt--on { background: var(--surface); color: var(--text-primary); box-shadow: 0 1px 3px rgba(23, 34, 32, 0.08); font-weight: 500; }
.seg--ready .seg__opt--on { background: transparent; box-shadow: none; }
.seg__ind { position: absolute; top: 0; left: 0; border-radius: 999px; background: var(--surface); box-shadow: 0 1px 3px rgba(23, 34, 32, 0.1); pointer-events: none; }
.seg__ind--anim { transition: transform 0.4s var(--ease-spring), width 0.4s var(--ease-spring); }
</style>
