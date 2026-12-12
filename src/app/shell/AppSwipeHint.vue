<script setup lang="ts">
/**
 * Etichetta al bordo dello schermo durante lo swipe tra pagine: dice dove si arriva e, oltre la
 * soglia, si accende per indicare che lasciando la pagina cambia. Solo visiva (i lettori di schermo
 * usano i menu).
 */
import UiIcon from '@/core/ui/UiIcon.vue'
import type { SwipeHint } from './usePageSwipe'

defineProps<{ hint: SwipeHint }>()
</script>

<template>
  <Transition name="sh">
    <div
      v-if="hint.side"
      class="sh"
      :class="[`sh--${hint.side}`, { 'sh--armed': hint.progress >= 1 }]"
      :style="{ '--p': Math.min(hint.progress, 1) }"
      aria-hidden="true"
    >
      <UiIcon v-if="hint.side === 'left'" name="chevronLeft" :size="18" />
      <span class="sh__text">
        <small v-if="hint.caption">{{ hint.caption }}</small>
        <strong>{{ hint.label }}</strong>
      </span>
      <UiIcon v-if="hint.side === 'right'" name="chevronRight" :size="18" />
    </div>
  </Transition>
</template>

<style scoped>
.sh {
  position: fixed; top: 46%; z-index: 55;
  display: flex; align-items: center; gap: 6px; padding: 9px 14px; border-radius: 999px;
  background: color-mix(in srgb, var(--surface) 88%, transparent);
  -webkit-backdrop-filter: saturate(1.6) blur(14px); backdrop-filter: saturate(1.6) blur(14px);
  color: var(--text-primary); box-shadow: 0 10px 30px rgba(23, 34, 32, 0.16), inset 0 0 0 1px var(--border);
  pointer-events: none; white-space: nowrap; max-width: 60vw;
  opacity: calc(0.3 + var(--p) * 0.7);
  transition: background 0.18s ease, color 0.18s ease, box-shadow 0.18s ease, scale 0.28s var(--ease-spring);
}
/* Entra dal bordo man mano che il dito si avvicina alla soglia. */
.sh--right { right: 12px; padding-right: 10px; translate: calc((1 - var(--p)) * 48px) -50%; }
.sh--left { left: 12px; padding-left: 10px; translate: calc((var(--p) - 1) * 48px) -50%; }
.sh--armed { background: var(--ink); color: var(--brand); scale: 1.06; box-shadow: 0 12px 30px color-mix(in srgb, var(--ink) 35%, transparent); }
.sh__text { display: flex; flex-direction: column; min-width: 0; line-height: 1.15; }
.sh__text small { font-size: 0.66rem; font-weight: 600; letter-spacing: 0.05em; text-transform: uppercase; opacity: 0.7; overflow: hidden; text-overflow: ellipsis; }
.sh__text strong { font-size: 0.95rem; font-weight: 600; overflow: hidden; text-overflow: ellipsis; }

.sh-leave-active { transition: opacity 0.16s ease; }
.sh-leave-to { opacity: 0; }
@media (prefers-reduced-motion: reduce) {
  .sh { transition: none; }
}
</style>
