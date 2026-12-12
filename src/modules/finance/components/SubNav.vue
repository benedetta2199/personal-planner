<script setup lang="ts">
/** Barra di sotto-sezioni (pillole) collegata al router. */
import { ref } from 'vue'
import { useRoute } from 'vue-router'
import { useSlidingIndicator } from '@/core/ui/slidingIndicator'

defineProps<{ tabs: { name: string; label: string }[]; label: string }>()
const route = useRoute()
const nav = ref<HTMLElement | null>(null)
const ind = useSlidingIndicator(nav, '.sn__tab--on', () => route.fullPath)
</script>

<template>
  <nav ref="nav" class="sn" :class="{ 'sn--ready': ind.style.value }" :aria-label="label">
    <span v-if="ind.style.value" class="sn__ind" :class="{ 'sn__ind--anim': ind.animate.value }" :style="ind.style.value" aria-hidden="true" />
    <RouterLink v-for="t in tabs" :key="t.name" :to="{ name: t.name }" class="sn__tab" active-class="sn__tab--on">{{ t.label }}</RouterLink>
  </nav>
</template>

<style scoped>
.sn {
  position: relative;
  display: inline-flex; gap: 4px; padding: 5px; background: var(--surface); border-radius: 999px; align-self: flex-start;
  max-width: 100%; overflow-x: auto; scrollbar-width: none;
}
.sn__tab {
  position: relative; z-index: 1; padding: 8px 18px; border-radius: 999px; color: var(--text-secondary); font-weight: 500; white-space: nowrap;
  transition: background 0.15s ease, color 0.25s ease, transform 0.2s var(--ease-spring);
}
.sn__tab:active { transform: scale(0.96); }
.sn__ind { position: absolute; top: 0; left: 0; border-radius: 999px; background: var(--brand); pointer-events: none; }
.sn__ind--anim { transition: transform 0.42s var(--ease-spring), width 0.42s var(--ease-spring); }
.sn__tab:hover { text-decoration: none; background: var(--brand-soft); color: var(--on-brand); }
.sn__tab--on, .sn__tab--on:hover { background: var(--brand); color: var(--on-brand); font-weight: 600; }
.sn--ready .sn__tab--on { background: transparent; }
.sn__tab:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
@media (max-width: 600px) { .sn__tab { padding: 8px 13px; } }
</style>
