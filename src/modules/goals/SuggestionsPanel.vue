<script setup lang="ts">
/**
 * Obiettivi proposti dai movimenti delle Finanze e dalle pagine del giorno, con le revisioni a periodo chiuso.
 * Ogni proposta si attiva con un tocco, si modifica prima di attivarla o si mette in pausa per 3 mesi.
 */
import { computed } from 'vue'
import UiButton from '@/core/ui/UiButton.vue'
import UiIcon from '@/core/ui/UiIcon.vue'
import { toast } from '@/core/ui/toast'
import { formatRuleValue, ruleTitle, type AutoRule } from './autoRules'
import { useGoalsStore } from './store'
import type { Review, Suggestion } from './suggest'
import { useAutoGoals } from './useAutoGoals'

const emit = defineEmits<{ customize: [rule: AutoRule] }>()
const auto = useAutoGoals()
const store = useGoalsStore()

const result = computed(() => auto.suggestions.value)
const visible = computed(() => result.value.ready && (result.value.suggestions.length > 0 || result.value.reviews.length > 0 || result.value.notes.length > 0))

const KIND_LABEL: Partial<Record<AutoRule['kind'], string>> = {
  'save-rate': 'Risparmio',
  'category-cap': 'Limite di categoria',
  'category-count': 'Abitudine',
  'liquidity-target': 'Traguardo',
  habit: 'Benessere',
}
const goalTitle = (id: string) => store.byId(id)?.title ?? ''
const fmt = (r: Review) => {
  const rule = store.byId(r.goalId)?.auto
  return (v: number) => (rule ? formatRuleValue(rule, rule.kind === 'save-rate' ? v * 100 : v, auto.money) : String(v))
}
const REVIEW_LABEL = { tighten: 'Un passo in più', loosen: 'Soglia più raggiungibile', graduate: 'Abitudine consolidata' }

function activate(s: Suggestion) {
  const g = auto.accept(s)
  toast({ message: `Obiettivo attivato: «${g.title}»`, icon: 'target' })
}
function snooze(s: Suggestion) {
  auto.dismiss(s)
  toast({ message: 'Suggerimento in pausa per 3 mesi', icon: 'clock' })
}
function apply(r: Review) {
  const weekly = store.byId(r.goalId)?.auto?.kind === 'habit'
  auto.applyReview(r)
  toast({ message: r.action === 'graduate' ? 'Obiettivo consolidato: resta attivo in silenzio' : `Nuova soglia in vigore da ${weekly ? 'questa settimana' : 'questo mese'}`, icon: 'check' })
}
</script>

<template>
  <section v-if="visible" class="sp" aria-labelledby="sp-title">
    <header class="sp__head">
      <UiIcon name="trend" :size="18" />
      <h2 id="sp-title">Dai tuoi dati</h2>
      <span class="muted small">Finanze: ultimi 6 mesi, al massimo 3 obiettivi attivi. Benessere: ultime 4 settimane, al massimo 3.</span>
    </header>

    <ul v-if="result.reviews.length" class="sp__list" aria-label="Revisioni di fine mese">
      <li v-for="r in result.reviews" :key="r.id" class="sp__card sp__card--review">
        <div class="sp__meta small">{{ store.byId(r.goalId)?.auto?.kind === 'habit' ? 'Revisione della settimana' : 'Revisione di fine mese' }} · {{ REVIEW_LABEL[r.action] }}</div>
        <h3>{{ goalTitle(r.goalId) }}</h3>
        <p v-if="r.action !== 'graduate'" class="sp__change num">{{ fmt(r)(r.from) }} <UiIcon name="arrowRight" :size="14" /> <strong>{{ fmt(r)(r.to) }}</strong></p>
        <p class="small sp__why">{{ r.reason }}</p>
        <div class="sp__actions">
          <UiButton size="sm" variant="primary" icon="check" @click="apply(r)">{{ r.action === 'graduate' ? 'Consolida' : 'Applica' }}</UiButton>
          <UiButton size="sm" variant="ghost" @click="auto.keep(r)">Mantieni com'è</UiButton>
        </div>
      </li>
    </ul>

    <ul v-if="result.suggestions.length" class="sp__list" aria-label="Obiettivi proposti">
      <li v-for="s in result.suggestions" :key="s.id" class="sp__card">
        <div class="sp__meta small">
          <span>{{ KIND_LABEL[s.rule.kind] }}</span>
          <span v-if="s.rule.kind !== 'liquidity-target'" :title="'Quota di mesi passati in cui la soglia è stata rispettata'">· riuscita stimata {{ Math.round(s.feasibility * 100) }}%</span>
        </div>
        <h3>{{ ruleTitle(s.rule, auto.money) }}</h3>
        <ul class="sp__reasons small">
          <li v-for="(t, i) in s.reasons" :key="i">{{ t }}</li>
        </ul>
        <p v-if="s.replaces" class="sp__replace small"><UiIcon name="repeat" :size="14" /> Sostituisce «{{ goalTitle(s.replaces) }}»</p>
        <div class="sp__actions">
          <UiButton size="sm" variant="primary" icon="plus" @click="activate(s)">Attiva</UiButton>
          <UiButton size="sm" variant="ghost" icon="edit" @click="emit('customize', s.rule)">Modifica</UiButton>
          <UiButton size="sm" variant="ghost" @click="snooze(s)">Non ora</UiButton>
        </div>
      </li>
    </ul>

    <ul v-if="result.notes.length" class="sp__notes small">
      <li v-for="(t, i) in result.notes" :key="i"><UiIcon name="info" :size="14" /> {{ t }}</li>
    </ul>
  </section>
</template>

<style scoped>
.sp { background: var(--surface); border-radius: var(--radius-lg); padding: 18px 22px; display: flex; flex-direction: column; gap: 14px; }
.sp__head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; color: var(--text-secondary); }
.sp__head h2 { font-size: 1.02rem; font-weight: 600; color: var(--text-primary); margin-right: 6px; }
.sp__list { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px; }
.sp__card { display: flex; flex-direction: column; gap: 8px; padding: 14px 16px; border-radius: var(--radius); background: var(--surface-2); min-width: 0; }
.sp__card--review { border-left: 3px solid var(--accent); }
.sp__card h3 { font-size: 0.98rem; font-weight: 600; overflow-wrap: anywhere; }
.sp__meta { display: flex; gap: 4px; flex-wrap: wrap; color: var(--text-secondary); }
.sp__reasons { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 3px; color: var(--text-secondary); }
.sp__why { color: var(--text-secondary); }
.sp__change { display: flex; align-items: center; gap: 6px; }
.sp__replace { display: flex; align-items: center; gap: 6px; color: var(--text-secondary); }
.sp__actions { display: flex; gap: 6px; flex-wrap: wrap; margin-top: auto; padding-top: 4px; }
.sp__notes { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; color: var(--text-secondary); }
.sp__notes li { display: flex; gap: 6px; align-items: flex-start; }
</style>
