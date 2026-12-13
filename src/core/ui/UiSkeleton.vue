<script setup lang="ts">
/**
 * Segnaposto di caricamento: la forma del contenuto che sta arrivando, al posto di uno stato vuoto
 * (che sarebbe falso) o di uno spinner. Le forme usano la classe globale `.sk` (base.css).
 *  - `lines`: righe di testo (dentro un pannello o una scheda);
 *  - `list`: righe con icona tonda, come un elenco di voci;
 *  - `page`: una pagina intera (riquadri dei numeri e un pannello con elenco).
 */
withDefaults(defineProps<{ variant?: 'lines' | 'list' | 'page'; count?: number; label?: string }>(), {
  variant: 'lines',
  count: 3,
  label: 'Caricamento…',
})

/** Larghezze diverse riga per riga, così lo scheletro somiglia a un testo vero. */
const WIDTHS = ['92%', '74%', '84%', '58%', '68%']
const w = (i: number) => WIDTHS[i % WIDTHS.length]
</script>

<template>
  <div class="skel" :class="`skel--${variant}`" role="status" aria-busy="true" :aria-label="label">
    <template v-if="variant === 'page'">
      <div class="skel__kpis" aria-hidden="true">
        <div v-for="i in 3" :key="i" class="skel__card">
          <span class="sk skel__chip" />
          <span class="sk skel__small" :style="{ width: w(i + 2) }" />
          <span class="sk skel__big" :style="{ width: w(i) }" />
        </div>
      </div>
      <div class="skel__panel" aria-hidden="true">
        <span class="sk skel__title" />
        <div v-for="i in count + 2" :key="i" class="skel__row">
          <span class="sk skel__dot" />
          <span class="skel__text">
            <span class="sk skel__line" :style="{ width: w(i) }" />
            <span class="sk skel__small" :style="{ width: w(i + 3) }" />
          </span>
          <span class="sk skel__amount" />
        </div>
      </div>
    </template>
    <template v-else-if="variant === 'list'">
      <div v-for="i in count" :key="i" class="skel__row" aria-hidden="true">
        <span class="sk skel__dot" />
        <span class="skel__text">
          <span class="sk skel__line" :style="{ width: w(i) }" />
          <span class="sk skel__small" :style="{ width: w(i + 3) }" />
        </span>
      </div>
    </template>
    <template v-else>
      <span v-for="i in count" :key="i" class="sk skel__line" :style="{ width: w(i - 1) }" aria-hidden="true" />
    </template>
  </div>
</template>

<style scoped>
.skel { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.skel--list { gap: 14px; }
.skel--page { gap: var(--space-4); }

.skel__kpis { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-4); }
.skel__card, .skel__panel { background: var(--surface); border-radius: var(--radius-lg); padding: 22px 24px; display: flex; flex-direction: column; gap: 12px; }
.skel__panel { gap: 16px; }

.skel__chip { width: 40px; height: 40px; border-radius: 50%; }
.skel__title { width: 34%; height: 18px; border-radius: 8px; margin-bottom: 4px; }
.skel__line { height: 13px; }
.skel__small { height: 10px; }
.skel__big { height: 30px; border-radius: 10px; }
.skel__row { display: flex; align-items: center; gap: 12px; }
.skel__dot { width: 36px; height: 36px; border-radius: 12px; flex: none; }
.skel__text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 7px; }
.skel__amount { width: 64px; height: 14px; flex: none; }

@media (max-width: 600px) {
  .skel__kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-2); }
  .skel__kpis > :nth-child(3) { display: none; }
  .skel__card, .skel__panel { padding: 16px; border-radius: 22px; }
}
</style>
