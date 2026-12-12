<script setup lang="ts">
/**
 * Struttura dell'app: barra laterale (desktop e tablet) o barra in basso (mobile), avvisi globali
 * e pagina corrente. La navigazione vive in `shell/`; qui restano solo le parti che riguardano tutto.
 */
import { computed, onErrorCaptured, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import UiAlert from '@/core/ui/UiAlert.vue'
import UiButton from '@/core/ui/UiButton.vue'
import UiConfirmHost from '@/core/ui/UiConfirmHost.vue'
import { readJson, writeJson } from '@/core/utils/storage'
import AppSidebar from './shell/AppSidebar.vue'
import AppTabBar from './shell/AppTabBar.vue'
import AppUpdate from './shell/AppUpdate.vue'
import { useSyncStatus } from './shell/useSyncStatus'
import { startDbSync } from './sync/dbSync'
import { refresh } from '@/core/db/tableSync'
import { useAuthStore } from './auth/authStore'

/** Barriera d'errore globale: un errore in una vista non blocca l'intera app. */
const fatal = ref<string | null>(null)
onErrorCaptured((err) => {
  console.error(err)
  fatal.value = err instanceof Error ? err.message : String(err)
  return false
})
const reload = () => window.location.reload()

/** Salvataggio nel database di Agenda, Obiettivi, Abitudini e Diario. */
const { status, saveNow } = useSyncStatus()
const auth = useAuthStore()
const route = useRoute()
/**
 * La sincronizzazione parte solo dopo il login (la sessione del database arriva con il token);
 * a ogni nuovo accesso si rilegge e si invia ciò che è in coda.
 */
watch(
  () => auth.isAuthenticated,
  (on) => {
    if (on) startDbSync()
  },
  { immediate: true },
)
async function retryDb() {
  if (await auth.ensureDbSession()) await refresh()
}

/** Barra laterale ridotta alle sole icone (scelta ricordata su questo dispositivo). */
const SIDE_KEY = 'gp.sidebar.collapsed'
const collapsed = ref(readJson<boolean>(SIDE_KEY) === true)
watch(collapsed, (v) => writeJson(SIDE_KEY, v))

/** Pagine pubbliche (login): senza navigazione. */
const isPublic = computed(() => !!route.meta.public)
/** Modifiche rifiutate o non inviabili (senza rete basta l'indicatore). Il Finanze ha i suoi avvisi. */
const showSyncAlert = computed(() => auth.isAuthenticated && !auth.dbError && status.value.state === 'error' && !route.path.startsWith('/finanze'))
</script>

<template>
  <RouterView v-if="isPublic" />
  <div v-else class="shell" :class="{ 'shell--collapsed': collapsed }">
    <AppSidebar v-model:collapsed="collapsed" class="shell__side" />
    <main class="main">
      <UiAlert v-if="fatal" tone="critical" title="Si è verificato un errore imprevisto">
        {{ fatal }}
        <template #actions><UiButton size="sm" icon="refresh" @click="reload">Ricarica</UiButton></template>
      </UiAlert>
      <template v-else>
        <UiAlert v-if="auth.isAuthenticated && auth.dbError" tone="warning" title="Database non collegato" class="shell__alert">
          {{ auth.dbError }} Le modifiche restano su questo dispositivo finché il collegamento non torna.
          <template #actions><UiButton size="sm" icon="refresh" @click="retryDb">Riprova</UiButton></template>
        </UiAlert>
        <UiAlert v-if="showSyncAlert" tone="warning" title="Modifiche non salvate nel database" class="shell__alert">
          {{ status.message }} Restano su questo dispositivo e verranno inviate appena possibile.
          <template #actions><UiButton size="sm" icon="refresh" @click="saveNow()">Riprova</UiButton></template>
        </UiAlert>
        <RouterView />
      </template>
    </main>
    <AppTabBar class="shell__tabbar" />
  </div>
  <UiConfirmHost />
  <AppUpdate />
</template>

<style scoped>
.shell { display: grid; grid-template-columns: var(--sidebar-w) minmax(0, 1fr); min-height: 100vh; min-height: 100dvh; transition: grid-template-columns 0.2s ease; }
.shell--collapsed { grid-template-columns: 68px minmax(0, 1fr); }
.shell__tabbar { display: none; }
.shell__alert { margin-bottom: var(--space-5); }
.main { padding: 36px 40px 48px; max-width: 1520px; width: 100%; min-width: 0; }

/* Tablet: barra laterale a sole icone */
@media (max-width: 1024px) {
  .shell, .shell--collapsed { grid-template-columns: 68px minmax(0, 1fr); }
  .main { padding: 28px 28px 40px; }
}
/* Mobile: barra di navigazione in basso al posto di quella laterale */
@media (max-width: 640px) {
  .shell, .shell--collapsed { grid-template-columns: minmax(0, 1fr); }
  .shell__side { display: none; }
  .shell__tabbar { display: contents; }
  .main { padding: 22px 16px calc(92px + env(safe-area-inset-bottom)); }
}
</style>
