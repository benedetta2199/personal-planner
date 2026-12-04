<script setup lang="ts">
/** Pannello di una sezione della pagina del giorno: titolo con emoji, segno «compilato» e azioni. */
defineProps<{ emoji: string; title: string; filled?: boolean; summary?: string }>()
</script>

<template>
  <section class="panel ds">
    <div class="panel__head ds__head">
      <h2 class="panel__title">
        {{ title }}
        <span class="ds__emoji" aria-hidden="true">{{ emoji }}</span>
        <span v-if="filled" class="ds__dot" title="Compilato" aria-label="compilato" />
      </h2>
      <span v-if="summary" class="ds__summary small">{{ summary }}</span>
      <slot name="actions" />
    </div>
    <slot />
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
</style>
