<script setup lang="ts">
/**
 * Struttura dell'app: barra laterale (desktop e tablet) o barra in basso (mobile), avvisi globali
 * e pagina corrente. La navigazione vive in `shell/`; qui restano solo le parti che riguardano tutto.
 */
import { computed, defineAsyncComponent, onErrorCaptured, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import UiAlert from '@/core/ui/UiAlert.vue'
import UiButton from '@/core/ui/UiButton.vue'
import UiConfirmHost from '@/core/ui/UiConfirmHost.vue'
import UiToastHost from '@/core/ui/UiToastHost.vue'
import UiContextMenuHost from '@/core/ui/UiContextMenuHost.vue'
import { closeContextMenu } from '@/core/ui/contextMenu'
import { readJson, writeJson } from '@/core/utils/storage'
import AppSidebar from './shell/AppSidebar.vue'
import AppTabBar from './shell/AppTabBar.vue'
import AppUpdate from './shell/AppUpdate.vue'
import AppSwipeHint from './shell/AppSwipeHint.vue'
import AppThemeDialog from './shell/AppThemeDialog.vue'
import AppRouteProgress from './shell/AppRouteProgress.vue'
import AppShortcutsDialog from './shell/AppShortcutsDialog.vue'
import { useGlobalShortcuts } from './shell/globalShortcuts'
import { notifyDialogOpen } from '@/modules/notifications/dialog'
import { listenToServiceWorker } from '@/modules/notifications/swMessages'
import { useSyncStatus } from './shell/useSyncStatus'
import { usePageSwipe } from './shell/usePageSwipe'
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
    if (on) {
      startDbSync()
      refreshPush()
    }
  },
  { immediate: true },
)

/** Notifiche toccate (pagina da aprire) e pulsanti delle notifiche (dati cambiati sul server). */
listenToServiceWorker(useRouter(), () => auth.isAuthenticated && void refresh())

/** Finestra «Notifiche»: il suo codice si scarica solo la prima volta che si apre. */
const NotifyDialog = defineAsyncComponent(() => import('@/modules/notifications/NotifyDialog.vue'))
const notifyLoaded = ref(false)
watch(notifyDialogOpen, (open) => open && (notifyLoaded.value = true))
/**
 * Se questo dispositivo ha già il permesso, ne risalva l'iscrizione push (il browser a volte la rinnova).
 * Qualche secondo dopo l'avvio, per non rallentarlo e dare tempo alla sessione del database.
 */
function refreshPush() {
  if (!('Notification' in window) || Notification.permission !== 'granted') return
  setTimeout(() => {
    import('@/modules/notifications/push')
      .then((m) => m.refreshSubscription())
      .catch((e: unknown) => console.warn('[notifiche]', e))
  }, 5000)
}
async function retryDb() {
  if (await auth.ensureDbSession()) await refresh()
}

/** Barra laterale ridotta alle sole icone (scelta ricordata su questo dispositivo). */
const SIDE_KEY = 'gp.sidebar.collapsed'
const collapsed = ref(readJson<boolean>(SIDE_KEY) === true)
watch(collapsed, (v) => writeJson(SIDE_KEY, v))

/** Swipe sul contenuto: pagina accanto (vedi shell/usePageSwipe.ts). */
const mainEl = ref<HTMLElement | null>(null)
const pageEl = ref<HTMLElement | null>(null)
const swipeHint = usePageSwipe(mainEl, pageEl)

/** Pagine pubbliche (login): senza navigazione. */
const isPublic = computed(() => !!route.meta.public)

/** Scorciatoie da tastiera di tutta l'app (elenco con «?»); cambiando pagina si chiude il menu contestuale. */
useGlobalShortcuts(() => auth.isAuthenticated && !isPublic.value)
watch(() => route.fullPath, () => closeContextMenu())
/** Modifiche rifiutate o non inviabili (senza rete basta l'indicatore). */
const showSyncAlert = computed(() => auth.isAuthenticated && !auth.dbError && status.value.state === 'error')
</script>

<template>
  <RouterView v-if="isPublic" />
  <div v-else class="shell" :class="{ 'shell--collapsed': collapsed }">
    <AppSidebar v-model:collapsed="collapsed" class="shell__side" />
    <main ref="mainEl" class="main">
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
        <div ref="pageEl" class="page"><RouterView /></div>
      </template>
    </main>
    <AppTabBar class="shell__tabbar" />
    <AppSwipeHint :hint="swipeHint" />
    <AppThemeDialog />
    <AppShortcutsDialog />
    <NotifyDialog v-if="notifyLoaded" />
  </div>
  <AppRouteProgress />
  <UiToastHost />
  <UiConfirmHost />
  <UiContextMenuHost />
  <AppUpdate />
</template>

<style scoped>
.shell {
  display: grid; grid-template-columns: var(--sidebar-w) minmax(0, 1fr); min-height: 100vh; min-height: 100dvh; transition: grid-template-columns 0.2s ease;
  /* iPhone in orizzontale: niente contenuti sotto la tacca (viewport-fit=cover in index.html). */
  padding-left: env(safe-area-inset-left); padding-right: env(safe-area-inset-right);
}
.shell--collapsed { grid-template-columns: 68px minmax(0, 1fr); }
.shell__tabbar { display: none; }
.shell__alert { margin-bottom: var(--space-5); }
.main {
  padding: 36px 40px 48px; max-width: 1520px; width: 100%; min-width: 0;
  /* Lo scorrimento verticale resta al browser; quello orizzontale è dello swipe tra pagine. */
  touch-action: pan-y;
  touch-action: pan-y pinch-zoom;
  /* Il contenuto spostato dal dito non allarga la pagina. */
  overflow-x: clip;
}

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
  .main { padding: calc(18px + env(safe-area-inset-top)) 16px calc(var(--tabbar-top) + 16px); }
}
</style>
