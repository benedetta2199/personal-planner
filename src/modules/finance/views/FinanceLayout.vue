<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import UiButton from '@/core/ui/UiButton.vue'
import UiAlert from '@/core/ui/UiAlert.vue'
import UiIcon from '@/core/ui/UiIcon.vue'
import UiTabNav from '@/core/ui/UiTabNav.vue'
import UiSkeleton from '@/core/ui/UiSkeleton.vue'
import { awaitingFirstLoad } from '@/core/db/tableSync'
import { usePrimaryAction } from '@/core/ui/primaryAction'
import { useSyncStatus } from '@/app/shell/useSyncStatus'
import { useFinanceStore } from '../store/financeStore'
import { useLedgerStore } from '../store/ledgerStore'
import { financeTabs } from '../routes'

const store = useFinanceStore()
const ledger = useLedgerStore()
const router = useRouter()
const route = useRoute()
onMounted(() => store.init())

/** Stato del salvataggio nel database (lo stesso della barra laterale), lungo e breve. */
const sync = useSyncStatus()
const syncLabel = computed(() => (store.source === 'demo' ? 'Dati dimostrativi: i tuoi dati non sono toccati' : store.loading ? 'Caricamento dal database…' : sync.line.value))
const syncShort = computed(() => (store.source === 'demo' ? 'Demo' : store.loading ? 'Caricamento…' : (sync.chip.value?.text ?? 'Salvato')))
const tone = computed(() => (store.source === 'demo' ? null : store.loading ? 'busy' : (sync.chip.value?.tone ?? null)))
const manageOn = computed(() => route.matched.some((r) => r.name === 'finance-manage'))
/** Primo accesso da questo dispositivo: finché il database non risponde si mostra la forma della pagina. */
const firstLoad = computed(() => store.source !== 'demo' && awaitingFirstLoad('finance', ...(route.name === 'finance-payroll' ? ['payslips'] : [])))
/** Registro letto ma senza movimenti: si propone di iniziare (o di provare la demo). */
const empty = computed(() => store.source === 'db' && !store.loading && !store.operations.length)

/** «+» su mobile nelle sezioni senza un'azione propria: nuova voce nella pagina del mese. */
usePrimaryAction({ label: 'Aggiungi voce', run: () => void router.push({ name: 'finance-month', query: { nuovo: '1' } }) })
</script>

<template>
  <div class="fin">
    <header class="fin__head">
      <div class="fin__title">
        <h1>Finanze personali</h1>
        <p class="fin__meta muted small" role="status">
          <span v-if="tone" class="fin__dot" :class="`fin__dot--${tone}`" aria-hidden="true" />
          <span class="fin__long">{{ syncLabel }}</span>
          <span class="fin__short" :title="syncLabel">{{ syncShort }}</span>
        </p>
      </div>
      <div class="fin__actions">
        <UiButton variant="primary" icon="refresh" :loading="store.syncing" title="Rileggi i dati dal database e salva le modifiche in attesa" @click="store.sync()"><span class="fin__long">Aggiorna</span><span class="sr-only fin__sr">Aggiorna</span></UiButton>
      </div>
    </header>

    <div class="fin__navrow">
      <UiTabNav :tabs="financeTabs" label="Sezioni finanze" />
      <RouterLink
        :to="{ name: 'finance-manage' }"
        class="fin__gear"
        :class="{ 'fin__gear--on': manageOn }"
        :aria-current="manageOn ? 'page' : undefined"
        title="Gestione: conti, categorie, buste paga e backup"
        aria-label="Gestione"
        active-class=""
        exact-active-class=""
      >
        <UiIcon name="gear" :size="20" />
      </RouterLink>
    </div>

    <UiAlert v-if="store.source === 'demo'" tone="info" title="Stai vedendo dati dimostrativi">
      Servono solo a provare le pagine: i tuoi dati non vengono modificati.
      <template #actions>
        <UiButton size="sm" @click="store.clearDemo()">Torna ai tuoi dati</UiButton>
      </template>
    </UiAlert>
    <UiAlert v-else-if="store.showArchived" tone="info" title="Stai vedendo anche gli anni chiusi">
      I movimenti archiviati sono inclusi nei grafici e nei totali, in sola lettura.
      <template #actions>
        <UiButton size="sm" @click="store.setShowArchived(false)">Nascondi gli anni chiusi</UiButton>
      </template>
    </UiAlert>
    <UiAlert v-else-if="empty" tone="info" title="Nessun movimento">
      Aggiungi la prima spesa o entrata con «Aggiungi voce», oppure carica i dati dimostrativi per provare le pagine.
      <template #actions>
        <UiButton size="sm" variant="primary" icon="plus" @click="router.push({ name: 'finance-month', query: { nuovo: '1' } })">Aggiungi voce</UiButton>
        <UiButton size="sm" variant="ghost" @click="store.loadDemo()">Carica demo</UiButton>
      </template>
    </UiAlert>
    <UiAlert v-if="ledger.saveFailed" tone="critical" title="Copia locale non salvata">
      Il browser non permette di salvare la copia locale (spazio pieno o modalità privata): le modifiche vanno comunque nel database finché c'è connessione.
    </UiAlert>

    <UiSkeleton v-if="firstLoad" variant="page" label="Caricamento delle finanze dal database…" />
    <RouterView v-else />
  </div>
</template>

<style scoped>
.fin__dot { width: 7px; height: 7px; border-radius: 50%; flex: none; background: currentColor; }
.fin__dot--ok { color: var(--positive); }
.fin__dot--busy { color: var(--accent); }
.fin__dot--error { color: var(--status-warning); }
.fin { display: flex; flex-direction: column; gap: 20px; }
.fin__head { display: flex; justify-content: space-between; align-items: center; gap: var(--space-3); flex-wrap: wrap; }
.fin__title { display: flex; flex-direction: column; gap: 5px; }
.fin__meta { display: flex; align-items: center; gap: 5px; }
.fin__actions { display: flex; align-items: center; gap: 8px; flex: none; }
.fin__short { display: none; }
.fin__sr { display: none; }

/* Schede di sezione + ingranaggio della gestione */
.fin__navrow { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; }
.fin__gear:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.fin__gear {
  display: grid; place-items: center; flex: none; width: 46px; height: 46px; border-radius: 50%;
  background: var(--surface); color: var(--text-secondary);
  transition: background 0.15s ease, color 0.15s ease;
}
.fin__gear :deep(svg) { transition: transform 0.25s ease; }
.fin__gear:hover { background: var(--brand-soft); color: var(--on-brand); text-decoration: none; }
.fin__gear:hover :deep(svg) { transform: rotate(45deg); }
.fin__gear--on, .fin__gear--on:hover { background: var(--ink); color: var(--brand); }

/* Mobile: intestazione compatta su una riga */
@media (max-width: 600px) {
  .fin { gap: 14px; }
  .fin__head { flex-wrap: nowrap; align-items: center; gap: 10px; }
  .fin__title { gap: 2px; min-width: 0; }
  .fin__title h1 { font-size: 1.35rem; }
  .fin__meta { font-size: 0.76rem; white-space: nowrap; min-width: 0; }
  .fin__long { display: none; }
  .fin__short { display: inline; }
  .fin__sr { display: block; }
  .fin__actions :deep(.btn--primary) { width: 40px; padding: 0; gap: 0; }
  .fin__navrow > .tn { flex: 1 1 auto; }
  .fin__gear { width: 42px; height: 42px; }
}
@media (prefers-reduced-motion: reduce) { .fin__gear :deep(svg) { transition: none; } }
</style>
