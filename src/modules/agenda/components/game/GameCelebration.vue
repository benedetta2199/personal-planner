<script setup lang="ts">
/** Festeggia un nuovo livello o una nuova medaglia: riquadro con coriandoli, si chiude da solo. */
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { BADGES, TIERS, goalText } from '../../domain/gamification'
import { useGameStore } from '../../store/gameStore'

const game = useGameStore()

const items = computed(() => {
  const out: { emoji: string; title: string; text: string }[] = []
  const lv = game.pendingLevel
  if (lv) out.push({ emoji: lv.emoji, title: `Livello ${lv.level}: ${lv.title}!`, text: `Hai raggiunto ${lv.from} XP. Prossimo livello a ${lv.to} XP.` })
  for (const id of game.pendingBadges) {
    const [fid, t] = id.split(':')
    const f = BADGES.find((b) => b.id === fid)
    const tier = TIERS[Number(t) - 1]
    if (f && tier) out.push({ emoji: `${f.emoji}${tier.emoji}`, title: `Medaglia ${tier.name}: ${f.label}`, text: goalText(f, f.tiers[Number(t) - 1]) })
  }
  return out
})

const open = ref(false)
const shown = ref<typeof items.value>([])
let timer: ReturnType<typeof setTimeout> | undefined
/** Breve attesa: più sblocchi ravvicinati (es. una spunta che fa salire di livello e dà una medaglia) finiscono nello stesso riquadro. */
let debounce: ReturnType<typeof setTimeout> | undefined

watch(
  () => items.value.length,
  (n) => {
    if (!n) return
    clearTimeout(debounce)
    debounce = setTimeout(() => {
      shown.value = items.value
      open.value = true
      game.markSeen()
      clearTimeout(timer)
      timer = setTimeout(() => (open.value = false), 7000)
    }, 400)
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  clearTimeout(timer)
  clearTimeout(debounce)
})

const COLORS = ['--series-1', '--series-3', '--series-4', '--series-5', '--series-6', '--series-7', '--series-8']
const confetti = Array.from({ length: 36 }, (_, i) => ({
  left: `${(i * 37) % 100}%`,
  delay: `${(i % 9) * 0.07}s`,
  duration: `${1.6 + ((i * 13) % 10) / 10}s`,
  color: `var(${COLORS[i % COLORS.length]})`,
  rotate: `${(i * 47) % 360}deg`,
}))
</script>

<template>
  <Teleport to="body">
    <Transition name="gc">
      <div v-if="open" class="gc" role="status" aria-live="polite">
        <div class="gc__confetti" aria-hidden="true">
          <span v-for="(c, i) in confetti" :key="i" :style="{ left: c.left, animationDelay: c.delay, animationDuration: c.duration, background: c.color, rotate: c.rotate }" />
        </div>
        <ul class="gc__list">
          <li v-for="it in shown" :key="it.title">
            <span class="gc__emoji" aria-hidden="true">{{ it.emoji }}</span>
            <div>
              <strong>{{ it.title }}</strong>
              <span>{{ it.text }}</span>
            </div>
          </li>
        </ul>
        <button type="button" class="gc__ok" @click="open = false">Evviva! 🎉</button>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.gc {
  position: fixed; z-index: 60; right: 20px; bottom: 20px; width: min(380px, calc(100vw - 32px)); padding: 18px 18px 14px;
  border-radius: 24px; background: var(--surface); box-shadow: var(--shadow-pop); overflow: hidden;
}
.gc__confetti { position: absolute; inset: 0; pointer-events: none; }
.gc__confetti span { position: absolute; top: -12px; width: 7px; height: 12px; border-radius: 2px; opacity: 0; animation: gc-fall linear forwards; }
@keyframes gc-fall {
  0% { opacity: 1; transform: translateY(0) rotate(0); }
  100% { opacity: 0; transform: translateY(260px) rotate(540deg); }
}
.gc__list { position: relative; list-style: none; margin: 0 0 12px; padding: 0; display: flex; flex-direction: column; gap: 12px; }
.gc__list li { display: flex; gap: 12px; align-items: center; }
.gc__emoji { font-size: 2rem; line-height: 1; animation: gc-bounce 0.6s ease-out; }
.gc__list div { display: flex; flex-direction: column; gap: 2px; }
.gc__list strong { font-weight: 600; }
.gc__list span { font-size: 0.85rem; color: var(--text-secondary); }
.gc__ok { position: relative; width: 100%; border: 0; border-radius: 999px; padding: 10px; background: var(--ink); color: var(--brand); font-weight: 600; cursor: pointer; }
.gc__ok:hover { background: var(--ink-hover); }
@keyframes gc-bounce { 0% { transform: scale(0.3); } 60% { transform: scale(1.25); } 100% { transform: scale(1); } }
.gc-enter-active, .gc-leave-active { transition: opacity 0.25s, transform 0.25s; }
.gc-enter-from, .gc-leave-to { opacity: 0; transform: translateY(16px) scale(0.96); }
@media (max-width: 760px) { .gc { bottom: 96px; right: 16px; } }
@media (max-width: 640px) { .gc { bottom: var(--tabbar-top); } }
@media (prefers-reduced-motion: reduce) { .gc__confetti { display: none; } .gc__emoji { animation: none; } }
</style>
