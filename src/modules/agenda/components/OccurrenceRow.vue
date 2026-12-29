<script setup lang="ts">
/**
 * Un task (con spunta) o un evento (senza spunta, anche su più giorni), con categoria, cadenza e stato.
 * Cliccando sul titolo si modifica. Con il dito, uno swipe verso destra sul task lo segna come fatto
 * (o di nuovo da fare); verso sinistra lo swipe resta della pagina. Tasto destro o pressione prolungata:
 * fatto, modifica, rimanda, duplica, pausa, elimina (useAgendaMenus).
 */
import { computed, ref } from 'vue'
import UiIcon from '@/core/ui/UiIcon.vue'
import { useSwipe } from '@/core/gestures/swipe'
import { rubberBand } from '@/core/gestures/swipeTracker'
import { follow, release } from '@/core/gestures/motion'
import { daysBetween, fmtDayMonth, fmtShortDay, relativeDays } from '@/core/utils/dates'
import { categoryOf } from '../domain/catalog'
import { isEvent, recurrenceLabel, type Occurrence } from '../domain/recurrence'
import { useAgendaStore } from '../store/agendaStore'
import { useAgendaMenus } from '../composables/useAgendaMenus'
import { vContextMenu } from '@/core/ui/contextMenu'

/** `compact`: sul telefono una riga sola, senza cadenza e senza il «Oggi» che nella pagina del giorno è sottinteso. */
const props = withDefaults(defineProps<{ occurrence: Occurrence; showDate?: boolean; compact?: boolean }>(), { showDate: true })
const store = useAgendaStore()
const { occurrenceMenu } = useAgendaMenus()

const c = computed(() => props.occurrence.commitment)
const cat = computed(() => categoryOf(c.value.category))
const done = computed(() => props.occurrence.status === 'done')
const event = computed(() => isEvent(c.value))
const multiDay = computed(() => props.occurrence.end > props.occurrence.date)
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** L'animazione di completamento parte solo dopo un click, non per i task già fatti al caricamento. */
const justToggled = ref(false)
function toggle() {
  justToggled.value = true
  store.toggle(props.occurrence)
}

// ---- Swipe verso destra: fatto / da fare ------------------------------------------
const li = ref<HTMLElement | null>(null)
const row = ref<HTMLElement | null>(null)
/** Px scoperti a sinistra della riga (lo sfondo verde con la spunta). */
const reveal = ref(0)
const armed = ref(false)
const swipeable = computed(() => !event.value && !props.occurrence.projected)
/** Oltre questa distanza la riga oppone resistenza. */
const MAX_REVEAL = 120
useSwipe(li, {
  accepts: (dir) => dir === 'right' && swipeable.value,
  threshold: 84,
  move(dx, progress) {
    const x = Math.max(0, dx)
    reveal.value = x > MAX_REVEAL ? MAX_REVEAL + rubberBand(x - MAX_REVEAL, 40) : x
    armed.value = progress >= 1
    if (row.value) follow(row.value, reveal.value)
  },
  end(commit) {
    if (commit) toggle()
    armed.value = false
    reveal.value = 0
    if (row.value) void release(row.value)
  },
})

const badge = computed(() => {
  const o = props.occurrence
  const rel = relativeDays(o.date, store.today)
  if (event.value) {
    if (o.status === 'missed') return { tone: 'neutral', text: 'Passato' }
    if (o.status === 'today') {
      if (!multiDay.value) return { tone: 'accent', text: 'Oggi' }
      const n = daysBetween(o.date, store.today) + 1
      return { tone: 'accent', text: `In corso · giorno ${n} di ${daysBetween(o.date, o.end) + 1}` }
    }
    return { tone: o.status === 'soon' ? 'warning' : 'neutral', text: cap(rel) }
  }
  switch (o.status) {
    case 'done':
      return { tone: 'good', text: o.completion && o.completion.doneOn !== o.date ? `Fatto il ${fmtDayMonth(o.completion.doneOn)}` : 'Fatto' }
    case 'overdue':
      return { tone: 'critical', text: `In ritardo · ${rel}` }
    case 'today':
      return { tone: 'accent', text: 'Oggi' }
    case 'soon':
      return { tone: 'warning', text: rel.charAt(0).toUpperCase() + rel.slice(1) }
    case 'missed':
      return { tone: 'neutral', text: 'Non fatto' }
    default:
      return { tone: 'neutral', text: o.projected ? `Stimata · ${rel}` : rel.charAt(0).toUpperCase() + rel.slice(1) }
  }
})
</script>

<template>
  <li
    ref="li"
    v-context-menu="() => occurrenceMenu(occurrence, toggle)"
    class="occ"
    :class="[`occ--${occurrence.status}`, { 'occ--projected': occurrence.projected, 'occ--event': event, 'occ--swiping': reveal > 0, 'occ--compact': compact }]"
    :style="reveal > 0 ? { '--sw': `${reveal}px` } : undefined"
  >
    <span v-if="swipeable" class="occ__swipe" :class="{ armed, undo: done }" aria-hidden="true">
      <span class="occ__swipe-in"><UiIcon :name="done ? 'refresh' : 'check'" :size="18" />{{ done ? 'Da fare' : 'Fatto' }}</span>
    </span>
    <div ref="row" class="occ__row">
      <span v-if="event" class="occ__evt" aria-hidden="true" title="Evento"><UiIcon name="calendar" :size="13" /></span>
      <button
        v-else
        type="button"
        class="occ__check"
        :class="{ on: done, pop: justToggled }"
        :disabled="occurrence.projected"
        :aria-pressed="done"
        :aria-label="done ? `Segna «${c.title}» come da fare` : `Segna «${c.title}» come fatto`"
        :title="occurrence.projected ? 'Data stimata: si potrà segnare quando sarà la prossima scadenza' : undefined"
        @click="toggle"
      >
        <UiIcon v-if="done" name="check" :size="14" />
      </button>
      <span v-if="cat.emoji" class="occ__emoji" :style="{ background: `color-mix(in srgb, var(${cat.color}) 16%, transparent)` }" aria-hidden="true">{{ cat.emoji }}</span>
      <div class="occ__body">
        <button type="button" class="occ__title" :title="c.title" @click="store.openEditor({ commitment: c })">{{ c.title }}</button>
        <span class="occ__meta muted small">
          <template v-if="multiDay">{{ fmtShortDay(occurrence.date) }} → {{ fmtShortDay(occurrence.end) }} · </template>
          <template v-else-if="showDate">{{ fmtShortDay(occurrence.date) }} · </template>
          <template v-if="event">{{ c.repeat.unit === 'none' ? 'Evento' : recurrenceLabel(c.repeat, c.start) }}</template>
          <template v-else>{{ recurrenceLabel(c.repeat, c.start) }}<template v-if="c.mode === 'afterDone' && c.repeat.unit !== 'none'"> dal completamento</template></template>
        </span>
      </div>
      <span class="occ__badge" :class="[`occ__badge--${badge.tone}`, { 'occ__badge--redundant': badge.text === 'Oggi' }]">{{ badge.text }}</span>
    </div>
  </li>
</template>

<style scoped>
.occ { position: relative; border-bottom: 1px solid var(--border); min-width: 0; overflow-x: clip; }
.occ:last-child { border-bottom: 0; }
.occ__row { display: flex; align-items: center; gap: 12px; padding: 10px 4px; min-width: 0; }

/* Sfondo scoperto dallo swipe: largo quanto lo spazio lasciato dalla riga, si accende oltre la soglia. */
.occ__swipe {
  position: absolute; left: 0; top: 5px; bottom: 5px; width: var(--sw, 0px); overflow: hidden; border-radius: 14px;
  display: flex; align-items: center;
  background: color-mix(in srgb, var(--positive) 20%, var(--surface)); color: var(--positive-strong);
  font-size: 0.85rem; font-weight: 600; white-space: nowrap;
  transition: background 0.15s ease, color 0.15s ease;
}
.occ:not(.occ--swiping) .occ__swipe { transition: width 0.32s var(--ease-out), background 0.15s ease, color 0.15s ease; }
.occ__swipe-in { display: inline-flex; align-items: center; gap: 6px; padding-left: 14px; }
.occ__swipe-in :deep(svg) { transform: scale(0.8); transition: transform 0.25s var(--ease-spring); }
.occ__swipe.armed { background: var(--positive); color: #fff; }
.occ__swipe.armed :deep(svg) { transform: scale(1.12); }
.occ__swipe.undo { background: var(--surface-2); color: var(--text-secondary); }
.occ__swipe.undo.armed { background: var(--text-secondary); color: #fff; }
.occ__check {
  width: 24px; height: 24px; border-radius: 50%; border: 1.5px solid var(--border-strong); background: var(--surface);
  position: relative;
  display: grid; place-items: center; cursor: pointer; flex-shrink: 0; color: #fff;
  transition: background 0.2s ease, border-color 0.2s ease, transform 0.25s var(--ease-spring);
}
.occ__check:hover:not(:disabled) { border-color: var(--ink); transform: scale(1.08); }
.occ__check:active:not(:disabled) { transform: scale(0.85); }
.occ__check.on { background: var(--positive); border-color: var(--positive); }
.occ__check.on.pop { animation: occ-pop 0.4s var(--ease-spring); }
.occ__check.on.pop :deep(svg) { animation: occ-tick 0.35s var(--ease-spring) 0.05s backwards; }
/* Onda che si allarga quando un task viene segnato come fatto. */
.occ__check.on.pop::after {
  content: ''; position: absolute; inset: -2px; border-radius: 50%; pointer-events: none;
  animation: occ-ring 0.55s var(--ease-out) forwards;
}
@keyframes occ-pop { 40% { transform: scale(1.2); } }
@keyframes occ-tick { from { transform: scale(0) rotate(-30deg); opacity: 0; } }
@keyframes occ-ring { from { box-shadow: 0 0 0 0 color-mix(in srgb, var(--positive) 45%, transparent); } to { box-shadow: 0 0 0 10px transparent; } }
.occ__check:disabled { cursor: default; border-style: dashed; }
.occ__evt { width: 24px; height: 24px; border-radius: 7px; display: grid; place-items: center; flex-shrink: 0; background: var(--surface-2); color: var(--text-secondary); }
.occ--event.occ--today .occ__evt { background: var(--brand); color: var(--on-brand); }
.occ__emoji { width: 34px; height: 34px; border-radius: 10px; display: grid; place-items: center; font-size: 1.05rem; flex-shrink: 0; }
.occ__body { display: flex; flex-direction: column; min-width: 0; flex: 1; }
.occ__title {
  all: unset; cursor: pointer; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  /* Barratura disegnata come sfondo, così può scorrere da sinistra a destra. */
  background: linear-gradient(currentColor, currentColor) no-repeat 0 58% / 0 1.5px;
  transition: background-size 0.35s var(--ease-out), color 0.3s ease;
}
.occ__title:hover { text-decoration: underline; }
.occ__title:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 4px; }
.occ__meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.occ--done .occ__title { color: var(--text-muted); background-size: 100% 1.5px; }
.occ--projected, .occ--missed { opacity: 0.7; }
.occ__badge { padding: 2px 10px; border-radius: 999px; font-size: 0.76rem; font-weight: 500; white-space: nowrap; background: var(--surface-2); color: var(--text-secondary); flex-shrink: 0; }
.occ__badge--good { background: var(--good-soft); color: var(--positive); }
.occ__badge--critical { background: var(--critical-soft); color: var(--negative); }
.occ__badge--accent { background: var(--brand); color: var(--on-brand); }
.occ__badge--warning { background: var(--warning-soft); color: var(--status-warning); }
@media (max-width: 520px) {
  .occ__row { flex-wrap: wrap; }
  .occ__body { flex-basis: calc(100% - 90px); }
  .occ__badge { margin-left: 70px; }
}
@media (max-width: 640px) {
  .occ--compact .occ__row { flex-wrap: nowrap; gap: 10px; padding: 7px 2px; }
  .occ--compact .occ__body { flex-basis: auto; }
  .occ--compact .occ__meta { display: none; }
  .occ--compact .occ__emoji { width: 28px; height: 28px; border-radius: 9px; font-size: 0.92rem; }
  .occ--compact .occ__title { font-size: 0.92rem; }
  .occ--compact .occ__badge { margin-left: 0; padding: 2px 8px; font-size: 0.7rem; max-width: 42%; overflow: hidden; text-overflow: ellipsis; }
  .occ--compact .occ__badge--redundant { display: none; }
}
</style>
