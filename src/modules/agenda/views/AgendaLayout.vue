<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import UiPageHeader from '@/core/ui/UiPageHeader.vue'
import UiTabNav from '@/core/ui/UiTabNav.vue'
import UiIcon from '@/core/ui/UiIcon.vue'
import UiAlert from '@/core/ui/UiAlert.vue'
import UiSkeleton from '@/core/ui/UiSkeleton.vue'
import { awaitingFirstLoad } from '@/core/db/tableSync'
import { fmtLongDay } from '@/core/utils/dates'
import { usePrimaryAction } from '@/core/ui/primaryAction'
import CommitmentDialog from '../components/CommitmentDialog.vue'
import AgendaAddMenu from '../components/AgendaAddMenu.vue'
import GameBar from '../components/game/GameBar.vue'
import GameCelebration from '../components/game/GameCelebration.vue'
import { useAgendaStore } from '../store/agendaStore'
import { useAgendaAdd } from '../composables/useAgendaAdd'
import { agendaTabs, tabOfPage } from '../sections'

const store = useAgendaStore()
const route = useRoute()
const { items } = useAgendaAdd()

/** Quattro schede; ognuna è attiva su tutte le sue pagine. «Oggi» mostra quanti impegni sono in ritardo. */
const tabs = computed(() =>
  agendaTabs.map((t) => ({ name: t.name, label: t.label, icon: t.icon, match: t.pages.map((p) => p.name), badge: t.name === 'agenda-today' ? store.overdue.length : undefined })),
)
const current = computed(() => tabOfPage(String(route.name ?? '')))
const subPages = computed(() => (current.value && current.value.pages.length > 1 ? current.value.pages : []))
const onCalendar = computed(() => route.name === 'agenda-calendar')
/** La barra del gioco solo in «Oggi», dove si guadagna la maggior parte dei punti: altrove spingeva in basso il contenuto. */
const onToday = computed(() => route.name === 'agenda-today')

/** Primo accesso da questo dispositivo: la forma della pagina finché i suoi dati non arrivano dal database. */
const firstLoad = computed(() => {
  const name = route.name
  return awaitingFirstLoad(...(name === 'goals' ? ['goals'] : name === 'habits' ? ['habits'] : ['agenda', 'journal']))
})

/** «+» su mobile: in Eventi crea subito un evento, altrove apre tutte le scelte. Le viste con un'azione propria la sostituiscono. */
usePrimaryAction(() => (route.name === 'agenda-events' ? { label: 'Nuovo evento', run: () => store.openEditor({ kind: 'event' }) } : { label: 'Aggiungi', menu: items.value }))
</script>

<template>
  <div class="ag">
    <UiPageHeader title="Agenda" :subtitle="fmtLongDay(store.today)">
      <RouterLink :to="{ name: 'agenda-calendar' }" class="ag__icon" :class="{ 'ag__icon--on': onCalendar }" title="Calendario" aria-label="Apri il calendario">
        <UiIcon name="calendar" :size="19" />
      </RouterLink>
      <AgendaAddMenu class="ag__add" />
    </UiPageHeader>
    <GameBar v-if="onToday" />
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
.ag__icon {
  width: 42px; height: 42px; border-radius: 50%; display: grid; place-items: center; background: var(--surface); color: var(--text-secondary);
  transition: background 0.15s ease, color 0.15s ease;
}
.ag__icon:hover { background: var(--brand-soft); color: var(--on-brand); text-decoration: none; }
.ag__icon--on { background: var(--brand); color: var(--on-brand); }
.ag__icon:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
/* Mobile: si aggiunge con il «+» al centro della barra in basso, che apre le stesse scelte. */
@media (max-width: 640px) { .ag .ag__add { display: none; } }
</style>
