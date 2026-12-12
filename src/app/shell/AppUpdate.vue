<script setup lang="ts">
/**
 * Avviso di nuova versione dell'app installabile (PWA). La nuova versione non si attiva da sola,
 * così un modulo a metà non si perde con un ricaricamento improvviso: si aggiorna quando si vuole.
 * Si controlla all'apertura e poi ogni ora.
 */
import { useRegisterSW } from 'virtual:pwa-register/vue'
import UiButton from '@/core/ui/UiButton.vue'

const HOUR = 60 * 60 * 1000
const { needRefresh, updateServiceWorker } = useRegisterSW({
  immediate: true,
  onRegisteredSW(_url, registration) {
    if (registration) setInterval(() => void registration.update(), HOUR)
  },
})
</script>

<template>
  <div v-if="needRefresh" class="upd" role="status">
    <span class="upd__text">È disponibile una nuova versione dell'app.</span>
    <div class="upd__actions">
      <UiButton size="sm" variant="ghost" @click="needRefresh = false">Più tardi</UiButton>
      <UiButton size="sm" variant="primary" icon="refresh" @click="updateServiceWorker(true)">Aggiorna</UiButton>
    </div>
  </div>
</template>

<style scoped>
.upd {
  position: fixed; z-index: 60; right: 24px; bottom: 24px; max-width: min(420px, calc(100vw - 32px));
  display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 12px 12px 12px 18px;
  border-radius: 18px; background: var(--surface); box-shadow: 0 12px 32px rgba(23, 34, 32, 0.18);
  animation: upd-in 0.35s var(--ease-spring);
}
.upd__text { flex: 1 1 180px; font-size: 0.9rem; }
.upd__actions { display: flex; gap: 6px; margin-left: auto; }
@keyframes upd-in { from { opacity: 0; translate: 0 16px; } }
/* Su mobile sopra la barra di navigazione */
@media (max-width: 640px) { .upd { left: 16px; right: 16px; bottom: calc(88px + env(safe-area-inset-bottom)); } }
@media (prefers-reduced-motion: reduce) { .upd { animation: none; } }
</style>
