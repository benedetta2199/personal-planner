<script setup lang="ts">
/**
 * Barra di navigazione in basso (solo mobile). Cinque posti uguali: Home, moduli ai lati,
 * «Aggiungi» al centro e «Altro» (salvataggi, esportazioni, uscita). Ogni pulsante ha la stessa
 * struttura (icona dentro una pillola + etichetta), così la barra resta regolare.
 */
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import UiIcon from '@/core/ui/UiIcon.vue'
import { currentPrimaryAction, type PrimaryAction, type PrimaryMenuItem } from '@/core/ui/primaryAction'
import { useAgendaStore } from '@/modules/agenda/store/agendaStore'
import { modules } from '../modules'
import { useSyncStatus } from './useSyncStatus'
import { useLogout } from './useLogout'

const route = useRoute()
const router = useRouter()
const agenda = useAgendaStore()
const { cloud, chip, line } = useSyncStatus()
const logout = useLogout()

/** Il primo modulo a sinistra di «Aggiungi», gli altri a destra. */
const left = modules.slice(0, 1)
const right = modules.slice(1)

// ---- «Aggiungi» -------------------------------------------------------------
const go = (name: string) => () => void router.push({ name, query: { nuovo: '1' } })
function agendaNew(kind: 'task' | 'event') {
  return () => {
    if (!String(route.name ?? '').startsWith('agenda-')) void router.push({ name: kind === 'event' ? 'agenda-events' : 'agenda-today' })
    agenda.openEditor({ kind })
  }
}
/** Senza un'azione della pagina (es. Home): inserimento rapido in tutti i moduli. */
const QUICK_ADD: PrimaryAction = {
  label: 'Aggiungi',
  menu: [
    { label: 'Spesa o entrata', icon: 'wallet', run: go('finance-month') },
    { label: 'Task', icon: 'checkCircle', run: agendaNew('task') },
    { label: 'Evento', icon: 'calendar', run: agendaNew('event') },
    { label: 'Obiettivo', icon: 'target', run: go('goals') },
    { label: 'Abitudine', icon: 'repeat', run: go('habits') },
    { label: 'Diario e benessere di oggi', icon: 'book', run: go('agenda-today') },
  ],
}
const add = computed(() => currentPrimaryAction.value ?? QUICK_ADD)

/** Menu aperto: quello di «Aggiungi», quello di «Altro» o nessuno. */
const open = ref<'add' | 'more' | null>(null)
watch(() => route.fullPath, () => (open.value = null))

function onAdd() {
  if (add.value.menu?.length) open.value = open.value === 'add' ? null : 'add'
  else {
    open.value = null
    add.value.run?.()
  }
}
function pick(item: PrimaryMenuItem) {
  open.value = null
  item.run()
}

// ---- «Altro» ----------------------------------------------------------------
function downloadCalendar() {
  const blob = new Blob([agenda.exportIcs()], { type: 'text/calendar;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'scadenze.ics'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  open.value = null
}
function goBackup() {
  open.value = null
  void router.push({ name: 'finance-manage-data' })
}
function logoutFromMenu() {
  open.value = null
  void logout()
}
</script>

<template>
  <div class="tbr">
    <nav class="tb" aria-label="Navigazione principale">
      <RouterLink to="/" class="tb__item" exact-active-class="tb__item--on">
        <span class="tb__icon"><UiIcon name="home" :size="22" /></span>
        <span class="tb__label">Home</span>
      </RouterLink>
      <RouterLink v-for="m in left" :key="m.id" :to="m.path" class="tb__item" active-class="tb__item--on">
        <span class="tb__icon"><UiIcon :name="m.icon" :size="22" /></span>
        <span class="tb__label">{{ m.label }}</span>
      </RouterLink>
      <button
        type="button"
        class="tb__item tb__item--add"
        :class="{ 'tb__item--open': open === 'add' }"
        :aria-label="add.label"
        :title="add.label"
        :aria-expanded="add.menu ? open === 'add' : undefined"
        :aria-haspopup="add.menu ? 'menu' : undefined"
        @click="onAdd"
      >
        <span class="tb__icon"><UiIcon name="plus" :size="22" /></span>
        <span class="tb__label" aria-hidden="true">Aggiungi</span>
      </button>
      <RouterLink v-for="m in right" :key="m.id" :to="m.path" class="tb__item" active-class="tb__item--on">
        <span class="tb__icon"><UiIcon :name="m.icon" :size="22" /></span>
        <span class="tb__label">{{ m.label }}</span>
      </RouterLink>
      <button
        type="button"
        class="tb__item"
        :class="{ 'tb__item--on': open === 'more' }"
        aria-haspopup="menu"
        :aria-expanded="open === 'more'"
        aria-controls="tb-more"
        @click="open = open === 'more' ? null : 'more'"
      >
        <span class="tb__icon">
          <UiIcon name="more" :size="22" />
          <span v-if="chip?.tone === 'error'" class="tb__dot" aria-hidden="true" />
        </span>
        <span class="tb__label">Altro</span>
      </button>
    </nav>

    <template v-if="open">
      <div class="tbm-backdrop" aria-hidden="true" @click="open = null" />
      <div v-if="open === 'add' && add.menu" class="tbm tbm--add" role="menu" :aria-label="add.label" @keydown.esc="open = null">
        <button v-for="item in add.menu" :key="item.label" type="button" role="menuitem" class="tbm__item" @click="pick(item)">
          <UiIcon :name="item.icon" :size="18" />
          {{ item.label }}
        </button>
      </div>
      <div v-else-if="open === 'more'" id="tb-more" class="tbm tbm--more" role="menu" aria-label="Altro: salvataggi e uscita" @keydown.esc="open = null">
        <div class="tbm__status" :class="chip ? `tbm__status--${chip.tone}` : ''" role="status">
          <span class="tbm__dot" aria-hidden="true" />
          <span>{{ line }}</span>
        </div>
        <button type="button" role="menuitem" class="tbm__item" :disabled="cloud.status.state === 'saving'" @click="cloud.retry()">
          <UiIcon name="refresh" :size="18" :class="{ spin: cloud.status.state === 'saving' }" />
          Salva ora sul foglio Google
        </button>
        <button type="button" role="menuitem" class="tbm__item" :disabled="!agenda.state.commitments.length" @click="downloadCalendar">
          <UiIcon name="download" :size="18" />
          Esporta calendario (.ics)
        </button>
        <button type="button" role="menuitem" class="tbm__item" @click="goBackup">
          <UiIcon name="sheet" :size="18" />
          Backup finanze e dati
        </button>
        <hr class="tbm__sep" />
        <button type="button" role="menuitem" class="tbm__item tbm__item--danger" @click="logoutFromMenu">
          <UiIcon name="logout" :size="18" />
          Esci
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.tb {
  position: fixed; left: 0; right: 0; bottom: 0; z-index: 50;
  display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr);
  padding: 6px 4px calc(6px + env(safe-area-inset-bottom));
  background: var(--surface); border-top: 1px solid var(--border);
}
.tb__item {
  display: flex; flex-direction: column; align-items: center; gap: 4px; min-width: 0; padding: 2px 0;
  border: 0; background: none; font: inherit; color: var(--text-secondary); cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.tb__item:hover { text-decoration: none; }
.tb__icon {
  position: relative; display: grid; place-items: center; width: 56px; height: 32px; border-radius: 999px;
  transition: background 0.2s ease, color 0.2s ease, transform 0.2s var(--ease-spring);
}
.tb__label { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.7rem; line-height: 1.15; font-weight: 500; }
.tb__item:active .tb__icon { transform: scale(0.92); }
.tb__item:focus-visible { outline: none; }
.tb__item:focus-visible .tb__icon { outline: 2px solid var(--accent); outline-offset: 2px; }

/* Pagina o menu attivo: pillola chiara dietro l'icona, etichetta più scura. */
.tb__item--on { color: var(--text-primary); }
.tb__item--on .tb__icon { background: var(--brand-soft); color: var(--on-brand); }
.tb__item--on .tb__label { font-weight: 650; }
/* «Aggiungi»: stessa forma degli altri, pillola scura perché è l'azione principale. */
.tb__item--add { color: var(--text-primary); }
.tb__item--add .tb__icon { background: var(--ink); color: var(--brand); }
.tb__item--add :deep(svg) { transition: transform 0.35s var(--ease-spring); }
.tb__item--open :deep(svg) { transform: rotate(45deg); }
.tb__dot { position: absolute; top: 3px; right: 14px; width: 9px; height: 9px; border-radius: 50%; background: var(--status-warning); border: 2px solid var(--surface); }

/* Menu a comparsa sopra la barra: stessa forma per «Aggiungi» e «Altro». */
.tbm-backdrop { position: fixed; inset: 0; z-index: 48; background: rgba(23, 34, 32, 0.25); backdrop-filter: blur(2px); animation: tbm-fade 0.2s ease-out; }
.tbm {
  position: fixed; z-index: 51; bottom: calc(76px + env(safe-area-inset-bottom));
  display: flex; flex-direction: column; gap: 2px; padding: 8px; border-radius: 20px;
  background: var(--surface); box-shadow: 0 12px 32px rgba(23, 34, 32, 0.2);
  animation: tbm-in 0.3s var(--ease-spring);
}
.tbm--add { left: 50%; translate: -50% 0; width: min(300px, calc(100vw - 32px)); transform-origin: bottom center; }
.tbm--more { right: 12px; width: min(320px, calc(100vw - 24px)); transform-origin: bottom right; }
.tbm__item {
  display: flex; align-items: center; gap: 12px; padding: 12px 14px; border: 0; border-radius: 14px;
  background: transparent; color: var(--text-primary); font: inherit; font-size: 0.95rem; text-align: left; cursor: pointer;
  animation: tbm-item-in 0.32s var(--ease-out) backwards;
}
.tbm__item:nth-child(2) { animation-delay: 30ms; }
.tbm__item:nth-child(3) { animation-delay: 60ms; }
.tbm__item:nth-child(4) { animation-delay: 90ms; }
.tbm__item:nth-child(5) { animation-delay: 120ms; }
.tbm__item:nth-child(n + 6) { animation-delay: 150ms; }
.tbm__item:hover, .tbm__item:focus-visible { background: var(--surface-2); outline: none; }
.tbm__item:active:not(:disabled) { scale: 0.97; }
.tbm__item :deep(svg) { color: var(--text-secondary); }
.tbm__item:disabled { opacity: 0.5; cursor: default; }
.tbm__item:disabled:hover { background: transparent; }
.tbm__item--danger, .tbm__item--danger :deep(svg) { color: var(--negative); }
.tbm__status {
  display: flex; align-items: center; gap: 10px; padding: 10px 14px 12px; margin-bottom: 4px;
  border-bottom: 1px solid var(--border); font-size: 0.84rem; color: var(--text-secondary);
}
.tbm__dot { width: 7px; height: 7px; border-radius: 50%; flex: none; background: currentColor; }
.tbm__status--ok .tbm__dot { color: var(--positive); }
.tbm__status--busy .tbm__dot { color: var(--accent); }
.tbm__status--error { color: var(--status-warning); }
.tbm__sep { border: 0; border-top: 1px solid var(--border); margin: 4px 8px; }
.spin { animation: tb-spin 0.9s linear infinite; }

@keyframes tbm-fade { from { opacity: 0; } }
@keyframes tbm-in { from { opacity: 0; translate: 0 16px; scale: 0.94; } }
.tbm--add { animation-name: tbm-in-center; }
@keyframes tbm-in-center { from { opacity: 0; translate: -50% 16px; scale: 0.94; } }
@keyframes tbm-item-in { from { opacity: 0; translate: 0 8px; } }
@keyframes tb-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) {
  .tb__icon, .tb__item--add :deep(svg) { transition: none; }
  .tbm, .tbm__item, .tbm-backdrop { animation: none; }
  .spin { animation: none; }
}
</style>
