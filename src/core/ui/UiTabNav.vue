<script setup lang="ts">
/** Schede principali di un modulo (pillole con icona) collegate al router. */
import { ref } from 'vue'
import { useRoute } from 'vue-router'
import UiIcon from './UiIcon.vue'
import type { IconName } from './icons'
import { useSlidingIndicator } from './slidingIndicator'

/** `match`: altre route per cui la scheda risulta attiva (schede che raccolgono più pagine). */
defineProps<{ tabs: { name: string; label: string; icon: IconName; badge?: number; match?: string[] }[]; label: string }>()
const route = useRoute()
const isOn = (t: { name: string; match?: string[] }) => route.matched.some((r) => r.name === t.name || (t.match ?? []).includes(String(r.name)))

const nav = ref<HTMLElement | null>(null)
const ind = useSlidingIndicator(nav, '.tn__tab--on', () => route.fullPath)
</script>

<template>
  <nav ref="nav" class="tn" :class="{ 'tn--ready': ind.style.value }" :aria-label="label">
    <span v-if="ind.style.value" class="tn__ind" :class="{ 'tn__ind--anim': ind.animate.value }" :style="ind.style.value" aria-hidden="true" />
    <RouterLink
      v-for="t in tabs"
      :key="t.name"
      :to="{ name: t.name }"
      class="tn__tab"
      :class="{ 'tn__tab--on': isOn(t) }"
      :aria-current="isOn(t) ? 'page' : undefined"
      active-class=""
      exact-active-class=""
    >
      <UiIcon :name="t.icon" :size="16" />
      {{ t.label }}
      <span v-if="t.badge" class="tn__badge num">{{ t.badge }}</span>
    </RouterLink>
  </nav>
</template>

<style scoped>
.tn { position: relative; display: flex; gap: 4px; padding: 5px; border-radius: 999px; background: var(--surface); align-self: flex-start; overflow-x: auto; scrollbar-width: none; max-width: 100%; }
.tn__ind { position: absolute; top: 0; left: 0; border-radius: 999px; background: var(--ink); pointer-events: none; }
.tn__ind--anim { transition: transform 0.42s var(--ease-spring), width 0.42s var(--ease-spring), height 0.42s var(--ease-spring); }
.tn__tab {
  position: relative; z-index: 1;
  display: inline-flex; align-items: center; gap: 6px; padding: 8px 16px; border-radius: 999px;
  color: var(--text-secondary); white-space: nowrap; font-weight: 500; font-size: 0.88rem;
  transition: background var(--dur-fast) ease, color 0.25s ease, transform 0.2s var(--ease-spring);
}
.tn__tab:active { transform: scale(0.96); }
.tn__tab :deep(svg) { transition: transform 0.3s var(--ease-spring); }
.tn__tab:hover :deep(svg) { transform: rotate(-8deg) scale(1.08); }
.tn__tab:hover { background: var(--brand-soft); color: var(--on-brand); text-decoration: none; }
.tn__tab--on, .tn__tab--on:hover { color: var(--brand); background: var(--ink); font-weight: 600; }
.tn--ready .tn__tab--on { background: transparent; }
.tn__tab:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.tn__badge { animation: badge-pop 0.4s var(--ease-spring); min-width: 18px; height: 18px; padding: 0 5px; border-radius: 999px; background: var(--status-critical); color: #fff; font-size: 0.7rem; font-weight: 600; display: inline-grid; place-items: center; }
@keyframes badge-pop { from { transform: scale(0); } }
@media (max-width: 600px) { .tn__tab { padding: 8px 10px; } }
</style>
