<script setup lang="ts">
/**
 * «+ Aggiungi» nell'intestazione dell'agenda: il pulsante crea subito quello che serve nella pagina (task; obiettivo o abitudine
 * nelle loro pagine), la freccia apre tutte le scelte. Task ed eventi nascono nel giorno mostrato (vedi useAgendaAdd).
 */
import { computed } from 'vue'
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuSeparator, DropdownMenuTrigger } from 'reka-ui'
import UiIcon from '@/core/ui/UiIcon.vue'
import { fmtShortDay } from '@/core/utils/dates'
import { useAgendaAdd } from '../composables/useAgendaAdd'
import { useAgendaStore } from '../store/agendaStore'

const store = useAgendaStore()
const { items, main } = useAgendaAdd()
/** Giorno in cui nasceranno task ed eventi, se non è oggi. */
const dayHint = computed(() => (store.focusDay && store.focusDay !== store.today ? fmtShortDay(store.focusDay) : ''))
</script>

<template>
  <div class="aam">
    <button type="button" class="aam__main" :title="dayHint && main.label === 'Nuovo task' ? `Nuovo task il ${dayHint}` : undefined" @click="main.run()">
      <UiIcon name="plus" :size="17" />
      <span>{{ main.label }}</span>
    </button>
    <DropdownMenuRoot>
      <DropdownMenuTrigger as-child>
        <button type="button" class="aam__more" aria-label="Altre cose da aggiungere">
          <UiIcon name="chevron" :size="16" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuPortal>
        <DropdownMenuContent class="aam__menu" align="end" :side-offset="8" :collision-padding="12">
          <span class="aam__cap">Aggiungi<template v-if="dayHint"> · {{ dayHint }}</template></span>
          <template v-for="(it, i) in items" :key="it.label">
            <DropdownMenuSeparator v-if="i === 2 || i === 5" class="aam__sep" />
            <DropdownMenuItem class="aam__item" @select="it.run()">
              <span class="aam__ico"><UiIcon :name="it.icon" :size="15" /></span>
              {{ it.label }}
              <kbd v-if="it.key" class="aam__key" aria-hidden="true">N {{ it.key.toUpperCase() }}</kbd>
            </DropdownMenuItem>
          </template>
        </DropdownMenuContent>
      </DropdownMenuPortal>
    </DropdownMenuRoot>
  </div>
</template>

<style>
/* Non «scoped»: il menu è portato fuori dal componente (Portal). Classi con prefisso univoco. */
.aam { display: inline-flex; border-radius: 999px; background: var(--ink); color: var(--brand); box-shadow: 0 4px 14px rgba(18, 24, 33, 0.14); }
.aam__main, .aam__more { border: 0; background: none; color: inherit; font: inherit; cursor: pointer; display: inline-flex; align-items: center; }
.aam__main { gap: 8px; padding: 10px 14px 10px 16px; font-weight: 600; border-radius: 999px 0 0 999px; }
.aam__more { padding: 10px 12px 10px 10px; border-left: 1px solid color-mix(in srgb, var(--brand) 30%, transparent); border-radius: 0 999px 999px 0; }
.aam__main:hover, .aam__more:hover, .aam__more[data-state='open'] { background: var(--ink-hover); }
.aam__main:focus-visible, .aam__more:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.aam__more svg { transition: transform 0.15s ease; }
.aam__more[data-state='open'] svg { transform: rotate(180deg); }

.aam__menu {
  z-index: 1000; min-width: 230px; padding: 6px; border-radius: 18px; background: var(--surface);
  border: 1px solid var(--border); box-shadow: var(--shadow-pop);
}
.aam__menu[data-state='open'] { animation: aam-in 0.12s ease-out; }
@keyframes aam-in { from { opacity: 0; transform: translateY(-4px) scale(0.98); } to { opacity: 1; transform: none; } }
.aam__cap { display: block; padding: 6px 10px 4px; font-size: 0.68rem; font-weight: 650; letter-spacing: 0.08em; text-transform: uppercase; color: var(--text-muted); }
.aam__item {
  display: flex; align-items: center; gap: 10px; padding: 7px 10px 7px 6px; border-radius: 12px;
  font-size: 0.9rem; color: var(--text-primary); cursor: pointer; outline: none; user-select: none;
}
.aam__item[data-highlighted] { background: var(--surface-2); }
.aam__ico { width: 28px; height: 28px; border-radius: 10px; display: grid; place-items: center; background: var(--surface-2); color: var(--text-secondary); }
.aam__item[data-highlighted] .aam__ico { background: var(--ink); color: var(--brand); }
.aam__key {
  margin-left: auto; padding: 1px 5px; border-radius: 6px; border: 1px solid var(--border);
  font: inherit; font-size: 0.7rem; font-weight: 600; color: var(--text-muted); background: var(--surface-2); white-space: nowrap;
}
@media (pointer: coarse) { .aam__key { display: none; } }
.aam__sep { height: 1px; margin: 4px 8px; background: var(--border); }
@media (prefers-reduced-motion: reduce) { .aam__menu[data-state='open'] { animation: none; } .aam__more svg { transition: none; } }
</style>
