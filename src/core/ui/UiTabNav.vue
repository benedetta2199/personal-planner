<script setup lang="ts">
/**
 * Menu orizzontale delle pagine, collegato al router. Unico per tutta l'app, su due livelli:
 *  - `primary` (predefinito): sezioni di un modulo, pillole con icona su fondo scuro;
 *  - `secondary`: pagine di una sezione, testo con una linea che scorre sotto la scheda attiva.
 * Così la gerarchia si riconosce a colpo d'occhio e i due livelli sono uguali in ogni pagina.
 * (I controlli che cambiano la vista dentro una pagina sono un'altra cosa: UiSegmented.)
 */
import { ref } from 'vue'
import { useRoute } from 'vue-router'
import UiIcon from './UiIcon.vue'
import type { IconName } from './icons'
import { useSlidingIndicator } from './slidingIndicator'

export interface TabNavItem {
  name: string
  label: string
  /** Mostrata solo nel primo livello. */
  icon?: IconName
  badge?: number
  /** Altre route per cui la scheda risulta attiva (schede che raccolgono più pagine). */
  match?: string[]
}

const props = withDefaults(defineProps<{ tabs: TabNavItem[]; label: string; variant?: 'primary' | 'secondary' }>(), { variant: 'primary' })
const route = useRoute()
const isOn = (t: TabNavItem) => route.matched.some((r) => r.name === t.name || (t.match ?? []).includes(String(r.name)))

const nav = ref<HTMLElement | null>(null)
const ind = useSlidingIndicator(nav, '.tn__tab--on', () => route.fullPath, { underline: props.variant === 'secondary' })
</script>

<template>
  <nav ref="nav" class="tn" :class="[`tn--${variant}`, { 'tn--ready': ind.style.value }]" :aria-label="label">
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
      <UiIcon v-if="variant === 'primary' && t.icon" :name="t.icon" :size="16" />
      {{ t.label }}
      <span v-if="t.badge" class="tn__badge num">{{ t.badge }}</span>
    </RouterLink>
  </nav>
</template>

<style scoped>
.tn { position: relative; display: flex; overflow-x: auto; scrollbar-width: none; max-width: 100%; min-width: 0; }
.tn::-webkit-scrollbar { display: none; }
.tn__ind { position: absolute; top: 0; left: 0; pointer-events: none; }
.tn__tab {
  position: relative; z-index: 1;
  display: inline-flex; align-items: center; gap: 6px; white-space: nowrap;
  color: var(--text-secondary); font-weight: 500;
  transition: background var(--dur-fast) ease, color 0.25s ease, transform 0.2s var(--ease-spring);
}
.tn__tab:hover { text-decoration: none; }
.tn__tab:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.tn__badge {
  min-width: 18px; height: 18px; padding: 0 5px; border-radius: 999px; display: inline-grid; place-items: center;
  background: var(--status-critical); color: #fff; font-size: 0.7rem; font-weight: 600;
  animation: badge-pop 0.4s var(--ease-spring);
}
@keyframes badge-pop { from { transform: scale(0); } }

/* ---- Primo livello: pillole con icona ---- */
.tn--primary { gap: 4px; padding: 5px; border-radius: 999px; background: var(--surface); align-self: flex-start; }
.tn--primary .tn__ind { border-radius: 999px; background: var(--ink); }
.tn--primary .tn__ind--anim { transition: transform 0.42s var(--ease-spring), width 0.42s var(--ease-spring), height 0.42s var(--ease-spring); }
.tn--primary .tn__tab { padding: 8px 16px; border-radius: 999px; font-size: 0.88rem; }
.tn--primary .tn__tab:active { transform: scale(0.96); }
.tn--primary .tn__tab :deep(svg) { transition: transform 0.3s var(--ease-spring); }
.tn--primary .tn__tab:hover :deep(svg) { transform: rotate(-8deg) scale(1.08); }
.tn--primary .tn__tab:hover { background: var(--brand-soft); color: var(--on-brand); }
.tn--primary .tn__tab--on, .tn--primary .tn__tab--on:hover { color: var(--brand); background: var(--ink); font-weight: 600; }
.tn--primary.tn--ready .tn__tab--on { background: transparent; }

/* ---- Secondo livello: testo con linea sotto la scheda attiva ---- */
.tn--secondary { gap: 22px; align-self: stretch; box-shadow: inset 0 -1px 0 var(--border); }
.tn--secondary .tn__ind { top: auto; bottom: 0; height: 3px; border-radius: 3px 3px 0 0; background: var(--ink); }
.tn--secondary .tn__ind--anim { transition: transform 0.38s var(--ease-spring), width 0.38s var(--ease-spring); }
.tn--secondary .tn__tab { padding: 6px 1px 10px; font-size: 0.9rem; }
.tn--secondary .tn__tab:hover { color: var(--text-primary); }
.tn--secondary .tn__tab--on { color: var(--text-primary); font-weight: 600; box-shadow: inset 0 -3px 0 var(--ink); }
.tn--secondary.tn--ready .tn__tab--on { box-shadow: none; }

/* Mobile: il primo livello occupa tutta la riga, solo testo, come un controllo segmentato
   (le icone farebbero uscire dallo schermo le ultime schede). */
@media (max-width: 640px) {
  .tn--primary { align-self: stretch; }
  .tn--primary .tn__tab { flex: 1 0 auto; justify-content: center; padding: 9px 12px; }
  .tn--primary .tn__tab :deep(svg) { display: none; }
  /* Secondo livello centrato; i margini automatici (invece di justify-content) lasciano scorrere le schede se non ci stanno. */
  .tn--secondary { gap: 18px; }
  .tn--secondary .tn__tab:first-of-type { margin-left: auto; }
  .tn--secondary .tn__tab:last-of-type { margin-right: auto; }
}
@media (prefers-reduced-motion: reduce) {
  .tn__ind--anim, .tn__tab, .tn__tab :deep(svg) { transition: none; }
}
</style>
