<script setup lang="ts">
/** Pulsante filtri delle transazioni: solo icona, con il numero dei filtri attivi nell'angolo. */
import UiIcon from '@/core/ui/UiIcon.vue'

defineProps<{ count: number; controls: string }>()
const open = defineModel<boolean>('open', { required: true })
</script>

<template>
  <button
    type="button"
    class="tfb"
    :class="{ on: open || count }"
    :aria-expanded="open"
    :aria-controls="controls"
    aria-label="Filtro"
    title="Filtro"
    @click="open = !open"
  >
    <UiIcon name="sliders" :size="17" />
    <span v-if="count" class="tfb__count">{{ count }}</span>
  </button>
</template>

<style scoped>
.tfb {
  position: relative; display: inline-grid; place-items: center; border: 0; cursor: pointer; flex-shrink: 0;
  width: 36px; height: 36px; border-radius: 999px;
  background: var(--surface-2); color: var(--text-secondary);
}
.tfb:hover { color: var(--text-primary); }
.tfb.on { background: var(--ink); color: var(--brand); }
.tfb__count {
  position: absolute; top: -4px; right: -4px;
  background: var(--accent); color: var(--on-accent); border-radius: 999px; font-size: 0.72rem; padding: 0 6px; line-height: 1.5;
}
</style>
