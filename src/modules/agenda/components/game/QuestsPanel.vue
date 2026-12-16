<script setup lang="ts">
/**
 * Missioni del giorno mostrato, come carte da gioco: sul fronte emoji, nome e premio; toccandole si girano e mostrano
 * l'obiettivo. In alto gli XP guadagnati, con il dettaglio delle voci.
 * `bare`: senza la superficie del pannello, per il pannello dal basso del telefono (che ha già il suo titolo).
 */
import { computed, ref, watch } from 'vue'
import type { IsoDay } from '@/core/utils/dates'
import { SECTIONS } from '../../domain/daylog'
import { XP } from '../../domain/gamification'
import { useGameStore } from '../../store/gameStore'

const props = defineProps<{ date: IsoDay; bare?: boolean }>()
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

/** Carte girate (mostrano l'obiettivo); un altro giorno riparte dal fronte. */
const flipped = ref(new Set<string>())
watch(() => props.date, () => (flipped.value = new Set()))
function flip(id: string) {
  const next = new Set(flipped.value)
  if (!next.delete(id)) next.add(id)
  flipped.value = next
}
</script>

<template>
  <section :class="['qp', bare ? 'qp--bare' : 'panel', { 'qp--all': done === score.quests.length }]">
    <div class="qp__head" :class="{ panel__head: !bare }">
      <h2 v-if="!bare" class="panel__title">Missioni del giorno <span aria-hidden="true">🎯</span></h2>
      <span class="qp__count small">{{ done }}/{{ score.quests.length }} completate</span>
      <span class="qp__xp num" :title="parts.map((p) => `${p.label}: +${p.xp}`).join('\n') || 'Ancora nessun punto'">+{{ score.xp.total }} XP</span>
    </div>
    <ul class="qp__list">
      <li v-for="q in score.quests" :key="q.quest.id">
        <button
          type="button"
          class="qc"
          :class="{ 'qc--done': q.done, 'qc--flipped': flipped.has(q.quest.id) }"
          :aria-pressed="flipped.has(q.quest.id)"
          :aria-label="`${q.quest.title}: ${q.quest.label}. ${q.done ? 'Completata' : 'Da fare'}, +${XP.quest} XP`"
          @click="flip(q.quest.id)"
        >
          <span class="qc__inner" aria-hidden="true">
            <span class="qc__face qc__front">
              <span class="qc__emoji">{{ q.quest.emoji }}</span>
              <span class="qc__title">{{ q.quest.title }}</span>
              <span class="qc__reward num">{{ q.done ? '✓ fatta' : `+${XP.quest} XP` }}</span>
            </span>
            <span class="qc__face qc__back">
              <span class="qc__eyebrow">Obiettivo</span>
              <span class="qc__goal">{{ q.quest.label }}</span>
              <span class="qc__status">{{ q.done ? '✓ Completata' : 'Da fare' }}</span>
            </span>
          </span>
        </button>
      </li>
    </ul>
    <p class="qp__parts small muted">
      <template v-if="parts.length">{{ parts.map((p) => `${p.label} +${p.xp}`).join(' · ') }}</template>
      <template v-else>Tocca una carta per vedere l'obiettivo. Ogni sezione compilata vale {{ XP.section }} XP, ogni task {{ XP.task }}, ogni abitudine {{ XP.habit }}.</template>
    </p>
  </section>
</template>

<style scoped>
.qp { padding: 18px 20px; background: linear-gradient(135deg, color-mix(in srgb, var(--series-6) 10%, var(--surface)), var(--surface) 60%); }
.qp--all { background: linear-gradient(135deg, color-mix(in srgb, var(--positive) 16%, var(--surface)), var(--surface) 70%); }
.qp--bare, .qp--bare.qp--all { padding: 0; background: none; }
.qp__head { display: flex; align-items: center; gap: 10px; margin-bottom: 14px; }
.qp__head .panel__title { font-size: 1rem; gap: 8px; margin-right: auto; }
.qp__count { color: var(--text-secondary); }
.qp--bare .qp__count { margin-right: auto; }
.qp__xp { font-weight: 700; color: var(--series-4); font-size: 1.05rem; }

/* ---- Carte ---- */
.qp__list { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(96px, 1fr)); gap: 10px; }
.qc {
  all: unset; box-sizing: border-box; display: block; width: 100%; aspect-ratio: 3 / 4; min-height: 132px;
  perspective: 700px; cursor: pointer; -webkit-tap-highlight-color: transparent;
}
.qc:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; border-radius: 16px; }
.qc__inner { position: relative; display: block; width: 100%; height: 100%; transform-style: preserve-3d; transition: transform 0.55s var(--ease-spring); }
.qc--flipped .qc__inner { transform: rotateY(180deg); }
.qc:active .qc__inner { scale: 0.97; }
.qc__face {
  position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px;
  padding: 12px 8px; border-radius: 16px; text-align: center; line-height: 1.25;
  backface-visibility: hidden; -webkit-backface-visibility: hidden;
  background: var(--surface); border: 1px solid var(--border); box-shadow: 0 2px 8px rgba(23, 34, 32, 0.06);
}
/* Fronte: cornice interna come una carta da gioco. */
.qc__front::before { content: ''; position: absolute; inset: 5px; border-radius: 12px; border: 1px dashed color-mix(in srgb, var(--series-6) 55%, transparent); pointer-events: none; }
.qc__emoji { width: 46px; height: 46px; border-radius: 50%; display: grid; place-items: center; font-size: 1.5rem; background: color-mix(in srgb, var(--series-6) 22%, var(--surface)); }
.qc__title { font-weight: 600; font-size: 0.86rem; overflow-wrap: anywhere; }
.qc__reward { font-size: 0.74rem; font-weight: 600; color: var(--text-muted); padding: 2px 8px; border-radius: 999px; background: var(--surface-2); }
.qc__back { transform: rotateY(180deg); background: var(--ink); border-color: var(--ink); color: var(--brand); justify-content: space-between; }
.qc__eyebrow { font-size: 0.66rem; letter-spacing: 0.08em; text-transform: uppercase; opacity: 0.75; }
.qc__goal { font-size: 0.82rem; font-weight: 500; overflow-wrap: anywhere; }
.qc__status { font-size: 0.72rem; font-weight: 600; opacity: 0.85; }

.qc--done .qc__front { background: var(--positive-soft); border-color: color-mix(in srgb, var(--positive) 35%, transparent); }
.qc--done .qc__front::before { border-color: color-mix(in srgb, var(--positive) 45%, transparent); }
.qc--done .qc__emoji { background: var(--surface); box-shadow: inset 0 0 0 2px var(--positive); }
.qc--done .qc__reward { background: var(--positive); color: #fff; }
.qc--done .qc__back { background: var(--positive-strong); border-color: var(--positive-strong); color: #fff; }

.qp__parts { margin: 12px 0 0; }
@media (prefers-reduced-motion: reduce) {
  .qc__inner { transition: none; }
}
</style>
