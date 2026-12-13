<script setup lang="ts">
/** Notifiche di toast(); va montato una volta in App.vue. Con il puntatore o il focus sopra, il tempo si ferma. */
import { onBeforeUnmount, watch } from 'vue'
import UiIcon from './UiIcon.vue'
import type { IconName } from './icons'
import { dismissToast, runToastAction, toasts, type Toast } from './toast'

const ICONS: Record<NonNullable<Toast['tone']>, IconName> = { info: 'info', good: 'checkCircle', warning: 'alert' }

interface Timer { left: number; started: number; handle?: ReturnType<typeof setTimeout> }
const timers = new Map<number, Timer>()
let paused = false

function schedule(id: number) {
  const t = timers.get(id)
  if (!t) return
  clearTimeout(t.handle)
  t.started = Date.now()
  t.handle = setTimeout(() => dismissToast(id), t.left)
}
watch(
  toasts,
  (list) => {
    for (const t of list) {
      if (timers.has(t.id)) continue
      timers.set(t.id, { left: t.duration, started: Date.now() })
      if (!paused) schedule(t.id)
    }
    for (const [id, t] of timers) {
      if (list.some((x) => x.id === id)) continue
      clearTimeout(t.handle)
      timers.delete(id)
    }
  },
  { immediate: true },
)
function pause() {
  if (paused) return
  paused = true
  for (const t of timers.values()) {
    clearTimeout(t.handle)
    t.left -= Date.now() - t.started
  }
}
function resume() {
  if (!paused) return
  paused = false
  // Un attimo per leggere anche dopo aver tolto il puntatore.
  for (const [id, t] of timers) {
    t.left = Math.max(t.left, 1500)
    schedule(id)
  }
}
onBeforeUnmount(() => timers.forEach((t) => clearTimeout(t.handle)))
</script>

<template>
  <div class="toasts" role="status" aria-live="polite" @pointerenter="pause" @pointerleave="resume" @focusin="pause" @focusout="resume">
    <TransitionGroup name="toast">
      <div v-for="t in toasts" :key="t.id" class="toast" :class="`toast--${t.tone ?? 'info'}`">
        <UiIcon :name="t.icon ?? ICONS[t.tone ?? 'info']" :size="18" class="toast__icon" />
        <span class="toast__msg">{{ t.message }}</span>
        <button v-if="t.action" type="button" class="toast__action" @click="runToastAction(t)">{{ t.action.label }}</button>
        <button type="button" class="toast__close" aria-label="Chiudi la notifica" title="Chiudi" @click="dismissToast(t.id)">
          <UiIcon name="close" :size="15" />
        </button>
      </div>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.toasts {
  position: fixed; z-index: 70; left: 50%; bottom: 24px; translate: -50% 0;
  display: flex; flex-direction: column; align-items: center; gap: 8px;
  width: min(460px, calc(100vw - 32px)); pointer-events: none;
}
.toast {
  pointer-events: auto; display: flex; align-items: center; gap: 10px; width: 100%;
  padding: 8px 8px 8px 16px; min-height: 48px; border-radius: 16px;
  background: color-mix(in srgb, var(--text-primary) 94%, transparent); color: #fff;
  -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px);
  box-shadow: 0 12px 32px rgba(23, 34, 32, 0.24);
  font-size: 0.9rem;
}
.toast__icon { color: var(--brand); }
.toast--good .toast__icon { color: #a9d79a; }
.toast--warning .toast__icon { color: #f3c969; }
.toast__msg { flex: 1; min-width: 0; line-height: 1.35; }
.toast__action, .toast__close {
  flex: none; border: 0; background: transparent; color: inherit; font: inherit; cursor: pointer;
  transition: background var(--dur-fast) ease, transform 0.2s var(--ease-spring);
}
.toast__action { padding: 7px 12px; border-radius: 999px; color: var(--brand); font-weight: 600; }
.toast__action:hover { background: rgba(255, 255, 255, 0.12); }
.toast__close { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 50%; opacity: 0.7; }
.toast__close:hover { opacity: 1; background: rgba(255, 255, 255, 0.12); }
.toast__action:active, .toast__close:active { transform: scale(0.94); }
.toast__action:focus-visible, .toast__close:focus-visible { outline: 2px solid var(--brand); outline-offset: 1px; }

.toast-enter-active { transition: opacity 0.25s ease, transform 0.35s var(--ease-spring); }
.toast-leave-active { transition: opacity 0.18s ease, transform 0.18s ease; }
.toast-enter-from { opacity: 0; transform: translateY(16px) scale(0.96); }
.toast-leave-to { opacity: 0; transform: scale(0.96); }
.toast-move { transition: transform 0.25s var(--ease-out); }

/* Mobile: sopra la barra di navigazione */
@media (max-width: 640px) {
  .toasts { bottom: calc(var(--tabbar-top) + 4px); }
}
@media (prefers-reduced-motion: reduce) {
  .toast-enter-active, .toast-leave-active, .toast-move { transition: opacity 0.01ms; }
}
</style>
