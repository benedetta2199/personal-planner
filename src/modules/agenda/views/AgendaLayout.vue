<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import UiPageHeader from '@/core/ui/UiPageHeader.vue'
import UiTabNav from '@/core/ui/UiTabNav.vue'
import UiAlert from '@/core/ui/UiAlert.vue'
import UiSkeleton from '@/core/ui/UiSkeleton.vue'
import { awaitingFirstLoad } from '@/core/db/tableSync'
import { fmtLongDay } from '@/core/utils/dates'
import { usePrimaryAction } from '@/core/ui/primaryAction'
import CommitmentDialog from '../components/CommitmentDialog.vue'
import AgendaAddMenu from '../components/AgendaAddMenu.vue'
import GameCelebration from '../components/game/GameCelebration.vue'
import { useAgendaStore } from '../store/agendaStore'
import { useAgendaAdd } from '../composables/useAgendaAdd'
import { useGoogleStore } from '../store/googleStore'
import { agendaTabs, tabOfPage } from '../sections'

const store = useAgendaStore()
const route = useRoute()
const { items } = useAgendaAdd()
/** Avvia il collegamento con Google Calendar: da qui in poi gli impegni modificati partono da soli. */
useGoogleStore()

/** Quattro schede; ognuna è attiva su tutte le sue pagine. «Oggi» mostra quanti impegni sono in ritardo. */
const tabs = computed(() =>
  agendaTabs.map((t) => ({ name: t.name, label: t.label, icon: t.icon, match: t.pages.map((p) => p.name), badge: t.name === 'agenda-today' ? store.overdue.length : undefined })),
)
const current = computed(() => tabOfPage(String(route.name ?? '')))
const subPages = computed(() => (current.value && current.value.pages.length > 1 ? current.value.pages : []))

/** Primo accesso da questo dispositivo: la forma della pagina finché i suoi dati non arrivano dal database. */
const firstLoad = computed(() => {
  const name = route.name
  return awaitingFirstLoad(...(name === 'goals' ? ['goals'] : name === 'habits' ? ['habits'] : ['agenda', 'journal']))
})

/**
 * «+» su mobile e tasto N: tutte le scelte, nel giorno su cui è concentrata la vista (Oggi, Calendario).
 * Obiettivi e Abitudini lo sostituiscono con il loro «nuovo».
 */
usePrimaryAction(() => ({
  label: store.focusDay && store.focusDay !== store.today ? `Aggiungi · ${fmtLongDay(store.focusDay)}` : 'Aggiungi',
  menu: items.value,
}))
</script>

<template>
  <div class="ag">
    <UiPageHeader title="Agenda" :subtitle="fmtLongDay(store.today)">
      <AgendaAddMenu class="ag__add" />
    </UiPageHeader>
    <div class="ag__nav">
      <UiTabNav :tabs="tabs" label="Sezioni dell'agenda" />
      <UiTabNav v-if="subPages.length" variant="secondary" :tabs="subPages" :label="`Pagine di ${current?.label}`" />
    </div>
    <UiAlert v-if="store.saveFailed" tone="critical" title="Salvataggio non riuscito">
      Il browser non permette di salvare i dati (spazio pieno o modalità privata): le ultime modifiche andranno perse alla chiusura.
    </UiAlert>
    <UiSkeleton v-if="firstLoad" variant="page" label="Caricamento dell'agenda dal database…" />
    <RouterView v-else />
    <CommitmentDialog />
    <GameCelebration />
  </div>
</template>

<style scoped>
.ag { display: flex; flex-direction: column; gap: 20px; }
/* Primo livello (sezioni) e, sotto, il secondo (pagine della sezione). */
.ag__nav { display: flex; flex-direction: column; align-items: stretch; gap: 12px; }
/* Mobile: si aggiunge con il «+» al centro della barra in basso, che apre le stesse scelte. */
@media (max-width: 640px) { .ag .ag__add { display: none; } }
</style>
