<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import UiPageHeader from '@/core/ui/UiPageHeader.vue'
import UiTabNav from '@/core/ui/UiTabNav.vue'
import UiIcon from '@/core/ui/UiIcon.vue'
import UiAlert from '@/core/ui/UiAlert.vue'
import { fmtLongDay } from '@/core/utils/dates'
import { usePrimaryAction } from '@/core/ui/primaryAction'
import SubNav from '@/modules/finance/components/SubNav.vue'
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

/** «+» su mobile: in Eventi crea subito un evento, altrove apre tutte le scelte. Le viste con un'azione propria la sostituiscono. */
usePrimaryAction(() => (route.name === 'agenda-events' ? { label: 'Nuovo evento', run: () => store.openEditor({ kind: 'event' }) } : { label: 'Aggiungi', menu: items.value }))
</script>

<template>
  <div class="ag">
    <UiPageHeader title="Agenda" :subtitle="fmtLongDay(store.today)">
      <RouterLink :to="{ name: 'agenda-calendar' }" class="ag__icon" :class="{ 'ag__icon--on': onCalendar }" title="Calendario" aria-label="Apri il calendario">
        <UiIcon name="calendar" :size="19" />
      </RouterLink>
      <AgendaAddMenu />
    </UiPageHeader>
    <GameBar />
    <div class="ag__nav">
      <UiTabNav :tabs="tabs" label="Sezioni dell'agenda" />
      <SubNav v-if="subPages.length" :tabs="subPages" :label="`Pagine di ${current?.label}`" class="ag__sub" />
    </div>
    <UiAlert v-if="store.saveFailed" tone="critical" title="Salvataggio non riuscito">
      Il browser non permette di salvare i dati (spazio pieno o modalità privata): le ultime modifiche andranno perse alla chiusura.
    </UiAlert>
    <RouterView />
    <CommitmentDialog />
    <GameCelebration />
  </div>
</template>

<style scoped>
.ag { display: flex; flex-direction: column; gap: 20px; }
.ag__nav { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; }
/* Sotto-schede più piccole e leggere delle schede principali. */
.ag__nav .ag__sub { background: transparent; padding: 0; }
.ag__sub :deep(.sn__tab) { padding: 7px 14px; font-size: 0.86rem; background: var(--surface); }
.ag__sub :deep(.sn__tab--on) { background: var(--brand); }
.ag__icon {
  width: 42px; height: 42px; border-radius: 50%; display: grid; place-items: center; background: var(--surface); color: var(--text-secondary);
  transition: background 0.15s ease, color 0.15s ease;
}
.ag__icon:hover { background: var(--brand-soft); color: var(--on-brand); text-decoration: none; }
.ag__icon--on { background: var(--brand); color: var(--on-brand); }
.ag__icon:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
@media (max-width: 640px) { .ag__nav { flex-direction: column; align-items: stretch; } .ag__sub { align-self: flex-start; } }
</style>
