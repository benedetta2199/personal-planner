<script setup lang="ts">
/** Elenco delle scorciatoie da tastiera attive nella pagina (tasto «?»), con i gesti dei menu contestuali. */
import { computed } from 'vue'
import UiDialog from '@/core/ui/UiDialog.vue'
import { activeShortcuts, shortcutsHelpOpen } from '@/core/ui/shortcuts'
import { displayKeys } from '@/core/ui/shortcutKeys'

const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
const close = () => (shortcutsHelpOpen.value = false)
const PAGE = 'Questa pagina'
/** Ordine dei gruppi: prima la pagina, poi le generali, poi gli spostamenti. */
const ORDER = [PAGE, 'Generali', 'Vai a']

const groups = computed(() => {
  // Ricalcolato a ogni apertura: alcune scorciatoie dipendono da cosa c'è nella pagina (es. la casella di ricerca).
  if (!shortcutsHelpOpen.value) return []
  const seen = new Set<string>()
  const map = new Map<string, { keys: string[][][]; label: string }[]>()
  for (const s of activeShortcuts.value) {
    if (s.hidden || (s.when && !s.when())) continue
    // Tasti già usati da una scorciatoia più interna: quella esterna in questa pagina non vale.
    const keys = s.keys.filter((k) => !seen.has(k))
    s.keys.forEach((k) => seen.add(k))
    if (!keys.length) continue
    const g = s.group ?? PAGE
    if (!map.has(g)) map.set(g, [])
    map.get(g)!.push({ label: s.label, keys: keys.map((k) => displayKeys(k, mac)) })
  }
  return [...map.entries()].sort(([a], [b]) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99)).map(([title, items]) => ({ title, items }))
})
</script>

<template>
  <UiDialog :open="shortcutsHelpOpen" title="Scorciatoie da tastiera" :width="560" @close="close">
    <div class="ks">
      <section v-for="g in groups" :key="g.title" class="ks__group">
        <h3 class="ks__cap">{{ g.title }}</h3>
        <dl class="ks__list">
          <div v-for="it in g.items" :key="it.label" class="ks__row">
            <dt class="ks__keys">
              <template v-for="(combo, ci) in it.keys" :key="ci">
                <span v-if="ci" class="ks__or">o</span>
                <template v-for="(step, si) in combo" :key="si">
                  <span v-if="si" class="ks__then">poi</span>
                  <kbd v-for="k in step" :key="k">{{ k }}</kbd>
                </template>
              </template>
            </dt>
            <dd>{{ it.label }}</dd>
          </div>
        </dl>
      </section>
      <section class="ks__group">
        <h3 class="ks__cap">Menu delle azioni</h3>
        <dl class="ks__list">
          <div class="ks__row"><dt class="ks__keys"><kbd>Tasto destro</kbd></dt><dd>Azioni rapide su giorni, task, eventi, movimenti, obiettivi e abitudini</dd></div>
          <div class="ks__row"><dt class="ks__keys"><kbd>{{ mac ? '⇧' : 'Maiusc' }}</kbd><kbd>F10</kbd></dt><dd>Lo stesso menu per l'elemento con il focus</dd></div>
          <div class="ks__row"><dt class="ks__keys"><kbd>{{ mac ? '⇧' : 'Maiusc' }}</kbd><kbd>Tasto destro</kbd></dt><dd>Il menu del browser (copia, apri in una nuova scheda…)</dd></div>
          <div class="ks__row"><dt class="ks__keys"><kbd>{{ mac ? '⌘' : 'Ctrl' }}</kbd><kbd>Invio</kbd></dt><dd>Nelle finestre con un modulo: salva (anche {{ mac ? '⌘' : 'Ctrl' }} S)</dd></div>
        </dl>
        <p class="muted small ks__touch">Sul telefono: tieni premuto un elemento per aprire lo stesso menu.</p>
      </section>
    </div>
  </UiDialog>
</template>

<style scoped>
.ks { display: flex; flex-direction: column; gap: 18px; }
.ks__cap { font-size: 0.7rem; font-weight: 650; letter-spacing: 0.08em; text-transform: uppercase; color: var(--text-muted); margin: 0 0 6px; }
.ks__list { margin: 0; display: flex; flex-direction: column; }
.ks__row { display: grid; grid-template-columns: minmax(150px, auto) 1fr; gap: 14px; align-items: center; padding: 7px 0; border-bottom: 1px solid var(--border); }
.ks__row:last-child { border-bottom: 0; }
.ks__row dd { margin: 0; font-size: 0.9rem; }
.ks__keys { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; }
.ks__keys kbd {
  min-width: 24px; padding: 2px 7px; border-radius: 7px; border: 1px solid var(--border-strong); border-bottom-width: 2px;
  background: var(--surface-2); font: inherit; font-size: 0.78rem; font-weight: 600; text-align: center; white-space: nowrap;
}
.ks__or, .ks__then { font-size: 0.75rem; color: var(--text-muted); }
.ks__touch { margin: 8px 0 0; }
@media (max-width: 520px) { .ks__row { grid-template-columns: 1fr; gap: 4px; } }
</style>
