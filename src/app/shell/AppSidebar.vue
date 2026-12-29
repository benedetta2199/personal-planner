<script setup lang="ts">
/** Barra laterale (desktop e tablet): moduli con le loro sezioni, stato del salvataggio, scorciatoie, notifiche, colori, uscita. */
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import UiIcon from '@/core/ui/UiIcon.vue'
import { readJson, writeJson } from '@/core/utils/storage'
import { useMediaQuery } from '@/core/utils/useMediaQuery'
import { openThemePicker } from '@/core/theme/theme'
import { openNotifyDialog } from '@/modules/notifications/dialog'
import { shortcutsHelpOpen } from '@/core/ui/shortcuts'
import { useAgendaStore } from '@/modules/agenda/store/agendaStore'
import { modules, type AppModule } from '../modules'
import { useSyncStatus } from './useSyncStatus'
import { useLogout } from './useLogout'

/** Ridotta alle sole icone: a scelta su desktop (ricordata da App), sempre su tablet. */
const collapsed = defineModel<boolean>('collapsed', { default: false })
const narrow = useMediaQuery('(max-width: 1024px)')
const compact = computed(() => collapsed.value || narrow.value)

const route = useRoute()
const agenda = useAgendaStore()
const { status, chip, saveNow } = useSyncStatus()
const logout = useLogout()
const openShortcuts = () => (shortcutsHelpOpen.value = true)

/**
 * Sottomenu dei moduli: aperto di default per il modulo in cui ci si trova;
 * aprendolo o chiudendolo a mano la scelta è ricordata su questo dispositivo.
 */
const OPEN_KEY = 'gp.sidebar.open'
const openChoice = ref<Record<string, boolean>>(readJson<Record<string, boolean>>(OPEN_KEY) ?? {})
const inModule = (m: AppModule) => route.path === m.path || route.path.startsWith(`${m.path}/`)
const isOpen = (m: AppModule) => openChoice.value[m.id] ?? inModule(m)
function toggleOpen(m: AppModule) {
  openChoice.value = { ...openChoice.value, [m.id]: !isOpen(m) }
  writeJson(OPEN_KEY, openChoice.value)
}
const isSectionOn = (name: string) => route.matched.some((r) => r.name === name)

type Section = NonNullable<AppModule['sections']>[number]
/** Sezioni consecutive con lo stesso gruppo, sotto un'unica didascalia. */
function sectionGroups(m: AppModule): { label?: string; items: Section[] }[] {
  const out: { label?: string; items: Section[] }[] = []
  for (const s of m.sections ?? []) {
    const last = out.at(-1)
    if (last && last.label === s.group) last.items.push(s)
    else out.push({ label: s.group, items: [s] })
  }
  return out
}
/** Numeri da segnalare accanto a una sezione (per ora: impegni in ritardo su «Oggi»). */
const sectionBadge = (name: string) => (name === 'agenda-today' ? agenda.overdue.length : 0)
</script>

<template>
  <aside class="side" :class="{ 'side--compact': compact }" aria-label="Moduli">
    <div class="side__top">
      <RouterLink to="/" class="brand" title="Growth Planner">
        <span class="brand__logo" aria-hidden="true"><UiIcon name="trend" :size="18" /></span>
        <span class="brand__name">Growth Planner</span>
      </RouterLink>
      <button
        v-if="!narrow"
        type="button"
        class="side__toggle"
        :aria-expanded="!collapsed"
        :title="collapsed ? 'Espandi la barra laterale' : 'Riduci la barra laterale'"
        :aria-label="collapsed ? 'Espandi la barra laterale' : 'Riduci la barra laterale'"
        @click="collapsed = !collapsed"
      >
        <UiIcon name="sidebar" :size="18" />
      </button>
    </div>
    <nav class="nav">
      <RouterLink to="/" class="nav__item" exact-active-class="nav__item--on" title="Home">
        <UiIcon name="home" />
        <span class="nav__label">Home</span>
      </RouterLink>
      <div v-for="m in modules" :key="m.id" class="nav__group" :class="{ 'nav__group--open': m.sections?.length && isOpen(m) }">
        <div class="nav__row">
          <RouterLink :to="m.path" class="nav__item" :class="{ 'nav__item--parent': m.sections?.length }" active-class="nav__item--on" :title="m.label">
            <UiIcon :name="m.icon" />
            <span class="nav__label">{{ m.label }}</span>
            <span v-if="m.status === 'planned'" class="nav__soon">presto</span>
          </RouterLink>
          <button
            v-if="m.sections?.length"
            type="button"
            class="nav__expand"
            :class="{ 'nav__expand--open': isOpen(m) }"
            :aria-expanded="isOpen(m)"
            :aria-controls="`nav-sub-${m.id}`"
            :aria-label="`${isOpen(m) ? 'Chiudi' : 'Apri'} le sezioni di ${m.label}`"
            :title="`${isOpen(m) ? 'Chiudi' : 'Apri'} le sezioni`"
            @click="toggleOpen(m)"
          >
            <UiIcon name="chevron" :size="16" />
          </button>
        </div>
        <!-- Sempre nel DOM per l'animazione di apertura; da chiuso è «inert» (né focus né lettori di schermo). -->
        <div v-if="m.sections?.length" :id="`nav-sub-${m.id}`" class="nav__subwrap" :class="{ 'nav__subwrap--open': isOpen(m) }" :inert="!isOpen(m)">
          <div class="nav__subinner">
            <template v-for="g in sectionGroups(m)" :key="g.label ?? 'all'">
              <span v-if="g.label" class="nav__cap" aria-hidden="true">{{ g.label }}</span>
              <ul class="nav__sub" :aria-label="g.label ? `${m.label}: ${g.label}` : `Sezioni di ${m.label}`">
                <li v-for="s in g.items" :key="s.name">
                  <RouterLink :to="{ name: s.name }" class="nav__subitem" :class="{ 'nav__subitem--on': isSectionOn(s.name) }" :aria-current="isSectionOn(s.name) ? 'page' : undefined" active-class="" exact-active-class="">
                    <span class="nav__ico" aria-hidden="true"><UiIcon :name="s.icon" :size="14" /></span>
                    <span class="nav__sublabel">{{ s.label }}</span>
                    <span v-if="sectionBadge(s.name)" class="nav__badge num" :aria-label="`${sectionBadge(s.name)} in ritardo`">{{ sectionBadge(s.name) }}</span>
                  </RouterLink>
                </li>
              </ul>
            </template>
          </div>
        </div>
      </div>
    </nav>
    <div class="side__foot">
      <button v-if="chip" type="button" class="cloud" :class="`cloud--${chip.tone}`" :title="status.message ?? 'Salvataggio nel database di Agenda, Obiettivi, Abitudini e Diario'" @click="saveNow()">
        <span class="cloud__dot" aria-hidden="true" />
        <span class="cloud__text" role="status">{{ chip.text }}</span>
      </button>
      <button type="button" class="logout" title="Scorciatoie da tastiera (?)" aria-haspopup="dialog" aria-keyshortcuts="?" @click="openShortcuts">
        <UiIcon name="keyboard" :size="16" />
        <span class="logout__text">Scorciatoie</span>
      </button>
      <button type="button" class="logout" title="Notifiche e promemoria" aria-haspopup="dialog" @click="openNotifyDialog">
        <UiIcon name="bell" :size="16" />
        <span class="logout__text">Notifiche</span>
      </button>
      <button type="button" class="logout" title="Colori dell'app" aria-haspopup="dialog" @click="openThemePicker">
        <UiIcon name="palette" :size="16" />
        <span class="logout__text">Colori</span>
      </button>
      <button type="button" class="logout" title="Esci (elimina il token da questo dispositivo)" @click="logout">
        <UiIcon name="logout" :size="16" />
        <span class="logout__text">Esci</span>
      </button>
    </div>
  </aside>
</template>

<style scoped>
.side {
  position: sticky; top: 0; height: 100vh; height: 100dvh;
  padding: var(--space-5) var(--space-3);
  display: flex; flex-direction: column; gap: var(--space-5);
  overflow-y: auto; scrollbar-width: thin;
}
.side__top { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.side__toggle {
  display: grid; place-items: center; width: 34px; height: 34px; flex: none;
  border: 0; border-radius: 10px; background: transparent; color: var(--text-muted); cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}
.side__toggle:hover { background: var(--surface); color: var(--text-primary); }
.side__toggle:focus-visible, .nav__item:focus-visible, .brand:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.brand { display: flex; min-width: 0; align-items: center; gap: 12px; padding: 4px 8px; color: var(--text-primary); font-weight: 700; letter-spacing: -0.02em; }
.brand:hover { text-decoration: none; }
.brand__logo { display: grid; place-items: center; width: 34px; height: 34px; border-radius: 10px; background: var(--brand); color: var(--on-brand); }

.nav { display: flex; flex-direction: column; gap: 5px; }
.nav__item {
  display: flex; align-items: center; gap: 12px; padding: 10px 12px; border-radius: 999px;
  color: var(--text-secondary); font-size: 0.92rem; font-weight: 550;
  transition: background 0.15s ease, color 0.15s ease, transform 0.2s var(--ease-spring);
}
.nav__item:hover { background: var(--brand-soft); color: var(--on-brand); text-decoration: none; }
.nav__item:active, .nav__subitem:active { transform: scale(0.97); }
.nav__item :deep(svg) { transition: transform 0.3s var(--ease-spring); }
.nav__item:hover :deep(svg) { transform: rotate(-8deg) scale(1.1); }
.nav__item--on, .nav__item--on:hover { background: var(--ink); color: var(--brand); font-weight: 600; }
.nav__soon { margin-left: auto; font-size: 0.7rem; color: var(--text-muted); border: 1px solid var(--border); border-radius: 999px; padding: 0 6px; }

/* Sottomenu delle sezioni di un modulo: modulo aperto e sezioni diventano un'unica scheda. */
.nav__group { display: flex; flex-direction: column; border-radius: 24px; transition: background 0.2s ease, box-shadow 0.2s ease, padding 0.2s ease; }
.nav__group--open { background: var(--surface); padding: 4px 4px 6px; box-shadow: var(--shadow); }
.nav__row { position: relative; }
.nav__row > .nav__item { width: 100%; }
.nav__item--parent { padding-right: 40px; }
.nav__expand {
  position: absolute; right: 5px; top: 50%; translate: 0 -50%; width: 30px; height: 30px; display: grid; place-items: center;
  border: 0; border-radius: 50%; background: transparent; color: inherit; cursor: pointer; opacity: 0.7;
}
.nav__row:has(.nav__item--on) .nav__expand { color: var(--brand); }
.nav__expand:hover { opacity: 1; background: color-mix(in srgb, currentColor 14%, transparent); }
.nav__expand:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; opacity: 1; }
.nav__expand :deep(svg) { transition: transform 0.15s ease; transform: rotate(-90deg); }
.nav__expand--open :deep(svg) { transform: none; }
/* Apertura animata: la riga della griglia passa da 0 all'altezza del contenuto. */
.nav__subwrap { display: grid; grid-template-rows: 0fr; transition: grid-template-rows 0.22s ease; }
.nav__subwrap--open { grid-template-rows: 1fr; }
.nav__subinner { min-height: 0; overflow: hidden; padding: 0 2px; }
.nav__subwrap--open .nav__subinner { padding-top: 4px; }
.nav__cap { display: block; padding: 10px 10px 4px; font-size: 0.66rem; font-weight: 650; letter-spacing: 0.08em; text-transform: uppercase; color: var(--text-muted); }
.nav__cap:first-child { padding-top: 6px; }
.nav__sub { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 1px; }
.nav__subitem {
  display: flex; align-items: center; gap: 10px; padding: 4px 10px 4px 5px; border-radius: 14px;
  color: var(--text-secondary); font-size: 0.86rem; font-weight: 500;
  transition: background 0.15s ease, color 0.15s ease, transform 0.2s var(--ease-spring);
}
.nav__sublabel { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; transition: transform 0.2s var(--ease-out); }
.nav__subitem:hover .nav__sublabel { transform: translateX(2px); }
.nav__ico {
  width: 28px; height: 28px; flex: none; display: grid; place-items: center; border-radius: 10px;
  background: var(--surface-2); color: var(--text-secondary); transition: background 0.15s ease, color 0.15s ease, transform 0.25s var(--ease-spring);
}
.nav__subitem:hover { background: var(--surface-2); color: var(--text-primary); text-decoration: none; }
.nav__subitem:hover .nav__ico { background: var(--brand-soft); color: var(--on-brand); transform: scale(1.1) rotate(-6deg); }
.nav__subitem:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.nav__subitem--on, .nav__subitem--on:hover { background: var(--brand-soft); color: var(--on-brand); font-weight: 600; }
.nav__subitem--on .nav__ico, .nav__subitem--on:hover .nav__ico { background: var(--ink); color: var(--brand); transform: none; }
.nav__badge {
  margin-left: auto; min-width: 20px; height: 20px; padding: 0 6px; border-radius: 999px; display: grid; place-items: center;
  background: var(--negative); color: #fff; font-size: 0.7rem; font-weight: 700;
  animation: nav-badge 0.4s var(--ease-spring);
}
@keyframes nav-badge { from { transform: scale(0); } }

/* Stato del salvataggio, colori e uscita, in fondo */
.side__foot { margin-top: auto; display: flex; flex-direction: column; gap: 2px; }
.cloud, .logout {
  display: flex; align-items: center; gap: 8px; padding: 8px 12px;
  border: 0; border-radius: 999px; background: transparent; color: var(--text-muted);
  font: inherit; text-align: left; cursor: pointer;
}
.cloud { font-size: 0.78rem; }
.cloud:hover { background: var(--surface); }
.logout { font-size: 0.82rem; }
.logout :deep(svg) { transition: transform 0.3s var(--ease-spring); }
.logout:hover :deep(svg) { transform: rotate(-10deg) scale(1.1); }
.cloud:focus-visible, .logout:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.logout:hover { background: var(--surface); color: var(--text-primary); }
.cloud__dot { width: 7px; height: 7px; border-radius: 50%; flex: none; background: currentColor; }
.cloud--ok .cloud__dot { color: var(--positive); }
.cloud--busy .cloud__dot { color: var(--accent); }
.cloud--error { color: var(--status-warning); }

/* Solo icone */
.side--compact .side__top { flex-direction: column; gap: 10px; }
.side--compact :is(.brand__name, .nav__label, .nav__soon, .cloud__text, .logout__text, .nav__expand, .nav__subwrap) { display: none; }
.side--compact :is(.nav__item, .brand) { justify-content: center; padding: 10px; }
.side--compact :is(.cloud, .logout) { justify-content: center; }
.side--compact .nav__group--open { background: none; box-shadow: none; padding: 0; }

@media (prefers-reduced-motion: reduce) {
  .nav__expand :deep(svg), .nav__subwrap, .nav__group, .nav__ico { transition: none; }
}
</style>
