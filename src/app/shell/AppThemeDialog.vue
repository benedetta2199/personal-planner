<script setup lang="ts">
/**
 * «Colori dell'app»: scelta della palette, applicata subito (si vede l'effetto dietro la finestra)
 * e ricordata su questo dispositivo. Si apre dalla barra laterale e dal menu «Altro» su mobile.
 */
import UiDialog from '@/core/ui/UiDialog.vue'
import UiButton from '@/core/ui/UiButton.vue'
import UiIcon from '@/core/ui/UiIcon.vue'
import { THEMES, DEFAULT_THEME } from '@/core/theme/themes'
import { setTheme, themeId, themePickerOpen } from '@/core/theme/theme'
</script>

<template>
  <UiDialog :open="themePickerOpen" title="Colori dell'app" :width="600" @close="themePickerOpen = false">
    <p class="tp__intro">Scegli una palette: si applica subito a tutte le pagine e resta su questo dispositivo.</p>
    <fieldset class="tp">
      <legend class="sr-only">Palette dei colori</legend>
      <label v-for="t in THEMES" :key="t.id" class="tp__opt" :class="{ 'tp__opt--on': themeId === t.id }">
        <input type="radio" name="app-theme" class="sr-only" :value="t.id" :checked="themeId === t.id" @change="setTheme(t.id)" />
        <!-- Anteprima: una pagina in miniatura con i colori della palette. -->
        <span class="tp__preview" :style="{ background: t.preview.page }" aria-hidden="true">
          <span class="tp__mini">
            <span class="tp__hero" :style="{ background: t.preview.brand }" />
            <span class="tp__bars">
              <i v-for="(c, i) in t.swatches" :key="c" :style="{ background: c, height: `${[70, 45, 85, 55, 35][i]}%` }" />
            </span>
            <span class="tp__btn" :style="{ background: t.preview.ink }" />
          </span>
        </span>
        <span class="tp__body">
          <span class="tp__name">
            {{ t.label }}
            <span v-if="t.id === DEFAULT_THEME" class="tp__std">standard</span>
          </span>
          <span class="tp__swatches" aria-hidden="true">
            <i v-for="c in t.swatches" :key="c" :style="{ background: c }" />
          </span>
          <span class="tp__desc">{{ t.description }}</span>
        </span>
        <span class="tp__check" aria-hidden="true"><UiIcon name="check" :size="14" /></span>
      </label>
    </fieldset>
    <template #footer>
      <UiButton variant="primary" @click="themePickerOpen = false">Fatto</UiButton>
    </template>
  </UiDialog>
</template>

<style scoped>
.tp__intro { color: var(--text-secondary); font-size: 0.9rem; margin-bottom: var(--space-4); }
.tp { border: 0; margin: 0; padding: 0; min-width: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-3); }

.tp__opt {
  position: relative; display: flex; flex-direction: column; gap: 12px; padding: 10px 10px 14px;
  border-radius: var(--radius); border: 1.5px solid var(--border); background: var(--surface); cursor: pointer;
  transition: border-color var(--dur-fast) ease, box-shadow var(--dur) var(--ease-out), transform 0.2s var(--ease-spring);
}
.tp__opt:hover { border-color: var(--border-strong); transform: translateY(-2px); box-shadow: 0 10px 24px rgba(23, 34, 32, 0.08); }
.tp__opt:active { transform: scale(0.98); }
.tp__opt--on, .tp__opt--on:hover { border-color: var(--ink); box-shadow: 0 0 0 3px color-mix(in srgb, var(--ink) 16%, transparent); }
.tp__opt:has(input:focus-visible) { outline: 2px solid var(--accent); outline-offset: 2px; }

.tp__preview { display: block; padding: 10px; border-radius: 12px; }
.tp__mini { display: flex; flex-direction: column; gap: 7px; padding: 8px; border-radius: 9px; background: #fff; box-shadow: 0 1px 2px rgba(23, 34, 32, 0.06); }
.tp__hero { height: 16px; border-radius: 6px; }
.tp__bars { display: flex; align-items: flex-end; gap: 5px; height: 34px; }
.tp__bars i { flex: 1; border-radius: 4px 4px 2px 2px; }
.tp__btn { align-self: flex-end; width: 44px; height: 12px; border-radius: 999px; }

.tp__body { display: flex; flex-direction: column; gap: 6px; padding: 0 4px; }
.tp__name { display: flex; align-items: center; gap: 8px; font-weight: 600; }
.tp__std { padding: 1px 8px; border-radius: 999px; background: var(--surface-2); color: var(--text-muted); font-size: 0.7rem; font-weight: 500; }
.tp__swatches { display: flex; }
.tp__swatches i { width: 20px; height: 20px; border-radius: 50%; border: 2px solid var(--surface); margin-left: -5px; }
.tp__swatches i:first-child { margin-left: 0; }
.tp__desc { color: var(--text-muted); font-size: 0.8rem; line-height: 1.35; }

.tp__check {
  position: absolute; top: 16px; right: 16px; width: 24px; height: 24px; border-radius: 50%; display: grid; place-items: center;
  background: var(--ink); color: var(--brand); opacity: 0; transform: scale(0.5);
  transition: opacity var(--dur-fast) ease, transform 0.3s var(--ease-spring);
}
.tp__opt--on .tp__check { opacity: 1; transform: none; }

@media (max-width: 420px) {
  .tp { grid-template-columns: minmax(0, 1fr); }
  .tp__opt { flex-direction: row; align-items: center; }
  .tp__preview { width: 112px; flex: none; padding: 8px; }
  .tp__check { top: 10px; right: 10px; }
}
</style>
