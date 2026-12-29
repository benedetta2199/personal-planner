<script setup lang="ts">
/**
 * Evento di un altro calendario Google, in sola lettura: ora (o «Tutto il giorno»), titolo, calendario e luogo.
 * Si modifica su Google Calendar: il titolo (o il menu contestuale) apre l'evento lì.
 */
import { computed } from 'vue'
import UiIcon from '@/core/ui/UiIcon.vue'
import { fmtShortDay, type IsoDay } from '@/core/utils/dates'
import { safeUrl } from '@/core/utils/url'
import type { GoogleEvent } from '../domain/gcal'
import { useAgendaMenus } from '../composables/useAgendaMenus'
import { vContextMenu } from '@/core/ui/contextMenu'

const props = defineProps<{ event: GoogleEvent; day: IsoDay }>()
const { googleMenu } = useAgendaMenus()
const e = computed(() => props.event)
const multiDay = computed(() => e.value.end > e.value.start)
/** Solo http/https: il link viene da Google, ma un `javascript:` non deve mai finire in un href. */
const link = computed(() => safeUrl(e.value.link))

/** Orario da mostrare nel giorno: un evento a orario su più giorni inizia nel primo e finisce nell'ultimo. */
const when = computed(() => {
  if (!e.value.time) return multiDay.value ? `${fmtShortDay(e.value.start)} → ${fmtShortDay(e.value.end)}` : 'Tutto il giorno'
  if (!multiDay.value) return `${e.value.time}–${e.value.endTime}`
  if (props.day === e.value.start) return `dalle ${e.value.time}`
  if (props.day === e.value.end) return `fino alle ${e.value.endTime}`
  return 'Tutto il giorno'
})
</script>

<template>
  <li v-context-menu="() => googleMenu(event, day)" class="ge" :style="{ '--c': e.color }">
    <span class="ge__bar" aria-hidden="true" />
    <span class="ge__time num">{{ when }}</span>
    <div class="ge__body">
      <a v-if="link" :href="link" target="_blank" rel="noopener noreferrer" class="ge__title" :title="`${e.title} · apri in Google Calendar`">{{ e.title }}</a>
      <span v-else class="ge__title">{{ e.title }}</span>
      <span class="ge__meta muted small">
        <UiIcon name="calendar" :size="12" /> {{ e.calendar }}<template v-if="e.location"> · {{ e.location }}</template>
      </span>
    </div>
  </li>
</template>

<style scoped>
.ge { display: flex; align-items: center; gap: 12px; padding: 10px 4px; border-bottom: 1px solid var(--border); min-width: 0; }
.ge:last-child { border-bottom: 0; }
.ge__bar { width: 4px; align-self: stretch; min-height: 34px; border-radius: 4px; background: var(--c); flex: none; }
.ge__time { width: 92px; flex: none; font-size: 0.82rem; color: var(--text-secondary); line-height: 1.25; }
.ge__body { display: flex; flex-direction: column; min-width: 0; flex: 1; }
.ge__title { font-weight: 500; color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-decoration: none; }
a.ge__title:hover { text-decoration: underline; }
a.ge__title:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 4px; }
.ge__meta { display: inline-flex; align-items: center; gap: 4px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ge__meta :deep(svg) { flex: none; }
@media (max-width: 520px) { .ge__time { width: 72px; } }
@media (max-width: 640px) {
  .ge { gap: 10px; padding: 7px 2px; }
  .ge__bar { min-height: 28px; }
  .ge__title { font-size: 0.92rem; }
  .ge__meta { font-size: 0.75rem; }
}
</style>
