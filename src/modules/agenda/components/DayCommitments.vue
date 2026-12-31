<script setup lang="ts">
/**
 * Impegni di un giorno: task, eventi (anche dei calendari Google) e abitudini, con quelli in ritardo se è oggi.
 * Sugli schermi larghi è un pannello della pagina del giorno; sul telefono (`bare`) è il contenuto del pannello dal basso
 * che si apre dal pulsante accanto al giorno, con i suoi pulsanti per aggiungere (la barra mobile resta coperta).
 * Sugli schermi larghi si aggiunge da «+ Aggiungi» nell'intestazione, o con il tasto destro sul pannello.
 */
import { computed, ref } from 'vue'
import UiButton from '@/core/ui/UiButton.vue'
import UiIcon from '@/core/ui/UiIcon.vue'
import type { IsoDay } from '@/core/utils/dates'
import OccurrenceRow from './OccurrenceRow.vue'
import GoogleEventRow from './GoogleEventRow.vue'
import type { Occurrence } from '../domain/recurrence'
import type { GoogleEvent } from '../domain/gcal'
import { useAgendaStore } from '../store/agendaStore'
import { useAgendaMenus } from '../composables/useAgendaMenus'
import { vContextMenu } from '@/core/ui/contextMenu'
import { useHabitsStore } from '@/modules/habits/store'
import { periodLabel } from '@/modules/habits/domain'
import type { DayAgenda } from '../composables/useDayAgenda'

const props = defineProps<{ date: IsoDay; day: DayAgenda; bare?: boolean }>()
const agenda = useAgendaStore()
const habits = useHabitsStore()
const { dayMenu } = useAgendaMenus()

type Row = { key: string; g: GoogleEvent; o?: undefined } | { key: string; o: Occurrence; g?: undefined }
const rows = computed<Row[]>(() => [
  ...props.day.gEvents.value.map((g) => ({ key: `g-${g.id}`, g })),
  ...[...props.day.events.value, ...props.day.tasks.value].map((o) => ({ key: o.commitment.id + o.date, o })),
])
const isToday = computed(() => props.date === agenda.today)
/** Abitudini: una riga chiusa con l'avanzamento, si apre toccandola (nel pannello del telefono parte aperta). */
const habitsOpen = ref(!!props.bare)
</script>

<template>
  <component :is="bare ? 'div' : 'section'" v-context-menu="() => dayMenu(date)" class="dc" :class="{ panel: !bare, 'dc--bare': bare }">
    <div class="dc__head" :class="{ panel__head: !bare }">
      <h2 v-if="!bare" class="panel__title">
        <UiIcon name="checkCircle" /> Impegni
        <span v-if="day.tasks.value.length" class="muted small num">{{ day.tasks.value.length - day.tasksOpen.value }}/{{ day.tasks.value.length }}</span>
      </h2>
      <div v-if="bare" class="row dc__add">
        <UiButton size="sm" variant="secondary" icon="plus" @click="agenda.openEditor({ date, kind: 'task' })">Task</UiButton>
        <UiButton size="sm" variant="secondary" icon="calendar" @click="agenda.openEditor({ date, kind: 'event' })">Evento</UiButton>
      </div>
    </div>

    <template v-if="isToday && agenda.overdue.length">
      <h3 class="dc__sub dc__sub--alert"><UiIcon name="alert" :size="15" /> In ritardo <span class="num">{{ agenda.overdue.length }}</span></h3>
      <ul class="list dc__overdue"><OccurrenceRow v-for="o in agenda.overdue" :key="o.commitment.id + o.date" :occurrence="o" compact /></ul>
    </template>

    <ul v-if="rows.length" class="list">
      <template v-for="r in rows" :key="r.key">
        <GoogleEventRow v-if="r.g" :event="r.g" :day="date" />
        <OccurrenceRow v-else :occurrence="r.o" :show-date="false" compact />
      </template>
    </ul>
    <p v-else class="muted small dc__empty">Non ci sono impegni {{ isToday ? 'oggi' : 'in questo giorno' }}.</p>

    <div v-if="day.habits.value.length" class="hbx" :class="{ 'hbx--open': habitsOpen }">
      <button type="button" class="hbx__toggle" :aria-expanded="habitsOpen" :aria-controls="`dc-habits${bare ? '-sheet' : ''}`" @click="habitsOpen = !habitsOpen">
        <span class="hbx__icon" aria-hidden="true">🔁</span>
        <span class="hbx__label">Abitudini</span>
        <span class="hbx__dots" aria-hidden="true">
          <i v-for="h in day.habits.value" :key="h.id" :class="{ on: habits.isDone(h.id, date) }" :style="{ '--c': `var(${h.color})` }" />
        </span>
        <span class="hbx__count num">{{ day.habitsDone.value }}/{{ day.habits.value.length }}</span>
        <UiIcon name="chevron" :size="15" class="hbx__chev" />
      </button>
      <ul v-show="habitsOpen" :id="`dc-habits${bare ? '-sheet' : ''}`" class="hb">
        <li v-for="h in day.habits.value" :key="h.id">
          <button type="button" class="hb__btn" :class="{ on: habits.isDone(h.id, date) }" :aria-pressed="habits.isDone(h.id, date)" :style="{ '--c': `var(${h.color})` }" @click="habits.toggle(h.id, date)">
            <span aria-hidden="true">{{ h.emoji }}</span>
            <span class="hb__name">{{ h.name }}</span>
            <small v-if="periodLabel(h, habits.doneSet(h.id), date)" class="muted">{{ periodLabel(h, habits.doneSet(h.id), date) }}</small>
            <UiIcon v-if="habits.isDone(h.id, date)" name="check" :size="14" class="hb__tick" />
          </button>
        </li>
      </ul>
    </div>
  </component>
</template>

<style scoped>
.dc__head { margin-bottom: 8px; }
.dc--bare .dc__head { margin-bottom: 12px; }
.dc--bare .dc__add { gap: 8px; }
.list { list-style: none; margin: 0; padding: 0; }
.dc__sub { font-size: 0.85rem; font-weight: 600; margin: 4px 0 2px; display: flex; align-items: center; gap: 6px; }
.dc__sub--alert { color: var(--negative); }
.dc__overdue { margin-bottom: 10px; padding-bottom: 6px; border-bottom: 1px dashed var(--border-strong); }
.dc__empty { padding: 4px 0; }

/* ---- Abitudini: riga chiusa con l'avanzamento, chip piccole da aperta ---- */
.hbx { margin-top: 12px; border-top: 1px solid var(--border); padding-top: 10px; }
.hbx__toggle {
  width: 100%; display: flex; align-items: center; gap: 8px; padding: 6px 8px; border: 0; border-radius: 12px; background: var(--surface-2);
  font: inherit; font-size: 0.86rem; color: inherit; text-align: left; cursor: pointer; -webkit-tap-highlight-color: transparent;
}
.hbx__toggle:hover { background: color-mix(in srgb, var(--border) 50%, var(--surface-2)); }
.hbx__toggle:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.hbx__icon { font-size: 0.95rem; }
.hbx__label { font-weight: 550; }
.hbx__dots { flex: 1; min-width: 0; display: flex; gap: 3px; overflow: hidden; }
.hbx__dots i { width: 8px; height: 8px; border-radius: 50%; flex: none; background: color-mix(in srgb, var(--c) 22%, var(--surface)); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--c) 45%, transparent); }
.hbx__dots i.on { background: var(--c); box-shadow: none; }
.hbx__count { font-size: 0.8rem; color: var(--text-secondary); }
.hbx__chev { color: var(--text-muted); flex: none; transition: transform 0.2s var(--ease-out); }
.hbx--open .hbx__chev { transform: rotate(180deg); }
.hb { list-style: none; margin: 8px 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; animation: fade-in var(--dur) ease-out; }
.hb__btn {
  display: inline-flex; align-items: center; gap: 6px; max-width: 100%; padding: 5px 11px 5px 9px; border-radius: 999px; cursor: pointer; text-align: left;
  border: 1px solid var(--border); background: var(--surface); font: inherit; font-size: 0.82rem; color: var(--text-secondary);
}
.hb__btn:hover { background: var(--surface-2); }
.hb__btn.on { background: color-mix(in srgb, var(--c) 14%, var(--surface)); border-color: color-mix(in srgb, var(--c) 45%, transparent); color: var(--text-primary); }
.hb__name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hb__btn small { white-space: nowrap; font-size: 0.72rem; }
.hb__tick { color: var(--positive); flex: none; }
@media (prefers-reduced-motion: reduce) { .hbx__chev { transition: none; } }
</style>
