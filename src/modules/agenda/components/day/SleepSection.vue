<script setup lang="ts">
import { computed } from 'vue'
import DaySection from './DaySection.vue'
import { fmtDuration, sleepLabel, sleepMinutes, type SleepLog } from '../../domain/daylog'

const sleep = defineModel<SleepLog>({ required: true })
const duration = computed(() => sleepMinutes(sleep.value))
const filled = computed(() => sleep.value.score !== null || !!sleep.value.bedtime || !!sleep.value.wake)
const summary = computed(() =>
  [duration.value !== null ? fmtDuration(duration.value) : '', sleep.value.score !== null ? `${sleep.value.score}/100` : ''].filter(Boolean).join(' · '),
)

function setScore(v: string) {
  const n = Math.round(Number(v))
  sleep.value.score = v === '' || !Number.isFinite(n) ? null : Math.min(100, Math.max(0, n))
}
const tone = computed(() => {
  const s = sleep.value.score
  if (s === null) return 'var(--border-strong)'
  return s >= 85 ? 'var(--positive)' : s >= 70 ? 'var(--series-1)' : s >= 50 ? 'var(--series-6)' : 'var(--status-critical)'
})
</script>

<template>
  <DaySection section="sleep" emoji="😴" title="Sonno" :filled="filled" :summary="summary">
    <div class="dy-grid">
      <label class="dy-field">
        <span class="dy-label">Ora nanna (notte prima)</span>
        <input v-model="sleep.bedtime" type="time" class="input" @change="sleep.bedtime = sleep.bedtime || null" />
      </label>
      <label class="dy-field">
        <span class="dy-label">Sveglia</span>
        <input v-model="sleep.wake" type="time" class="input" @change="sleep.wake = sleep.wake || null" />
      </label>
      <div class="dy-field">
        <span class="dy-label">Ore di sonno</span>
        <strong class="sl__dur num">{{ fmtDuration(duration) }}</strong>
      </div>
    </div>

    <div class="dy-field">
      <label class="dy-label" for="sleep-score">Punteggio sonno <span v-if="sleep.score !== null">· {{ sleepLabel(sleep.score) }}</span></label>
      <div class="sl__score" :style="{ '--t': tone }">
        <input id="sleep-score-range" type="range" min="0" max="100" step="1" :value="sleep.score ?? 0" class="sl__range" :class="{ unset: sleep.score === null }" aria-label="Punteggio sonno (cursore)" @input="setScore(($event.target as HTMLInputElement).value)" />
        <input id="sleep-score" type="number" min="0" max="100" inputmode="numeric" class="input num sl__num" :value="sleep.score ?? ''" placeholder="—" @change="setScore(($event.target as HTMLInputElement).value)" />
      </div>
    </div>
  </DaySection>
</template>

<style scoped>
.sl__dur { font-size: 1.5rem; font-weight: 500; letter-spacing: -0.02em; line-height: 40px; }
.sl__score { display: flex; align-items: center; gap: 12px; }
.sl__range { flex: 1; accent-color: var(--t); }
.sl__range.unset { opacity: 0.45; }
.sl__num { width: 76px; text-align: center; }
</style>
