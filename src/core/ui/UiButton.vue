<script setup lang="ts">
import UiIcon from './UiIcon.vue'
import type { IconName } from './icons'

withDefaults(
  defineProps<{
    variant?: 'primary' | 'secondary' | 'ghost' | 'brand'
    size?: 'sm' | 'md'
    icon?: IconName
    loading?: boolean
    disabled?: boolean
    type?: 'button' | 'submit'
  }>(),
  { variant: 'secondary', size: 'md', type: 'button' },
)
</script>

<template>
  <button :type="type" class="btn" :class="[`btn--${variant}`, `btn--${size}`]" :disabled="disabled || loading" :aria-busy="loading || undefined">
    <!-- In attesa: l'icona «aggiorna» gira; le altre (o nessuna) lasciano il posto a una rotellina. -->
    <!-- <i> e non <span>: i pulsanti a sola icona si riconoscono dall'assenza di <span> (vedi sotto). -->
    <i v-if="loading && icon !== 'refresh'" class="btn__spinner" :class="`btn__spinner--${size}`" aria-hidden="true" />
    <UiIcon v-else-if="icon" :name="icon" :size="size === 'sm' ? 15 : 17" :class="{ spin: loading && icon === 'refresh' }" />
    <span v-if="$slots.default"><slot /></span>
  </button>
</template>

<style scoped>
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border-radius: 999px;
  border: 1px solid transparent;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: background var(--dur-fast), border-color var(--dur-fast), color var(--dur-fast),
    transform 0.2s var(--ease-spring), box-shadow var(--dur) var(--ease-out);
}
.btn:active:not(:disabled) { transform: scale(0.95); transition-duration: 0.08s; }
.btn :deep(svg) { transition: transform 0.25s var(--ease-spring); }
.btn:hover:not(:disabled) :deep(svg) { transform: scale(1.1); }
.btn--md { height: 40px; padding: 0 18px; }
.btn--sm { height: 32px; padding: 0 12px; font-size: 0.85rem; }
.btn--sm:not(:has(span)), .btn--md:not(:has(span)) { padding: 0; aspect-ratio: 1; }
.btn--primary { background: var(--ink); color: var(--brand); }
.btn--primary:hover:not(:disabled) { background: var(--ink-hover); box-shadow: 0 6px 16px color-mix(in srgb, var(--ink) 28%, transparent); }
.btn--brand { background: var(--brand); color: var(--on-brand); font-weight: 600; }
.btn--brand:hover:not(:disabled) { background: var(--brand-strong); box-shadow: 0 6px 16px color-mix(in srgb, var(--accent) 22%, transparent); }
.btn--secondary { background: var(--surface); border-color: var(--border-strong); }
.btn--secondary:hover:not(:disabled) { background: var(--surface-2); }
.btn--ghost { background: transparent; color: var(--text-secondary); }
.btn--ghost:hover:not(:disabled) { background: var(--surface-2); color: var(--text-primary); }
.btn:disabled { opacity: 0.55; cursor: not-allowed; }
.spin { animation: spin 0.9s linear infinite; }
.btn__spinner { width: 15px; height: 15px; flex: none; border-radius: 50%; border: 2px solid currentColor; border-right-color: transparent; animation: spin 0.7s linear infinite; }
.btn__spinner--sm { width: 13px; height: 13px; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spin, .btn__spinner { animation: none; } .btn__spinner { border-right-color: currentColor; opacity: 0.5; } }
</style>
