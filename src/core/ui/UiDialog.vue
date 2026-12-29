<script setup lang="ts">
/**
 * Finestra modale accessibile basata su <dialog> (focus trap ed Esc nativi).
 * Su mobile è un pannello che sale dal basso e si chiude anche trascinandolo giù dalla maniglia
 * o dal titolo. Chiudendosi esce con una breve animazione (subito, con il movimento ridotto).
 *
 * Con `guard` (finestre con un modulo da compilare): se si è scritto qualcosa, chiudendo dallo sfondo,
 * con Esc, con la X o trascinando giù si chiede prima conferma, così un tocco sbagliato non fa perdere
 * il lavoro. I pulsanti della pagina («Salva», «Annulla») chiudono senza chiedere.
 */
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import UiButton from './UiButton.vue'
import { confirmDialog } from './confirm'
import { createSwipeTracker, rubberBand, type SwipeTracker } from '../gestures/swipeTracker'
import { prefersReducedMotion, release } from '../gestures/motion'

const props = defineProps<{ open: boolean; title: string; width?: number; guard?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const el = ref<HTMLDialogElement | null>(null)

// ---- Modifiche non salvate ------------------------------------------------------------
let dirty = false
watch(
  () => props.open,
  (open) => open && (dirty = false),
)
/** Testo scritto o scelta cambiata in un campo (le caselle di ricerca non contano). */
function onEdit(e: Event) {
  if (!props.guard) return
  const t = e.target as HTMLInputElement | null
  if (!t || t.type === 'search' || t.closest?.('[data-no-dirty]')) return
  dirty = true
}
/** Il modulo è stato salvato ma la finestra resta aperta (es. «Salva e aggiungi altra»). */
function markClean() {
  dirty = false
}
defineExpose({ markClean })

/** Chiusura chiesta da chi usa la finestra: con modifiche non salvate si conferma prima. */
async function requestClose(): Promise<void> {
  if (props.guard && dirty) {
    const ok = await confirmDialog({
      title: 'Chiudere senza salvare?',
      message: 'Quello che hai scritto in questa finestra andrà perso.',
      confirmLabel: 'Chiudi senza salvare',
      cancelLabel: 'Continua a modificare',
    })
    if (!ok) return
  }
  emit('close')
}

/** Stesso punto di passaggio del layout mobile dell'app (App.vue). */
const isSheet = () => typeof matchMedia === 'function' && matchMedia('(max-width: 640px)').matches
const OUT = 'dlg-out'
const EASE_IN = 'cubic-bezier(0.4, 0, 1, 1)'

// ---- Apertura e chiusura ------------------------------------------------------------
let closing: Animation | null = null
/** Già portato fuori dallo schermo con il dito: si chiude senza altre animazioni. */
let dismissed = false

function stopOut(d: HTMLDialogElement) {
  for (const a of d.getAnimations()) if (a.id === OUT) a.cancel()
  closing = null
}
function finishClose(d: HTMLDialogElement) {
  if (d.open) d.close()
  stopOut(d)
  d.style.transform = ''
}
function closeAnimated(d: HTMLDialogElement) {
  if (dismissed || prefersReducedMotion()) {
    dismissed = false
    return finishClose(d)
  }
  const sheet = isSheet()
  const from = d.style.transform || 'none'
  d.style.transform = ''
  const duration = sheet ? 240 : 150
  const frames = sheet
    ? [{ transform: from }, { transform: 'translateY(100%)' }]
    : [{ opacity: 1, transform: from }, { opacity: 0, transform: 'translateY(8px) scale(0.98)' }]
  const anim = d.animate(frames, { id: OUT, duration, easing: EASE_IN, fill: 'forwards' })
  try {
    d.animate([{ opacity: 1 }, { opacity: 0 }], { id: OUT, duration, fill: 'forwards', pseudoElement: '::backdrop' })
  } catch {
    /* animazione dello sfondo non supportata: sparisce alla chiusura */
  }
  closing = anim
  anim.onfinish = () => {
    if (closing === anim && !props.open) finishClose(d)
  }
}

watch(
  () => [props.open, el.value] as const,
  ([open, d]) => {
    if (!d) return
    if (open) {
      // Riaperta mentre stava uscendo: torna com'era.
      if (closing) stopOut(d)
      if (!d.open) d.showModal()
    } else if (d.open && !closing) closeAnimated(d)
  },
  { immediate: true },
)
onBeforeUnmount(() => el.value?.open && el.value.close())

/**
 * Esc con un pannello aperto dentro la finestra (calendario, colori, elenco):
 * chiude solo il pannello. Il controllo avviene in fase di cattura, prima che il pannello sparisca.
 */
let keepOpen = false
function onKeydownCapture(e: KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'Enter' || e.key.toLowerCase() === 's')) return submitShortcut(e)
  if (e.key !== 'Escape') return
  keepOpen = !!el.value?.querySelector('[data-reka-popper-content-wrapper], .cb__pop, .ms__pop, .ds__pop, .ctxm')
}
/**
 * Ctrl+Invio o Ctrl+S (⌘ sul Mac): salva il modulo della finestra, come il suo pulsante principale.
 * Senza un modulo Ctrl+S non fa nulla (invece di salvare la pagina web).
 */
function submitShortcut(e: KeyboardEvent) {
  const form = el.value?.querySelector<HTMLFormElement>('form[id]')
  if (form) {
    e.preventDefault()
    e.stopPropagation()
    form.requestSubmit()
  } else if (e.key.toLowerCase() === 's') e.preventDefault()
}
function onCancel() {
  if (keepOpen) {
    keepOpen = false
    return
  }
  void requestClose()
}

/** Chiusura cliccando sullo sfondo. */
function onClick(e: MouseEvent) {
  if (e.target === el.value) void requestClose()
}

// ---- Pannello dal basso: trascinamento verso il basso per chiudere ------------------
let drag: { id: number; tracker: SwipeTracker } | null = null

function onGrabDown(e: PointerEvent) {
  if (e.pointerType === 'mouse' || !isSheet() || drag) return
  // Il pulsante di chiusura resta un pulsante.
  if ((e.target as Element).closest('button, a, input, select, textarea')) return
  drag = { id: e.pointerId, tracker: createSwipeTracker({ x: e.clientX, y: e.clientY, t: e.timeStamp }) }
  ;(e.currentTarget as Element).setPointerCapture?.(e.pointerId)
}
function onGrabMove(e: PointerEvent) {
  const d = el.value
  if (!drag || e.pointerId !== drag.id || !d) return
  const axis = drag.tracker.move({ x: e.clientX, y: e.clientY, t: e.timeStamp })
  if (axis !== 'y') return
  const dy = drag.tracker.dy
  // Verso l'alto solo un accenno di resistenza: il pannello è già aperto del tutto.
  d.style.transform = `translateY(${dy > 0 ? dy : rubberBand(dy, 14)}px)`
}
function onGrabEnd(e: PointerEvent) {
  const d = el.value
  if (!drag || e.pointerId !== drag.id) return
  const t = drag.tracker
  drag = null
  if (!d || t.axis !== 'y') return
  if (e.type === 'pointerup' && t.commits(Math.min(140, d.offsetHeight * 0.3), 1, 'y')) dismiss(d)
  else void release(d)
}
function dismiss(d: HTMLDialogElement) {
  const from = d.style.transform || 'none'
  d.style.transform = ''
  const anim = d.animate([{ transform: from }, { transform: 'translateY(100%)' }], { id: OUT, duration: 200, easing: EASE_IN, fill: 'forwards' })
  closing = anim
  anim.onfinish = async () => {
    if (closing !== anim) return
    closing = null
    dismissed = true
    await requestClose()
    await nextTick()
    // La pagina ha tenuto aperta la finestra (es. un salvataggio in corso, o si è scelto di
    // continuare a modificare): il pannello risale.
    if (props.open && d.open) {
      dismissed = false
      stopOut(d)
      d.style.transform = 'translateY(100%)'
      void release(d)
    }
  }
}
</script>

<template>
  <dialog
    ref="el"
    class="dlg"
    :style="{ '--dlg-w': `${width ?? 520}px` }"
    :aria-label="title"
    @cancel.prevent="onCancel"
    @keydown.capture="onKeydownCapture"
    @click="onClick"
    @input="onEdit"
    @change="onEdit"
  >
    <div class="dlg__box">
      <div class="dlg__top" @pointerdown="onGrabDown" @pointermove="onGrabMove" @pointerup="onGrabEnd" @pointercancel="onGrabEnd">
        <span class="dlg__grab" aria-hidden="true" />
        <header class="dlg__head">
          <h2>{{ title }}</h2>
          <UiButton variant="ghost" size="sm" icon="close" aria-label="Chiudi" @click="requestClose" />
        </header>
      </div>
      <div class="dlg__body"><slot /></div>
      <footer v-if="$slots.footer" class="dlg__foot"><slot name="footer" /></footer>
    </div>
  </dialog>
</template>

<style scoped>
.dlg {
  border: 0;
  padding: 0;
  border-radius: var(--radius-lg);
  width: min(var(--dlg-w), calc(100vw - 24px));
  max-height: calc(100dvh - 24px);
  background: var(--surface);
  color: var(--text-primary);
  box-shadow: var(--shadow-pop);
}
.dlg::backdrop { background: rgba(23, 34, 32, 0.38); backdrop-filter: blur(3px); }
.dlg[open] { animation: dlg-in 0.32s var(--ease-spring); }
.dlg[open]::backdrop { animation: dlg-fade 0.22s ease-out; }
@keyframes dlg-in { from { opacity: 0; transform: translateY(14px) scale(0.97); } }
@keyframes dlg-fade { from { opacity: 0; } }
.dlg__box { display: flex; flex-direction: column; max-height: calc(100dvh - 24px); }
.dlg__grab { display: none; }
.dlg__head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 20px 22px 8px; }
.dlg__head h2 { font-size: 1.25rem; }
.dlg__body { padding: 8px 22px 16px; overflow-y: auto; overscroll-behavior: contain; }
.dlg__foot { display: flex; justify-content: flex-end; gap: 8px; padding: 14px 22px 20px; border-top: 1px solid var(--border); flex-wrap: wrap; }

/* Mobile: pannello a tutta larghezza agganciato al fondo, con la maniglia per trascinarlo giù. */
@media (max-width: 640px) {
  .dlg {
    width: 100%;
    max-width: 100%;
    margin: auto 0 0;
    border-radius: 28px 28px 0 0;
    max-height: calc(100dvh - env(safe-area-inset-top) - 12px);
    box-shadow: 0 -8px 40px rgba(23, 34, 32, 0.18);
  }
  .dlg[open] { animation: dlg-sheet-in 0.42s cubic-bezier(0.32, 0.72, 0, 1); }
  .dlg__box { max-height: calc(100dvh - env(safe-area-inset-top) - 12px); padding-bottom: env(safe-area-inset-bottom); }
  .dlg__top { touch-action: none; }
  .dlg__grab { display: block; width: 38px; height: 5px; margin: 8px auto 0; border-radius: 999px; background: var(--border-strong); }
  .dlg__head { padding: 10px 18px 6px; }
  .dlg__body { padding: 8px 18px 16px; }
  .dlg__foot { padding: 12px 18px 16px; }
}
@keyframes dlg-sheet-in { from { transform: translateY(100%); } }
</style>
