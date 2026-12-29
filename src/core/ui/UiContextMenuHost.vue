<script setup lang="ts">
/**
 * Il menu contestuale aperto (vedi contextMenu.ts), uno per tutta l'app. Sta nel «top layer» del browser (popover),
 * così resta sopra anche alle finestre modali; aperto da una finestra viene inserito al suo interno, dove la pagina non è inerte.
 * Frecce, Invio, Esc e il tasto indicato accanto a una voce funzionano anche se il focus è rimasto altrove.
 * Si chiude toccando fuori, scorrendo la pagina o ridimensionando la finestra.
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import UiIcon from './UiIcon.vue'
import { actionForKey, closeContextMenu, isAction, nextActionIndex, openMenu, type MenuAction } from './contextMenu'

const box = ref<HTMLElement | null>(null)
const m = computed(() => openMenu.value)
const pos = ref({ left: 0, top: 0 })
const placed = ref(false)
/** Voce evidenziata (indice in `entries`), -1 nessuna. */
const active = ref(-1)
/** Aperto con il dito: voci più alte e chiusura che non lascia passare il tocco. */
const touch = ref(false)

watch(m, async (v, old) => {
  if (old && !v) teardown()
  if (!v) return
  placed.value = false
  active.value = v.keyboard ? nextActionIndex(v.entries, -1, 1) : -1
  touch.value = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
  pos.value = { left: v.x, top: v.y }
  await nextTick()
  const el = box.value
  if (!el || openMenu.value !== v) return
  try {
    el.showPopover?.()
  } catch {
    /* già aperto, o popover non supportato: resta un elemento fisso con z-index alto */
  }
  place(el, v.x, v.y, v.align)
  // Da tastiera il focus passa al menu (per i lettori di schermo); con mouse e dito resta dov'è, i tasti funzionano comunque.
  if (v.keyboard) el.focus({ preventScroll: true })
  if (!old) setup()
})

/** Dentro lo schermo: se non c'è spazio a destra o sotto si apre dall'altra parte del punto. */
function place(el: HTMLElement, x: number, y: number, align: 'start' | 'center') {
  const pad = 8
  const { width, height } = el.getBoundingClientRect()
  const vw = window.innerWidth
  const vh = window.innerHeight
  let left = align === 'center' ? x - width / 2 : x
  let top = y
  if (left + width > vw - pad) left = align === 'center' ? vw - pad - width : x - width
  if (top + height > vh - pad) top = y - height
  pos.value = { left: Math.max(pad, Math.min(left, vw - pad - width)), top: Math.max(pad, Math.min(top, vh - pad - height)) }
  placed.value = true
}

function choose(item: MenuAction) {
  if (item.disabled) return
  closeContextMenu(!!m.value?.keyboard)
  item.run()
}

// ---- Tastiera e chiusura ----------------------------------------------------------------
function onKey(e: KeyboardEvent) {
  const v = m.value
  if (!v) return
  // Il menu ha la precedenza: niente scorciatoie della pagina né chiusura della finestra sotto (Esc).
  e.stopPropagation()
  switch (e.key) {
    case 'Escape':
      e.preventDefault()
      closeContextMenu(true)
      return
    case 'Tab':
      e.preventDefault()
      closeContextMenu(true)
      return
    case 'ArrowDown':
    case 'ArrowUp':
      e.preventDefault()
      active.value = nextActionIndex(v.entries, active.value, e.key === 'ArrowDown' ? 1 : -1)
      return
    case 'Home':
    case 'End':
      e.preventDefault()
      active.value = e.key === 'Home' ? nextActionIndex(v.entries, -1, 1) : nextActionIndex(v.entries, -1, -1)
      return
    case 'Enter':
    case ' ': {
      e.preventDefault()
      const item = v.entries[active.value]
      if (item && isAction(item)) choose(item)
      return
    }
  }
  if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return
  const item = actionForKey(v.entries, e.key)
  if (item) {
    e.preventDefault()
    choose(item)
  }
}

let swallowTap: ((e: Event) => void) | null = null
function onPointerDown(e: PointerEvent) {
  if (box.value?.contains(e.target as Node)) return
  closeContextMenu()
  // Con il dito, il tocco che chiude il menu non apre anche ciò che c'è sotto.
  if (e.pointerType !== 'mouse') {
    swallowTap = (ev: Event) => {
      ev.preventDefault()
      ev.stopPropagation()
    }
    window.addEventListener('click', swallowTap, { capture: true, once: true })
    const fn = swallowTap
    window.setTimeout(() => window.removeEventListener('click', fn, { capture: true }), 600)
  }
}
function onScroll(e: Event) {
  if (box.value?.contains(e.target as Node)) return
  closeContextMenu()
}
const onResize = () => closeContextMenu()
const onBlur = () => closeContextMenu()

function setup() {
  document.addEventListener('keydown', onKey, { capture: true })
  document.addEventListener('pointerdown', onPointerDown, { capture: true })
  window.addEventListener('scroll', onScroll, { capture: true, passive: true })
  window.addEventListener('resize', onResize)
  window.addEventListener('blur', onBlur)
}
function teardown() {
  document.removeEventListener('keydown', onKey, { capture: true })
  document.removeEventListener('pointerdown', onPointerDown, { capture: true })
  window.removeEventListener('scroll', onScroll, { capture: true })
  window.removeEventListener('resize', onResize)
  window.removeEventListener('blur', onBlur)
}
onBeforeUnmount(teardown)

// Le voci evidenziate con le frecce restano visibili anche in un menu lungo.
watch(active, async (i) => {
  await nextTick()
  box.value?.querySelector<HTMLElement>(`[data-i="${i}"]`)?.scrollIntoView({ block: 'nearest' })
})
</script>

<template>
  <Teleport :to="m?.container ?? 'body'">
    <div
      v-if="m"
      :key="m.id"
      ref="box"
      popover="manual"
      class="ctxm"
      :class="{ 'ctxm--touch': touch, 'ctxm--placed': placed }"
      role="menu"
      tabindex="-1"
      :aria-activedescendant="active >= 0 ? `ctxm-${m.id}-${active}` : undefined"
      :style="{ left: `${pos.left}px`, top: `${pos.top}px` }"
      @contextmenu.prevent
    >
      <template v-for="(e, i) in m.entries" :key="i">
        <hr v-if="'separator' in e" class="ctxm__sep" />
        <span v-else-if="'heading' in e" class="ctxm__cap" role="presentation">{{ e.heading }}</span>
        <button
          v-else
          :id="`ctxm-${m.id}-${i}`"
          type="button"
          role="menuitem"
          tabindex="-1"
          class="ctxm__item"
          :class="{ 'ctxm__item--on': active === i, 'ctxm__item--danger': e.danger }"
          :data-i="i"
          :disabled="e.disabled"
          :aria-keyshortcuts="e.key"
          @pointermove="!e.disabled && (active = i)"
          @pointerleave="active === i && (active = -1)"
          @click="choose(e)"
        >
          <span class="ctxm__ico" aria-hidden="true"><UiIcon v-if="e.icon" :name="e.icon" :size="15" /></span>
          <span class="ctxm__label">{{ e.label }}</span>
          <kbd v-if="e.key" class="ctxm__key" aria-hidden="true">{{ e.key.toUpperCase() }}</kbd>
        </button>
      </template>
    </div>
  </Teleport>
</template>

<style>
/* Non «scoped»: il menu può finire dentro una finestra modale (Teleport). Classi con prefisso univoco. */
.ctxm {
  position: fixed; inset: auto; margin: 0; z-index: 1100;
  min-width: 220px; max-width: min(320px, calc(100vw - 16px)); max-height: calc(100dvh - 16px); overflow-y: auto;
  padding: 6px; border: 1px solid var(--border); border-radius: 16px;
  background: var(--surface); color: var(--text-primary); box-shadow: var(--shadow-pop);
  display: flex; flex-direction: column; gap: 1px; outline: none;
  /* Invisibile finché non è stato misurato e messo al suo posto. */
  opacity: 0;
}
.ctxm--placed { opacity: 1; animation: ctxm-in 0.12s ease-out; }
@keyframes ctxm-in { from { opacity: 0; transform: scale(0.97); } }
.ctxm__cap {
  display: block; padding: 6px 10px 4px; font-size: 0.68rem; font-weight: 650; letter-spacing: 0.08em;
  text-transform: uppercase; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.ctxm__sep { border: 0; height: 1px; margin: 4px 8px; background: var(--border); }
.ctxm__item {
  display: flex; align-items: center; gap: 10px; width: 100%; padding: 6px 10px 6px 6px; border: 0; border-radius: 10px;
  background: none; color: inherit; font: inherit; font-size: 0.9rem; text-align: left; cursor: pointer; user-select: none;
}
.ctxm__item--on { background: var(--surface-2); }
.ctxm__item:disabled { opacity: 0.45; cursor: default; }
.ctxm__ico { width: 26px; height: 26px; flex: none; display: grid; place-items: center; border-radius: 8px; color: var(--text-secondary); }
.ctxm__item--on .ctxm__ico { background: var(--ink); color: var(--brand); }
.ctxm__label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ctxm__key {
  flex: none; min-width: 20px; padding: 1px 5px; border-radius: 6px; border: 1px solid var(--border);
  font: inherit; font-size: 0.72rem; font-weight: 600; text-align: center; color: var(--text-muted); background: var(--surface-2);
}
.ctxm__item--danger, .ctxm__item--danger .ctxm__ico { color: var(--negative); }
.ctxm__item--danger.ctxm__item--on { background: var(--critical-soft); }
.ctxm__item--danger.ctxm__item--on .ctxm__ico { background: var(--negative); color: #fff; }
/* Con il dito: voci più alte, niente tasti (non c'è una tastiera). */
.ctxm--touch { min-width: 240px; border-radius: 20px; }
.ctxm--touch .ctxm__item { padding: 10px 12px 10px 8px; font-size: 0.95rem; }
.ctxm--touch .ctxm__key { display: none; }
@media (prefers-reduced-motion: reduce) { .ctxm--placed { animation: none; } }
</style>
