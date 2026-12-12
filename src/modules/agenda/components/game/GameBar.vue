<script setup lang="ts">
/** Barra del gioco in cima all'agenda: livello, XP, serie, punti e missioni di oggi. Un «+XP» vola quando si guadagnano punti. */
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import UiIcon from '@/core/ui/UiIcon.vue'
import { ACTIVE_DAY_XP } from '../../domain/gamification'
import { useGameStore } from '../../store/gameStore'

const game = useGameStore()
const pct = computed(() => `${Math.round(game.level.progress * 100)}%`)
const questsDone = computed(() => game.today.quests.filter((q) => q.done).length)
const streakHint = computed(() =>
  game.streak.todayDone
    ? `Serie di ${game.streak.days} giornate attive: oggi è già contata`
    : game.streak.days
      ? `Serie di ${game.streak.days} giornate: fai almeno ${ACTIVE_DAY_XP} XP oggi per non interromperla (mancano ${Math.max(0, ACTIVE_DAY_XP - game.today.xp.total)} XP)`
      : `Fai almeno ${ACTIVE_DAY_XP} XP oggi per iniziare una serie`,
)

/** «+N XP» che sale e svanisce. */
const pops = ref<{ id: number; n: number }[]>([])
let seq = 0
const timers = new Set<ReturnType<typeof setTimeout>>()
watch(
  () => game.totalXp,
  (now, before) => {
    const n = now - before
    if (n <= 0) return
    const id = ++seq
    pops.value.push({ id, n })
    const t = setTimeout(() => {
      pops.value = pops.value.filter((p) => p.id !== id)
      timers.delete(t)
    }, 1400)
    timers.add(t)
  },
)
onBeforeUnmount(() => timers.forEach(clearTimeout))
</script>

<template>
  <RouterLink :to="{ name: 'agenda-rewards' }" class="gb" :aria-label="`Livello ${game.level.level}, ${game.level.title}: ${game.totalXp} XP. Apri i traguardi`">
    <span class="gb__lvl" aria-hidden="true">
      <span class="gb__emoji">{{ game.level.emoji }}</span>
      <span class="gb__num num">{{ game.level.level }}</span>
    </span>
    <span class="gb__main">
      <span class="gb__row">
        <strong>{{ game.level.title }}</strong>
        <span class="muted small num">{{ game.totalXp - game.level.from }} / {{ game.level.to - game.level.from }} XP</span>
      </span>
      <span class="gb__track" aria-hidden="true"><span class="gb__fill" :style="{ width: pct }" /></span>
    </span>
    <span class="gb__chips">
      <span class="gb__chip" :class="{ 'gb__chip--off': !game.streak.todayDone }" :title="streakHint">🔥 <b class="num">{{ game.streak.days }}</b></span>
      <span class="gb__chip" title="XP guadagnati oggi">⭐ <b class="num">+{{ game.today.xp.total }}</b></span>
      <span class="gb__chip" title="Missioni di oggi completate">🎯 <b class="num">{{ questsDone }}/{{ game.today.quests.length }}</b></span>
    </span>
    <span class="gb__go" aria-hidden="true">Traguardi <UiIcon name="chevronRight" :size="15" /></span>
    <span class="gb__pops" aria-live="polite">
      <span v-for="p in pops" :key="p.id" class="gb__pop num">+{{ p.n }} XP</span>
    </span>
  </RouterLink>
</template>

<style scoped>
.gb {
  position: relative; display: flex; align-items: center; gap: 14px; padding: 10px 14px 10px 10px; border-radius: 999px;
  background: var(--surface); color: var(--text-primary); text-decoration: none; max-width: 100%;
}
.gb:hover { text-decoration: none; box-shadow: inset 0 0 0 1.5px var(--brand-strong); }
.gb:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.gb__lvl { position: relative; width: 44px; height: 44px; border-radius: 50%; background: var(--brand-soft); display: grid; place-items: center; flex: none; }
.gb__emoji { font-size: 1.35rem; }
.gb__num {
  position: absolute; right: -4px; bottom: -4px; min-width: 20px; height: 20px; padding: 0 5px; border-radius: 999px;
  background: var(--ink); color: var(--brand); font-size: 0.72rem; font-weight: 700; display: grid; place-items: center; border: 2px solid var(--surface);
}
.gb__main { flex: 1 1 180px; min-width: 120px; display: flex; flex-direction: column; gap: 6px; }
.gb__row { display: flex; justify-content: space-between; gap: 8px; align-items: baseline; }
.gb__row strong { font-weight: 600; font-size: 0.92rem; }
.gb__track { height: 8px; border-radius: 999px; background: var(--surface-2); overflow: hidden; }
.gb__fill { display: block; height: 100%; border-radius: 999px; background: linear-gradient(90deg, var(--series-6), var(--series-4)); transition: width 0.6s cubic-bezier(0.2, 0.8, 0.2, 1); transform-origin: left; animation: gb-grow 0.9s var(--ease-out) 0.1s backwards; }
@keyframes gb-grow { from { transform: scaleX(0); } }
.gb__chips { display: flex; gap: 6px; flex-wrap: wrap; }
.gb__chip { display: inline-flex; align-items: center; gap: 4px; padding: 5px 10px; border-radius: 999px; background: var(--surface-2); font-size: 0.85rem; white-space: nowrap; }
.gb__chip b { font-weight: 600; }
.gb__chip--off { filter: grayscale(1); opacity: 0.7; }
.gb__go { display: inline-flex; align-items: center; gap: 2px; font-size: 0.82rem; font-weight: 600; color: var(--text-secondary); white-space: nowrap; padding-left: 4px; }
.gb:hover .gb__go { color: var(--text-primary); }
.gb__pops { position: absolute; right: 18px; top: -6px; pointer-events: none; }
.gb__pop { position: absolute; right: 0; white-space: nowrap; font-weight: 700; color: var(--series-4); animation: gb-pop 1.4s ease-out forwards; }
@keyframes gb-pop {
  0% { opacity: 0; transform: translateY(8px) scale(0.8); }
  15% { opacity: 1; transform: translateY(0) scale(1.1); }
  100% { opacity: 0; transform: translateY(-28px) scale(1); }
}
@media (prefers-reduced-motion: reduce) { .gb__pop { animation-duration: 0.01s; } .gb__fill { transition: none; } }
@media (max-width: 640px) { .gb { border-radius: 22px; flex-wrap: wrap; } .gb__chips { width: 100%; } }
</style>
