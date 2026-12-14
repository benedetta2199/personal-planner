<script setup lang="ts">
/**
 * Pannello di una sezione della pagina del giorno: titolo con emoji, segno «compilato» e riepilogo.
 * Si apre e si chiude dalla sua riga (vedi composables/useDaySteps.ts): chiusa mostra solo il riepilogo; le sezioni
 * già compilate partono chiuse. Sugli schermi stretti è un passo del check-in, con «Avanti» verso la prossima da compilare.
 */
import { computed } from 'vue'
import UiIcon from '@/core/ui/UiIcon.vue'
import { useDaySteps } from '../../composables/useDaySteps'
import type { SectionId } from '../../domain/daylog'

const props = defineProps<{ section: SectionId; emoji: string; title: string; filled?: boolean; summary?: string }>()
const steps = useDaySteps()
const stepped = computed(() => !!steps?.active.value)
const isOpen = computed(() => !!steps?.isOpen(props.section))
const next = computed(() => steps?.nextOf(props.section) ?? null)
const bodyId = computed(() => `ds-body-${props.section}`)
</script>

<template>
  <!-- Fuori dalla pagina del giorno: pannello sempre aperto. -->
  <section v-if="!steps" class="panel ds">
    <div class="panel__head ds__head">
      <h2 class="panel__title">
        {{ title }}
        <span class="ds__emoji" aria-hidden="true">{{ emoji }}</span>
        <span v-if="filled" class="ds__dot" title="Compilato" aria-label="compilato" />
      </h2>
      <span v-if="summary" class="ds__summary small">{{ summary }}</span>
    </div>
    <slot />
  </section>

  <!-- Sezione apribile (un passo del check-in sugli schermi stretti). Senza .panel__title, così lo stato «compresso» dei pannelli non la tocca. -->
  <section v-else class="panel ds ds--step" :class="{ 'ds--open': isOpen, 'ds--filled': filled }">
    <h2 class="ds__h">
      <button type="button" class="ds__toggle" :aria-expanded="isOpen" :aria-controls="bodyId" @click="steps!.toggle(section)">
        <span class="ds__badge" aria-hidden="true">{{ emoji }}</span>
        <span class="ds__label">{{ title }}</span>
        <span class="ds__state">{{ summary || (filled ? 'Compilato' : 'Da compilare') }}</span>
        <UiIcon v-if="filled" name="check" :size="16" class="ds__tick" />
        <UiIcon name="chevron" :size="16" class="ds__chev" />
      </button>
    </h2>
    <div v-show="isOpen" :id="bodyId" class="ds__body">
      <slot />
      <div v-if="stepped" class="ds__foot">
        <button type="button" class="ds__next" @click="steps!.advance(section)">
          <template v-if="next">Avanti: <span aria-hidden="true">{{ next.emoji }}</span> {{ next.label }}</template>
          <template v-else>Fatto</template>
          <UiIcon :name="next ? 'chevronRight' : 'check'" :size="16" />
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.ds { padding: 18px 20px; display: flex; flex-direction: column; gap: 14px; }
.ds__head { margin-bottom: 0; }
.ds__head .panel__title { font-size: 1rem; gap: 8px; }
.ds__emoji { order: -1; font-size: 1.15rem; }
.ds__dot { width: 8px; height: 8px; border-radius: 50%; background: var(--positive); }
.ds__summary { margin-left: auto; color: var(--text-secondary); font-variant-numeric: tabular-nums; }
.ds__summary + :deep(*) { margin-left: 0; }

/* ---- Passo del check-in (schermi stretti) ---- */
.ds--step { padding: 0; gap: 0; scroll-margin-top: 80px; transition: box-shadow 0.2s ease; }
.ds--step.ds--open { box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--accent) 35%, transparent); }
.ds__h { margin: 0; font-size: 1rem; font-weight: 500; }
.ds__toggle {
  width: 100%; display: flex; align-items: center; gap: 12px; padding: 12px 16px 12px 12px; min-height: 60px;
  border: 0; border-radius: var(--radius-lg); background: none; font: inherit; color: inherit; text-align: left; cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.ds__toggle:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.ds__badge { width: 36px; height: 36px; border-radius: 50%; flex: none; display: grid; place-items: center; font-size: 1.1rem; background: var(--surface-2); }
.ds--filled .ds__badge { background: var(--positive-soft); box-shadow: inset 0 0 0 2px var(--positive); }
.ds__label { font-weight: 550; white-space: nowrap; }
.ds__state { flex: 1; min-width: 0; text-align: right; font-size: 0.82rem; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-variant-numeric: tabular-nums; }
.ds--filled .ds__state { color: var(--text-secondary); }
.ds__tick { flex: none; color: var(--positive); }
.ds__chev { flex: none; color: var(--text-muted); transition: transform 0.2s var(--ease-out); }
.ds--open .ds__chev { transform: rotate(180deg); }
.ds__body { display: flex; flex-direction: column; gap: 14px; padding: 2px 16px 16px; animation: ds-open 0.22s var(--ease-out); }
@keyframes ds-open { from { opacity: 0; transform: translateY(-4px); } }
.ds__foot { display: flex; justify-content: flex-end; margin-top: 2px; padding-top: 12px; border-top: 1px solid var(--border); }
.ds__next {
  display: inline-flex; align-items: center; gap: 6px; padding: 10px 16px; border: 0; border-radius: 999px;
  background: var(--ink); color: var(--brand); font: inherit; font-size: 0.9rem; font-weight: 600; cursor: pointer;
}
.ds__next:hover { background: var(--ink-hover); }
.ds__next:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) {
  .ds__chev { transition: none; }
  .ds__body { animation: none; }
}
</style>
