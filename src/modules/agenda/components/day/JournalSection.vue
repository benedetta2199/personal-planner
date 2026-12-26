<script setup lang="ts">
import { computed, ref } from 'vue'
import UiButton from '@/core/ui/UiButton.vue'
import UiIcon from '@/core/ui/UiIcon.vue'
import { daysBetween, isoWeekday } from '@/core/utils/dates'
import DaySection from './DaySection.vue'
import { MOODS, type DayEntry } from '../../domain/daylog'
import { useDayStore } from '../../store/dayStore'

const entry = defineModel<DayEntry>({ required: true })
const props = defineProps<{ allTags: string[] }>()
const store = useDayStore()

/** Spunti di scrittura: uno diverso ogni giorno. */
const PROMPTS = [
  'Qual è stata la cosa migliore di oggi?',
  'Cosa ho imparato oggi?',
  "Cosa mi ha dato energia e cosa me l'ha tolta?",
  'Che cosa farei diversamente, se potessi rifare la giornata?',
  'Per quale piccolo progresso posso essere fiero/a?',
  'Cosa mi preoccupa e cosa posso fare, concretamente, domani?',
  'Con chi ho passato del tempo di qualità?',
  'Qual è la priorità numero uno per domani?',
  'Cosa sto rimandando, e perché?',
  'In quale momento mi sono sentito/a davvero presente?',
]
const WEEKLY_REVIEW = `## Revisione della settimana
**Cosa è andato bene**
-

**Cosa non ha funzionato**
-

**Cosa ho imparato**
-

**Le 3 priorità della prossima settimana**
1.
2.
3. `

const prompt = computed(() => PROMPTS[Math.abs(daysBetween('2026-01-01', entry.value.date)) % PROMPTS.length])
const isSunday = computed(() => isoWeekday(entry.value.date) === 7)
function insertReview() {
  entry.value.text = entry.value.text.trim() ? `${entry.value.text.trimEnd()}\n\n${WEEKLY_REVIEW}` : WEEKLY_REVIEW
}

const tagInput = ref('')
function addTag() {
  const tags = tagInput.value.split(',').map((t) => t.trim().replace(/^#/, '').toLowerCase()).filter(Boolean)
  for (const t of tags) if (!entry.value.tags.includes(t)) entry.value.tags.push(t)
  tagInput.value = ''
}
const suggestions = computed(() => props.allTags.filter((t) => !entry.value.tags.includes(t)).slice(0, 8))
const filled = computed(() => !!(entry.value.mood || entry.value.text.trim() || entry.value.gratitude.some((g) => g.trim()) || entry.value.tags.length))
/** L'umore scelto o, senza, se la pagina è stata scritta. */
const summary = computed(() => {
  const mood = MOODS.find((m) => m.value === entry.value.mood)
  return mood ? `${mood.emoji} ${mood.label}` : entry.value.text.trim() ? 'Pagina scritta' : ''
})

const textEl = ref<HTMLTextAreaElement | null>(null)
/** Porta il cursore in fondo al testo (pulsante «+» su mobile). */
function focusText() {
  const el = textEl.value
  if (!el) return
  el.scrollIntoView({ block: 'center', behavior: 'smooth' })
  el.focus({ preventScroll: true })
  el.setSelectionRange(el.value.length, el.value.length)
}
defineExpose({ focusText })
</script>

<template>
  <DaySection section="journal" emoji="✍️" title="Diario" :filled="filled" :summary="summary">
    <fieldset class="moods">
      <legend>Com'è andata la giornata?</legend>
      <button
        v-for="m in MOODS"
        :key="m.value"
        type="button"
        class="mood"
        :class="{ on: entry.mood === m.value }"
        :style="{ '--m': m.color }"
        :aria-pressed="entry.mood === m.value"
        @click="entry.mood = entry.mood === m.value ? null : m.value"
      >
        <span aria-hidden="true">{{ m.emoji }}</span>
        <small>{{ m.label }}</small>
      </button>
    </fieldset>

    <div class="jn__prompt">
      <UiIcon name="info" :size="15" />
      <span>{{ prompt }}</span>
      <UiButton size="sm" variant="ghost" class="jn__review" :class="{ 'jn__review--soft': !isSunday }" @click="insertReview">Revisione settimanale</UiButton>
    </div>
    <textarea ref="textEl" v-model="entry.text" class="input jn__text" rows="9" placeholder="Scrivi liberamente…" aria-label="Testo del diario" />

    <fieldset class="grat">
      <legend>Tre cose per cui sono grato/a</legend>
      <div v-for="i in 3" :key="i" class="grat__row">
        <input v-model="entry.gratitude[i - 1]" class="input" :placeholder="`${i}.`" :aria-label="`Gratitudine ${i}`" maxlength="200" />
        <button
          type="button"
          class="grat__star"
          :class="{ on: store.isFavorite(entry.gratitude[i - 1] ?? '') }"
          :disabled="!(entry.gratitude[i - 1] ?? '').trim()"
          :aria-pressed="store.isFavorite(entry.gratitude[i - 1] ?? '')"
          :aria-label="store.isFavorite(entry.gratitude[i - 1] ?? '') ? `Togli «${entry.gratitude[i - 1]}» dai motivi principali` : `Aggiungi la gratitudine ${i} ai motivi principali`"
          :title="store.isFavorite(entry.gratitude[i - 1] ?? '') ? 'Tra i motivi principali: tocca per toglierlo' : 'Aggiungi ai motivi principali (li trovi nel Benessere)'"
          @click="store.toggleFavorite(entry.gratitude[i - 1] ?? '')"
        >
          <UiIcon name="star" :size="18" />
        </button>
      </div>
    </fieldset>

    <div class="tags">
      <span v-for="t in entry.tags" :key="t" class="tag">#{{ t }}<button type="button" :aria-label="`Rimuovi ${t}`" @click="entry.tags = entry.tags.filter((x) => x !== t)"><UiIcon name="close" :size="12" /></button></span>
      <input v-model="tagInput" class="input tags__input" placeholder="Aggiungi tag (Invio)" aria-label="Nuovo tag" maxlength="40" @keydown.enter.prevent="addTag" @keydown.,.prevent="addTag" @blur="tagInput && addTag()" />
    </div>
    <div v-if="suggestions.length" class="tags__sugg">
      <button v-for="t in suggestions" :key="t" type="button" class="tag tag--sugg" @click="entry.tags.push(t)">#{{ t }}</button>
    </div>
  </DaySection>
</template>

<style scoped>
.moods { border: 0; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; }
.moods legend { font-size: 0.82rem; color: var(--text-secondary); margin-bottom: 8px; padding: 0; }
.mood { display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 8px 4px; border-radius: 16px; border: 1px solid var(--border); background: var(--surface); cursor: pointer; font-size: 1.5rem; }
.mood small { font-size: 0.72rem; color: var(--text-muted); }
.mood:hover { background: var(--surface-2); }
.mood.on { border-color: var(--m); background: color-mix(in srgb, var(--m) 14%, var(--surface)); box-shadow: inset 0 0 0 1px var(--m); }
.mood.on small { color: var(--text-primary); font-weight: 500; }
.jn__prompt { display: flex; align-items: center; gap: 8px; color: var(--accent); font-size: 0.9rem; background: var(--brand-soft); padding: 8px 12px; border-radius: 12px; flex-wrap: wrap; }
.jn__review { margin-left: auto; }
.jn__review--soft { opacity: 0.75; }
.jn__text { width: 100%; min-height: 200px; line-height: 1.6; font-size: 0.98rem; padding: 12px; height: auto; }
.grat { border: 0; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.grat legend { font-size: 0.82rem; color: var(--text-secondary); margin-bottom: 6px; padding: 0; }
.grat__row { display: flex; align-items: center; gap: 4px; }
.grat__row .input { flex: 1; min-width: 0; }
.grat__star {
  flex: none; width: 38px; height: 38px; display: grid; place-items: center; border: 0; border-radius: 12px; background: none; cursor: pointer;
  color: var(--text-muted); -webkit-tap-highlight-color: transparent; transition: color 0.15s, transform 0.15s var(--ease-out);
}
.grat__star:hover:not(:disabled) { color: var(--series-6); background: var(--surface-2); }
.grat__star:active:not(:disabled) { transform: scale(0.88); }
.grat__star:disabled { opacity: 0.35; cursor: default; }
.grat__star:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.grat__star.on { color: var(--series-6); }
.grat__star.on :deep(svg) { fill: currentColor; }
.tags { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.tags__input { flex: 1; min-width: 160px; height: 34px; }
.tags__sugg { display: flex; flex-wrap: wrap; gap: 6px; margin-top: -6px; }
.tag { display: inline-flex; align-items: center; gap: 4px; padding: 3px 10px; border-radius: 999px; background: var(--brand-soft); color: var(--accent); font-size: 0.82rem; border: 0; }
.tag button { border: 0; background: none; padding: 0; cursor: pointer; color: inherit; display: grid; }
.tag--sugg { background: var(--surface-2); color: var(--text-secondary); cursor: pointer; }
@media (max-width: 480px) { .mood small { display: none; } }
</style>
