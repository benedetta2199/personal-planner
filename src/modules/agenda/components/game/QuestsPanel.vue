<script setup lang="ts">
/** Missioni del giorno mostrato (piccole card affiancate) e XP guadagnati, con il dettaglio delle voci. */
import { computed } from 'vue'
import type { IsoDay } from '@/core/utils/dates'
import { SECTIONS } from '../../domain/daylog'
import { XP } from '../../domain/gamification'
import { useGameStore } from '../../store/gameStore'

const props = defineProps<{ date: IsoDay }>()
const game = useGameStore()
const score = computed(() => game.dayScore(props.date))
const done = computed(() => score.value.quests.filter((q) => q.done).length)
const parts = computed(() =>
  [
    { label: `${score.value.sections}/${SECTIONS.length} sezioni`, xp: score.value.xp.sections },
    { label: 'giornata completa', xp: score.value.xp.fullDay },
    { label: `${score.value.tasks} task`, xp: score.value.xp.tasks },
    { label: `${score.value.habits} abitudini`, xp: score.value.xp.habits },
    { label: `${done.value} missioni`, xp: score.value.xp.quests },
  ].filter((p) => p.xp),
)
</script>

<template>
  <section class="panel qp" :class="{ 'qp--all': done === score.quests.length }">
    <div class="panel__head qp__head">
      <h2 class="panel__title">Missioni del giorno <span aria-hidden="true">🎯</span></h2>
      <span class="qp__xp num" :title="parts.map((p) => `${p.label}: +${p.xp}`).join('\n') || 'Ancora nessun punto'">+{{ score.xp.total }} XP</span>
    </div>
    <ul class="qp__list">
      <li v-for="q in score.quests" :key="q.quest.id" class="qp__q" :class="{ on: q.done }">
        <span class="qp__check" aria-hidden="true">{{ q.done ? '✓' : q.quest.emoji }}</span>
        <span class="qp__label">{{ q.quest.label }}</span>
        <span class="qp__reward num">+{{ XP.quest }}</span>
        <span class="sr-only">{{ q.done ? 'completata' : 'da fare' }}</span>
      </li>
    </ul>
    <p v-if="parts.length" class="qp__parts small muted">{{ parts.map((p) => `${p.label} +${p.xp}`).join(' · ') }}</p>
    <p v-else class="qp__parts small muted">Ogni sezione compilata vale {{ XP.section }} XP, ogni task {{ XP.task }}, ogni abitudine {{ XP.habit }}.</p>
  </section>
</template>

<style scoped>
.qp { padding: 18px 20px; background: linear-gradient(135deg, color-mix(in srgb, var(--series-6) 10%, var(--surface)), var(--surface) 60%); }
.qp--all { background: linear-gradient(135deg, color-mix(in srgb, var(--positive) 16%, var(--surface)), var(--surface) 70%); }
.qp__head { margin-bottom: 12px; }
.qp__head .panel__title { font-size: 1rem; gap: 8px; }
.qp__xp { font-weight: 700; color: var(--series-4); font-size: 1.05rem; }
.qp__list { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(92px, 1fr)); gap: 8px; }
.qp__q {
  display: flex; flex-direction: column; align-items: center; justify-content: flex-start; gap: 6px; padding: 12px 8px 10px; text-align: center;
  border-radius: 16px; background: var(--surface); border: 1px solid var(--border); font-size: 0.82rem; line-height: 1.25;
  transition: background 0.2s, border-color 0.2s;
}
.qp__q.on { background: var(--positive-soft); border-color: color-mix(in srgb, var(--positive) 35%, transparent); }
.qp__q.on .qp__label { text-decoration: line-through; text-decoration-color: color-mix(in srgb, var(--text-primary) 35%, transparent); }
.qp__check { width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; background: var(--surface-2); flex: none; font-size: 1.1rem; }
.qp__q.on .qp__check { background: var(--positive); color: #fff; font-weight: 700; animation: qp-tick 0.35s ease-out; }
.qp__label { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.qp__reward { font-size: 0.75rem; color: var(--text-muted); font-weight: 600; }
.qp__q.on .qp__reward { color: var(--positive); }
.qp__parts { margin: 10px 0 0; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
@keyframes qp-tick { from { transform: scale(0.4); } 70% { transform: scale(1.2); } to { transform: scale(1); } }
@media (prefers-reduced-motion: reduce) { .qp__q.on .qp__check { animation: none; } }
</style>
