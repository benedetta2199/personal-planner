<script setup lang="ts">
import { computed, onErrorCaptured, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import UiIcon from '@/core/ui/UiIcon.vue'
import UiAlert from '@/core/ui/UiAlert.vue'
import UiButton from '@/core/ui/UiButton.vue'
import UiConfirmHost from '@/core/ui/UiConfirmHost.vue'
import { modules, type AppModule } from './modules'
import { useCloudSync } from './sync/cloudSync'
import { useAuthStore } from './auth/authStore'
import { readJson, writeJson } from '@/core/utils/storage'
import { currentPrimaryAction, type PrimaryAction, type PrimaryMenuItem } from '@/core/ui/primaryAction'
import { useAgendaStore } from '@/modules/agenda/store/agendaStore'

/** Barriera d'errore globale: un errore in una vista non blocca l'intera app. */
const fatal = ref<string | null>(null)
onErrorCaptured((err) => {
  console.error(err)
  fatal.value = err instanceof Error ? err.message : String(err)
  return false
})
const reload = () => window.location.reload()

/** Salvataggio sul foglio Google di Agenda, Obiettivi, Abitudini e Diario. */
const cloud = useCloudSync()
const auth = useAuthStore()
const route = useRoute()
const router = useRouter()
/**
 * Il salvataggio parte solo dopo il login; a ogni nuovo accesso si riprova subito.
 * Sui dispositivi già collegati si apre anche la sessione del database, senza rifare il login.
 */
watch(
  () => auth.isAuthenticated,
  (on) => {
    if (!on) return
    cloud.start()
    cloud.retry()
    void auth.ensureDbSession()
  },
  { immediate: true },
)

/** Barra laterale ridotta alle sole icone (scelta ricordata su questo dispositivo). */
const SIDE_KEY = 'gp.sidebar.collapsed'
const collapsed = ref(readJson<boolean>(SIDE_KEY) === true)
watch(collapsed, (v) => writeJson(SIDE_KEY, v))

/**
 * Sottomenu dei moduli nella barra laterale: aperto di default per il modulo in cui ci si trova;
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

/** Pagine pubbliche (login): senza barra laterale. */
const isPublic = computed(() => !!route.meta.public)

async function logout() {
  auth.logout()
  await router.replace({ name: 'login' })
}
const cloudChip = computed(() => {
  const s = cloud.status
  if (s.state === 'saving') return { tone: 'busy', text: 'Salvataggio sul foglio…' }
  if (s.state === 'saved') return { tone: 'ok', text: 'Salvato sul foglio' }
  if (s.state === 'idle') return null
  return { tone: 'error', text: s.state === 'off' ? 'Foglio non collegato' : 'Non salvato sul foglio' }
})
/** L'avviso compare solo nelle pagine del planner: il Finanze ha già il suo. */
const showCloudAlert = computed(() => auth.isAuthenticated && (cloud.status.state === 'error' || cloud.status.state === 'needs-token') && !route.path.startsWith('/finanze'))

// ---- Pulsante «+» al centro della barra mobile -------------------------------
const agenda = useAgendaStore()
const go = (name: string) => () => void router.push({ name, query: { nuovo: '1' } })
function agendaNew(kind: 'task' | 'event') {
  return () => {
    if (!String(route.name ?? '').startsWith('agenda-')) void router.push({ name: kind === 'event' ? 'agenda-events' : 'agenda-today' })
    agenda.openEditor({ kind })
  }
}
/** Senza un'azione della pagina (es. Home): menu di inserimento rapido in tutti i moduli. */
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
const fab = computed(() => currentPrimaryAction.value ?? QUICK_ADD)
const fabMenu = ref(false)
watch(() => route.fullPath, () => {
  fabMenu.value = false
  moreMenu.value = false
})
function onFab() {
  moreMenu.value = false
  if (fab.value.menu?.length) fabMenu.value = !fabMenu.value
  else fab.value.run?.()
}

// ---- Menu «Altro» della barra mobile: salvataggi e uscita ------------------------
const moreMenu = ref(false)
function toggleMore() {
  fabMenu.value = false
  moreMenu.value = !moreMenu.value
}
const savedAtText = computed(() => {
  const at = cloud.status.at
  return at ? new Date(at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) : null
})
/** Stato del salvataggio sul foglio Google, in una riga. */
const syncLine = computed(() => {
  const s = cloud.status
  if (s.state === 'saving') return 'Salvataggio sul foglio in corso…'
  if (s.state === 'saved') return `Salvato sul foglio Google${savedAtText.value ? ` alle ${savedAtText.value}` : ''}`
  if (s.state === 'idle') return 'Salvataggio automatico sul foglio Google'
  return s.message ?? (s.state === 'off' ? 'Foglio non collegato' : 'Non salvato sul foglio')
})
function saveNow() {
  cloud.retry()
}
function downloadCalendar() {
  const blob = new Blob([agenda.exportIcs()], { type: 'text/calendar;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'scadenze.ics'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  moreMenu.value = false
}
function goBackup() {
  moreMenu.value = false
  void router.push({ name: 'finance-manage-data' })
}
function logoutFromMenu() {
  moreMenu.value = false
  void logout()
}
function pick(item: PrimaryMenuItem) {
  fabMenu.value = false
  item.run()
}
</script>

<template>
  <RouterView v-if="isPublic" />
  <div v-else class="shell" :class="{ 'shell--collapsed': collapsed }">
    <aside class="side" aria-label="Moduli">
      <div class="side__top">
        <RouterLink to="/" class="brand" title="Growth Planner">
          <span class="brand__logo" aria-hidden="true"><UiIcon name="trend" :size="18" /></span>
          <span class="brand__name">Growth Planner</span>
        </RouterLink>
        <button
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
        <RouterLink to="/" class="nav__item" exact-active-class="nav__item--on" title="Home" style="order: 1">
          <UiIcon name="home" />
          <span class="nav__label">Home</span>
        </RouterLink>
        <div v-for="(m, i) in modules" :key="m.id" class="nav__group" :class="{ 'nav__group--open': m.sections?.length && isOpen(m) }" :style="{ order: i < 1 ? 1 : 3 }">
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
        <!-- Solo mobile: azione principale della pagina, al centro della barra -->
        <div class="fab-slot" style="order: 2">
          <button type="button" class="fab" :class="{ 'fab--open': fabMenu }" :aria-label="fab.label" :title="fab.label" :aria-expanded="fab.menu ? fabMenu : undefined" :aria-haspopup="fab.menu ? 'menu' : undefined" @click="onFab">
            <UiIcon name="plus" :size="26" />
          </button>
        </div>
        <!-- Solo mobile: salvataggi ed «Esci», che su schermi grandi sono in fondo alla barra laterale -->
        <button
          type="button"
          class="nav__item more"
          :class="{ 'more--open': moreMenu, 'more--warn': cloudChip?.tone === 'error' }"
          style="order: 4"
          aria-haspopup="menu"
          :aria-expanded="moreMenu"
          aria-controls="more-menu"
          @click="toggleMore"
        >
          <span class="more__icon"><UiIcon name="more" /><span v-if="cloudChip?.tone === 'error'" class="more__dot" aria-hidden="true" /></span>
          <span class="nav__label">Altro</span>
        </button>
      </nav>
      <template v-if="moreMenu">
        <div class="fab-backdrop" aria-hidden="true" @click="moreMenu = false" />
        <div id="more-menu" class="fab-menu more-menu" role="menu" aria-label="Altro: salvataggi e uscita" @keydown.esc="moreMenu = false">
          <div class="more-menu__status" :class="cloudChip ? `cloud--${cloudChip.tone}` : ''" role="status">
            <span class="cloud__dot" aria-hidden="true" />
            <span>{{ syncLine }}</span>
          </div>
          <button type="button" role="menuitem" class="fab-menu__item" :disabled="cloud.status.state === 'saving'" @click="saveNow">
            <UiIcon name="refresh" :size="18" :class="{ spin: cloud.status.state === 'saving' }" />
            Salva ora sul foglio Google
          </button>
          <button type="button" role="menuitem" class="fab-menu__item" :disabled="!agenda.state.commitments.length" @click="downloadCalendar">
            <UiIcon name="download" :size="18" />
            Esporta calendario (.ics)
          </button>
          <button type="button" role="menuitem" class="fab-menu__item" @click="goBackup">
            <UiIcon name="sheet" :size="18" />
            Backup finanze e dati
          </button>
          <hr class="more-menu__sep" />
          <button type="button" role="menuitem" class="fab-menu__item more-menu__logout" @click="logoutFromMenu">
            <UiIcon name="logout" :size="18" />
            Esci
          </button>
        </div>
      </template>
      <template v-if="fabMenu && fab.menu">
        <div class="fab-backdrop" aria-hidden="true" @click="fabMenu = false" />
        <div class="fab-menu" role="menu" :aria-label="fab.label" @keydown.esc="fabMenu = false">
          <button v-for="item in fab.menu" :key="item.label" type="button" role="menuitem" class="fab-menu__item" @click="pick(item)">
            <UiIcon :name="item.icon" :size="18" />
            {{ item.label }}
          </button>
        </div>
      </template>
      <button v-if="cloudChip" type="button" class="cloud" :class="`cloud--${cloudChip.tone}`" :title="cloud.status.message ?? 'Agenda, Obiettivi, Abitudini e Diario'" @click="cloud.retry()">
        <span class="cloud__dot" aria-hidden="true" />
        <span class="cloud__text" role="status">{{ cloudChip.text }}</span>
      </button>
      <button type="button" class="logout" :class="{ 'logout--alone': !cloudChip }" title="Esci (elimina il token da questo dispositivo)" @click="logout">
        <UiIcon name="logout" :size="16" />
        <span class="logout__text">Esci</span>
      </button>
    </aside>

    <main class="main">
      <UiAlert v-if="fatal" tone="critical" title="Si è verificato un errore imprevisto">
        {{ fatal }}
        <template #actions><UiButton size="sm" icon="refresh" @click="reload">Ricarica</UiButton></template>
      </UiAlert>
      <template v-else>
        <UiAlert v-if="auth.isAuthenticated && auth.dbError" tone="warning" title="Database non collegato" class="cloud-alert">
          {{ auth.dbError }} Per ora i dati restano sui fogli Google come prima.
          <template #actions><UiButton size="sm" icon="refresh" @click="auth.ensureDbSession()">Riprova</UiButton></template>
        </UiAlert>
        <UiAlert v-if="showCloudAlert" tone="warning" title="Le modifiche non sono ancora sul foglio Google" class="cloud-alert">
          {{ cloud.status.message }} Restano salvate in questo browser e verranno inviate appena possibile.
          <template #actions>
            <UiButton v-if="cloud.status.state === 'needs-token'" size="sm" icon="lock" @click="logout">Accedi di nuovo</UiButton>
            <UiButton v-else size="sm" icon="refresh" @click="cloud.retry()">Riprova</UiButton>
          </template>
        </UiAlert>
        <RouterView />
      </template>
    </main>
  </div>
  <UiConfirmHost />
</template>

<style scoped>
.shell { display: grid; grid-template-columns: var(--sidebar-w) minmax(0, 1fr); min-height: 100vh; min-height: 100dvh; }
.side {
  position: sticky;
  top: 0;
  height: 100vh;
  height: 100dvh;
  background: transparent;
  padding: var(--space-5) var(--space-3);
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
}
.side__top { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.side__toggle {
  display: grid; place-items: center; width: 34px; height: 34px; flex: none;
  border: 0; border-radius: 10px; background: transparent; color: var(--text-muted); cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}
.side__toggle:hover { background: var(--surface); color: var(--text-primary); }
.side__toggle:focus-visible, .nav__item:focus-visible, .brand:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.shell { transition: grid-template-columns 0.2s ease; }
.brand { display: flex; min-width: 0; align-items: center; gap: 12px; padding: 4px 8px; color: var(--text-primary); font-weight: 700; letter-spacing: -0.02em; }
.brand:hover { text-decoration: none; }
.brand__logo {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: var(--brand);
  color: var(--on-brand);
}
.nav { display: flex; flex-direction: column; gap: 5px; }
.nav__item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border-radius: 999px;
  color: var(--text-secondary);
  font-size: 0.92rem;
  font-weight: 550;
  transition: background 0.15s ease, color 0.15s ease, transform 0.2s var(--ease-spring);
}
.nav__item:hover { background: var(--brand-soft); color: var(--on-brand); text-decoration: none; }
.nav__item:active, .nav__subitem:active { transform: scale(0.97); }
.nav__item :deep(svg) { transition: transform 0.3s var(--ease-spring); }
.nav__item:hover :deep(svg) { transform: rotate(-8deg) scale(1.1); }
.nav__item--on, .nav__item--on:hover { background: var(--ink); color: var(--brand); font-weight: 600; }
/* Sottomenu delle sezioni di un modulo */
.nav__group { display: flex; flex-direction: column; border-radius: 24px; transition: background 0.2s ease, box-shadow 0.2s ease, padding 0.2s ease; }
/* Modulo aperto: lui e le sue sezioni diventano un'unica scheda. */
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
.nav__cap {
  display: block; padding: 10px 10px 4px; font-size: 0.66rem; font-weight: 650; letter-spacing: 0.08em; text-transform: uppercase;
  color: var(--text-muted);
}
.nav__cap:first-child { padding-top: 6px; }
.nav__sub { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 1px; }
.nav__subitem {
  display: flex; align-items: center; gap: 10px; padding: 4px 10px 4px 5px; border-radius: 14px;
  color: var(--text-secondary); font-size: 0.86rem; font-weight: 500;
  transition: background 0.15s ease, color 0.15s ease, transform 0.2s var(--ease-spring);
}
.nav__subitem:hover .nav__sublabel { transform: translateX(2px); }
.nav__sublabel { transition: transform 0.2s var(--ease-out); }
.nav__ico {
  width: 28px; height: 28px; flex: none; display: grid; place-items: center; border-radius: 10px;
  background: var(--surface-2); color: var(--text-secondary); transition: background 0.15s ease, color 0.15s ease, transform 0.25s var(--ease-spring);
}
.nav__sublabel { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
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
@media (prefers-reduced-motion: reduce) {
  .nav__expand :deep(svg), .nav__subwrap, .nav__group, .nav__ico { transition: none; }
}
.side { overflow-y: auto; scrollbar-width: thin; }
.nav__soon { margin-left: auto; font-size: 0.7rem; color: var(--text-muted); border: 1px solid var(--border); border-radius: 999px; padding: 0 6px; }
.cloud {
  margin-top: auto;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--text-muted);
  font: inherit;
  font-size: 0.78rem;
  text-align: left;
  cursor: pointer;
}
.cloud:hover { background: var(--surface); }
.logout {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--text-muted);
  font: inherit;
  font-size: 0.82rem;
  cursor: pointer;
}
.logout--alone { margin-top: auto; }
.logout:hover { background: var(--surface); color: var(--text-primary); }
.cloud__dot { width: 7px; height: 7px; border-radius: 50%; flex: none; background: currentColor; }
.cloud--ok .cloud__dot { color: var(--positive); }
.cloud--busy .cloud__dot { color: var(--accent); }
.cloud--error { color: var(--status-warning); }
.cloud-alert { margin-bottom: var(--space-5); }
.main { padding: 36px 40px 48px; max-width: 1520px; width: 100%; min-width: 0; }
.fab-slot, .fab-backdrop, .fab-menu, .more { display: none; }

/* Barra ridotta a sole icone: su richiesta su desktop, sempre su tablet */
@media (min-width: 641px) {
  .shell--collapsed { grid-template-columns: 68px minmax(0, 1fr); }
  .shell--collapsed :is(.brand__name, .nav__label, .nav__soon, .cloud__text, .logout__text) { display: none; }
  .shell--collapsed :is(.cloud, .logout) { justify-content: center; }
  .shell--collapsed :is(.nav__item, .brand) { justify-content: center; padding: 10px; }
  .shell--collapsed .side__top { flex-direction: column; gap: 10px; }
  .shell--collapsed :is(.nav__expand, .nav__subwrap) { display: none; }
  .shell--collapsed .nav__group--open { background: none; box-shadow: none; padding: 0; }
  .shell--collapsed .nav__item--parent { padding-right: 10px; }
}
@media (max-width: 1024px) {
  .shell { grid-template-columns: 68px minmax(0, 1fr); }
  .brand__name, .nav__label, .nav__soon, .cloud__text, .logout__text, .side__toggle { display: none; }
  .cloud, .logout { justify-content: center; }
  .nav__item, .brand { justify-content: center; padding: 10px; }
  .nav__expand, .nav__subwrap { display: none; }
  .nav__group--open { background: none; box-shadow: none; padding: 0; }
  .nav__item--parent { padding-right: 10px; }
  .main { padding: 28px 28px 40px; }
}

/* Mobile: barra di navigazione in basso */
@media (max-width: 640px) {
  .shell { grid-template-columns: minmax(0, 1fr); }
  .side {
    position: fixed;
    top: auto;
    bottom: 0;
    left: 0;
    right: 0;
    height: auto;
    z-index: 50;
    flex-direction: row;
    padding: 8px 8px calc(8px + env(safe-area-inset-bottom));
    background: var(--surface);
    border-top: 1px solid var(--border);
  }
  .side__top, .cloud { display: none; }
  .side { overflow: visible; }
  .nav { flex-direction: row; justify-content: space-around; width: 100%; gap: 2px; }
  .nav__item { flex-direction: column; gap: 3px; padding: 6px 4px; font-size: 0.66rem; flex: 1; min-width: 0; border-radius: 12px; }
  /* In basso c'è posto solo per i moduli: le sezioni restano nelle schede in cima alla pagina. */
  .nav__group { flex: 1; min-width: 0; }
  .nav__row, .nav__row > .nav__item { height: 100%; }
  .nav__expand, .nav__subwrap { display: none; }
  .nav__group--open { background: none; box-shadow: none; padding: 0; }
  .nav__item--parent { padding-right: 4px; }
  .nav__item--on, .nav__item--on:hover { background: var(--brand-soft); color: var(--on-brand); }
  /* «Esci» su mobile è nella Home: la barra resta simmetrica attorno al «+». */
  .logout { display: none; }
  .nav__label { display: block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .main { padding: 22px 16px calc(88px + env(safe-area-inset-bottom)); }

  .fab-slot { display: flex; justify-content: center; align-items: flex-start; flex: 1; min-width: 0; }
  .fab {
    position: relative; z-index: 52;
    width: 56px; height: 56px; margin-top: -22px; border-radius: 50%; border: 4px solid var(--surface);
    display: grid; place-items: center; cursor: pointer;
    background: var(--ink); color: var(--brand);
    box-shadow: 0 6px 18px rgba(23, 34, 32, 0.22);
    transition: transform 0.25s var(--ease-spring), box-shadow 0.25s ease;
  }
  .fab:active { transform: scale(0.9); }
  .fab--open { box-shadow: 0 10px 26px color-mix(in srgb, var(--ink) 40%, transparent); }
  .fab:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
  .fab :deep(svg) { transition: transform 0.35s var(--ease-spring); }
  .fab--open :deep(svg) { transform: rotate(45deg); }
  .fab-backdrop { display: block; position: fixed; inset: 0; z-index: 48; background: rgba(23, 34, 32, 0.25); backdrop-filter: blur(2px); animation: fab-fade 0.2s ease-out; }
  .fab-menu {
    display: flex; flex-direction: column; gap: 2px;
    position: fixed; z-index: 51; left: 50%; transform: translateX(-50%);
    bottom: calc(86px + env(safe-area-inset-bottom)); width: min(300px, calc(100vw - 32px));
    padding: 8px; border-radius: 20px; background: var(--surface); box-shadow: 0 12px 32px rgba(23, 34, 32, 0.2);
    transform-origin: bottom center; animation: fab-menu-in 0.3s var(--ease-spring);
  }
  .fab-menu__item { animation: fab-item-in 0.32s var(--ease-out) backwards; }
  .fab-menu__item:nth-child(2) { animation-delay: 30ms; }
  .fab-menu__item:nth-child(3) { animation-delay: 60ms; }
  .fab-menu__item:nth-child(4) { animation-delay: 90ms; }
  .fab-menu__item:nth-child(5) { animation-delay: 120ms; }
  .fab-menu__item:nth-child(n + 6) { animation-delay: 150ms; }
  @keyframes fab-fade { from { opacity: 0; } }
  @keyframes fab-menu-in { from { opacity: 0; translate: 0 16px; scale: 0.94; } }
  @keyframes fab-item-in { from { opacity: 0; translate: 0 8px; } }
  .fab-menu__item {
    display: flex; align-items: center; gap: 12px; padding: 12px 14px; border: 0; border-radius: 14px;
    background: transparent; color: var(--text-primary); font: inherit; font-size: 0.95rem; text-align: left; cursor: pointer;
  }
  .fab-menu__item:hover, .fab-menu__item:focus-visible { background: var(--surface-2); outline: none; }
  .fab-menu__item:active:not(:disabled) { scale: 0.97; }
  .fab-menu__item :deep(svg) { color: var(--text-secondary); }
  .fab-menu__item:disabled { opacity: 0.5; cursor: default; }
  .fab-menu__item:disabled:hover { background: transparent; }

  /* «Altro»: ultimo pulsante a destra della barra, apre salvataggi ed «Esci» */
  .more { display: flex; border: 0; background: transparent; font: inherit; cursor: pointer; }
  .more--open { background: var(--brand-soft); color: var(--on-brand); }
  .more__icon { position: relative; display: grid; }
  .more__dot { position: absolute; top: -2px; right: -5px; width: 9px; height: 9px; border-radius: 50%; background: var(--status-warning); border: 2px solid var(--surface); }
  .more-menu { left: auto; right: 12px; transform: none; transform-origin: bottom right; width: min(320px, calc(100vw - 24px)); }
  .more-menu__status {
    display: flex; align-items: center; gap: 10px; padding: 10px 14px 12px; margin-bottom: 4px;
    border-bottom: 1px solid var(--border); font-size: 0.84rem; color: var(--text-secondary);
  }
  .more-menu__status.cloud--error { color: var(--status-warning); }
  .more-menu__sep { border: 0; border-top: 1px solid var(--border); margin: 4px 8px; }
  .more-menu__logout, .more-menu__logout :deep(svg) { color: var(--negative); }
  .spin { animation: app-spin 0.9s linear infinite; }
  @keyframes app-spin { to { transform: rotate(360deg); } }
}
@media (max-width: 640px) and (prefers-reduced-motion: reduce) {
  .fab, .fab :deep(svg) { transition: none; }
  .spin { animation: none; }
}
</style>
