<script setup lang="ts">
/**
 * «Notifiche»: attivazione su questo dispositivo, notifica di prova e preferenze dei promemoria
 * (acqua, task di oggi, scadenze). Le preferenze valgono per tutti i dispositivi; l'attivazione
 * va fatta su ciascuno. Gli invii li fa il server (vedi server/notifications.ts).
 */
import { computed, ref, watch } from 'vue'
import UiDialog from '@/core/ui/UiDialog.vue'
import UiButton from '@/core/ui/UiButton.vue'
import UiAlert from '@/core/ui/UiAlert.vue'
import UiSegmented from '@/core/ui/UiSegmented.vue'
import { toast } from '@/core/ui/toast'
import { useAuthStore } from '@/app/auth/authStore'
import { notifyDialogOpen } from './dialog'
import { DEADLINE_OFFSETS, defaultPrefs, minutesOf, WATER_INTERVALS, type NotifyPrefs } from './domain/notify'
import { currentSubscription, disablePush, enablePush, loadPrefs, PushError, pushSupport, savePrefs, sendTest, serverInfo, type ServerInfo, type Support } from './push'

const auth = useAuthStore()

const loading = ref(false)
const support = ref<Support | null>(null)
const info = ref<ServerInfo | null>(null)
const sub = ref<PushSubscription | null>(null)
const permission = ref<NotificationPermission | null>(null)
const prefs = ref<NotifyPrefs>(defaultPrefs())
const saved = ref('')
/** Le preferenze esistono nel database (altrimenti il server non invia nulla). */
const stored = ref(false)
/** Preferenze lette davvero dal database: altrimenti non si salva, per non sovrascriverle con quelle predefinite. */
const prefsLoaded = ref(false)
const busy = ref<'enable' | 'disable' | 'test' | 'save' | null>(null)
const error = ref<string | null>(null)

const dirty = computed(() => JSON.stringify(prefs.value) !== saved.value)
const canPush = computed(() => support.value?.ok === true && !!info.value?.publicKey)
const waterRangeBad = computed(() => prefs.value.water.on && minutesOf(prefs.value.water.to) <= minutesOf(prefs.value.water.from))

const message = (e: unknown) => (e instanceof PushError ? e.message : 'Qualcosa non ha funzionato. Riprova.')

async function init() {
  loading.value = true
  error.value = null
  prefsLoaded.value = false
  try {
    support.value = await pushSupport()
    permission.value = 'Notification' in window ? Notification.permission : null
    if (support.value.ok) {
      sub.value = await currentSubscription()
      info.value = await serverInfo(auth.token).catch((e: unknown) => {
        error.value = message(e)
        return null
      })
    }
    if (support.value.ok || support.value.reason !== 'no_database') {
      const loaded = await loadPrefs()
      prefs.value = loaded.prefs
      stored.value = loaded.stored
      saved.value = JSON.stringify(prefs.value)
      prefsLoaded.value = true
    }
  } catch (e) {
    error.value = message(e)
  } finally {
    loading.value = false
  }
}
watch(notifyDialogOpen, (open) => open && void init(), { immediate: true })

async function run(kind: NonNullable<typeof busy.value>, task: () => Promise<void>) {
  busy.value = kind
  error.value = null
  try {
    await task()
  } catch (e) {
    error.value = message(e)
  } finally {
    busy.value = null
    if ('Notification' in window) permission.value = Notification.permission
  }
}

const enable = () =>
  run('enable', async () => {
    sub.value = await enablePush(auth.token)
    // Prima attivazione: le preferenze predefinite vanno salvate, altrimenti il server non sa cosa inviare.
    if (prefsLoaded.value && (!stored.value || dirty.value)) await save(true)
    toast({ message: 'Notifiche attive su questo dispositivo.', tone: 'good', icon: 'bell' })
  })
const disable = () =>
  run('disable', async () => {
    await disablePush()
    sub.value = null
    toast({ message: 'Notifiche disattivate su questo dispositivo.', icon: 'bell' })
  })
const test = () =>
  run('test', async () => {
    if (!sub.value) return
    await sendTest(auth.token, sub.value)
    toast({ message: 'Prova inviata: dovrebbe arrivare tra pochi secondi.', tone: 'good', icon: 'bell' })
  })

async function save(quiet = false) {
  const doSave = async () => {
    prefs.value = await savePrefs(prefs.value)
    stored.value = true
    saved.value = JSON.stringify(prefs.value)
    if (!quiet) toast({ message: 'Preferenze salvate.', tone: 'good', icon: 'check' })
  }
  if (quiet) return doSave()
  return run('save', doSave)
}

const intervalOptions = WATER_INTERVALS.map((m) => ({ value: String(m), label: m % 60 ? `${Math.floor(m / 60)} h ${m % 60}` : `${m / 60} h` }))
const interval = computed({
  get: () => String(prefs.value.water.everyMinutes),
  set: (v: string) => (prefs.value.water.everyMinutes = Number(v)),
})
const offsetLabel = (d: number) => (d === 0 ? 'Il giorno stesso' : d === 1 ? '1 giorno prima' : `${d} giorni prima`)
function toggleOffset(d: number) {
  const list = prefs.value.deadlines.daysBefore
  prefs.value.deadlines.daysBefore = list.includes(d) ? list.filter((x) => x !== d) : [...list, d].sort((a, b) => b - a)
}

const status = computed(() => {
  if (sub.value) return { tone: 'on', text: 'Attive su questo dispositivo' }
  if (permission.value === 'denied') return { tone: 'off', text: 'Bloccate dal browser per questo sito' }
  return { tone: 'off', text: 'Non attive su questo dispositivo' }
})
</script>

<template>
  <UiDialog :open="notifyDialogOpen" title="Notifiche" :width="580" :guard="dirty" @close="notifyDialogOpen = false">
    <p class="nt__intro">Promemoria per bere, per i task di oggi e per le scadenze, anche ad app chiusa. Le preferenze valgono su tutti i tuoi dispositivi.</p>

    <div v-if="loading" class="nt__loading muted small" role="status">Caricamento…</div>
    <template v-else>
      <UiAlert v-if="support && !support.ok" tone="info">{{ support.message }}</UiAlert>
      <UiAlert v-else-if="info && !info.publicKey" tone="warning" title="Server non configurato">
        Mancano le chiavi <code>VAPID_PUBLIC_KEY</code> e <code>VAPID_PRIVATE_KEY</code> sul server: generale con <code>npm run push:keys</code> (vedi il README).
      </UiAlert>
      <UiAlert v-else-if="info && !info.scheduled" tone="warning" title="Invii programmati spenti">
        Manca <code>CRON_SECRET</code> sul server: la notifica di prova funziona, i promemoria a orario no.
      </UiAlert>
      <UiAlert v-if="error" tone="critical">{{ error }}</UiAlert>

      <section v-if="canPush" class="nt__device">
        <span class="nt__dot" :class="`nt__dot--${status.tone}`" aria-hidden="true" />
        <span class="nt__status">{{ status.text }}</span>
        <span class="spacer" />
        <template v-if="sub">
          <UiButton size="sm" icon="bell" :loading="busy === 'test'" :disabled="!!busy" @click="test">Invia una prova</UiButton>
          <UiButton size="sm" variant="ghost" :loading="busy === 'disable'" :disabled="!!busy" @click="disable">Disattiva</UiButton>
        </template>
        <UiButton v-else size="sm" variant="primary" icon="bell" :loading="busy === 'enable'" :disabled="!!busy || permission === 'denied'" @click="enable">Attiva qui</UiButton>
      </section>

      <div v-if="support?.ok || support?.reason === 'ios_install'" class="nt__groups">
        <fieldset class="nt__group" :class="{ 'nt__group--off': !prefs.water.on }">
          <legend class="nt__head">
            <label class="nt__switch">
              <input v-model="prefs.water.on" type="checkbox" role="switch" />
              <span class="nt__track" aria-hidden="true" />
              <span class="nt__title">💧 Bere acqua</span>
            </label>
          </legend>
          <div v-if="prefs.water.on" class="nt__fields">
            <label class="nt__field">
              <span class="nt__label">Dalle</span>
              <input v-model="prefs.water.from" type="time" class="input" required />
            </label>
            <label class="nt__field">
              <span class="nt__label">Alle</span>
              <input v-model="prefs.water.to" type="time" class="input" required />
            </label>
            <label class="nt__field">
              <span class="nt__label">Obiettivo</span>
              <span class="nt__inline">
                <input v-model.number="prefs.water.target" type="number" min="1" max="30" class="input nt__num" />
                <span class="small secondary">bicchieri</span>
              </span>
            </label>
            <div class="nt__field nt__field--wide">
              <span class="nt__label">Ogni</span>
              <UiSegmented v-model="interval" :options="intervalOptions" label="Intervallo tra i promemoria" />
            </div>
            <p v-if="waterRangeBad" class="nt__bad small" role="alert">L’ora di fine deve venire dopo quella di inizio.</p>
            <p class="nt__hint small muted">Si ferma da solo quando nella Giornata segni l’obiettivo raggiunto.</p>
          </div>
        </fieldset>

        <fieldset class="nt__group" :class="{ 'nt__group--off': !prefs.tasks.on }">
          <legend class="nt__head">
            <label class="nt__switch">
              <input v-model="prefs.tasks.on" type="checkbox" role="switch" />
              <span class="nt__track" aria-hidden="true" />
              <span class="nt__title">📋 Task di oggi</span>
            </label>
          </legend>
          <div v-if="prefs.tasks.on" class="nt__fields">
            <label class="nt__field">
              <span class="nt__label">Alle</span>
              <input v-model="prefs.tasks.at" type="time" class="input" required />
            </label>
            <p class="nt__hint small muted">Un riepilogo al giorno: task da fare oggi, quelli in ritardo ed eventi in corso.</p>
          </div>
        </fieldset>

        <fieldset class="nt__group" :class="{ 'nt__group--off': !prefs.deadlines.on }">
          <legend class="nt__head">
            <label class="nt__switch">
              <input v-model="prefs.deadlines.on" type="checkbox" role="switch" />
              <span class="nt__track" aria-hidden="true" />
              <span class="nt__title">⏰ Scadenze</span>
            </label>
          </legend>
          <div v-if="prefs.deadlines.on" class="nt__fields">
            <label class="nt__field">
              <span class="nt__label">Alle</span>
              <input v-model="prefs.deadlines.at" type="time" class="input" required />
            </label>
            <div class="nt__field nt__field--wide">
              <span class="nt__label">Obiettivi e tappe con una data</span>
              <div class="nt__chips" role="group" aria-label="Quando avvisare per obiettivi e tappe">
                <button
                  v-for="d in [...DEADLINE_OFFSETS].reverse()"
                  :key="d"
                  type="button"
                  class="nt__chip"
                  :class="{ 'nt__chip--on': prefs.deadlines.daysBefore.includes(d) }"
                  :aria-pressed="prefs.deadlines.daysBefore.includes(d)"
                  @click="toggleOffset(d)"
                >
                  {{ offsetLabel(d) }}
                </button>
              </div>
            </div>
            <p class="nt__hint small muted">Gli impegni con un preavviso avvisano il primo giorno del preavviso e il giorno prima.</p>
          </div>
        </fieldset>
      </div>
    </template>

    <template #footer>
      <UiButton variant="ghost" @click="notifyDialogOpen = false">Chiudi</UiButton>
      <UiButton variant="primary" :loading="busy === 'save'" :disabled="loading || !prefsLoaded || !dirty || waterRangeBad || !!busy || (support?.ok === false && support.reason !== 'ios_install')" @click="save()">Salva</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.nt__intro { color: var(--text-secondary); font-size: 0.9rem; margin-bottom: var(--space-4); }
.nt__loading { padding: var(--space-4) 0; }
.nt__device {
  display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap;
  padding: 12px 14px; margin: var(--space-3) 0; border-radius: var(--radius); background: var(--surface-2);
}
.nt__dot { width: 10px; height: 10px; border-radius: 50%; flex-shrink: 0; }
.nt__dot--on { background: var(--positive); box-shadow: 0 0 0 4px color-mix(in srgb, var(--positive) 20%, transparent); }
.nt__dot--off { background: var(--text-muted); }
.nt__status { font-weight: 500; }

.nt__groups { display: flex; flex-direction: column; gap: var(--space-3); margin-top: var(--space-3); }
.nt__group { border: 1px solid var(--border); border-radius: var(--radius); padding: 12px 14px 14px; margin: 0; min-width: 0; }
.nt__group--off { background: transparent; }
.nt__head { padding: 0; float: left; width: 100%; }
.nt__head + * { clear: both; }

.nt__switch { display: flex; align-items: center; gap: 12px; cursor: pointer; user-select: none; }
.nt__switch input { position: absolute; opacity: 0; width: 1px; height: 1px; }
.nt__track {
  position: relative; width: 38px; height: 22px; border-radius: 999px; flex-shrink: 0;
  background: var(--border-strong); transition: background var(--dur-fast) ease;
}
.nt__track::after {
  content: ''; position: absolute; top: 3px; left: 3px; width: 16px; height: 16px; border-radius: 50%;
  background: var(--surface); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2); transition: transform 0.2s var(--ease-spring);
}
.nt__switch input:checked + .nt__track { background: var(--ink); }
.nt__switch input:checked + .nt__track::after { transform: translateX(16px); }
.nt__switch input:focus-visible + .nt__track { outline: 2px solid var(--accent); outline-offset: 2px; }
.nt__title { font-weight: 600; }

.nt__fields { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-3); margin-top: var(--space-3); }
@media (max-width: 520px) { .nt__fields { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.nt__field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.nt__field--wide, .nt__hint, .nt__bad { grid-column: 1 / -1; }
.nt__label { font-size: 0.8rem; color: var(--text-secondary); }
.nt__inline { display: flex; align-items: center; gap: 8px; }
.nt__num { width: 72px; }
.nt__hint, .nt__bad { margin: 0; }
.nt__bad { color: var(--negative); }

.nt__chips { display: flex; flex-wrap: wrap; gap: 6px; }
.nt__chip {
  padding: 6px 12px; border-radius: 999px; border: 1px solid var(--border-strong); background: var(--surface);
  font-size: 0.82rem; cursor: pointer; transition: background var(--dur-fast) ease, border-color var(--dur-fast) ease;
}
.nt__chip:hover { border-color: var(--ink); }
.nt__chip--on { background: var(--ink); border-color: var(--ink); color: var(--brand); }
</style>
