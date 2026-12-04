<script setup lang="ts">
/** Traguardi: livello, serie, XP degli ultimi giorni, medaglie e regole del gioco. */
import { computed } from 'vue'
import { fmtShortDay, fmtWeekdayShort } from '@/core/utils/dates'
import { ACTIVE_DAY_XP, TIERS, XP, goalText, xpForLevel } from '../domain/gamification'
import { useGameStore } from '../store/gameStore'

const game = useGameStore()
const lv = computed(() => game.level)
const missing = computed(() => lv.value.to - game.totalXp)

const days = computed(() => game.history(14))
const maxXp = computed(() => Math.max(ACTIVE_DAY_XP * 2, ...days.value.map((d) => d.xp.total)))
const barTitle = (d: (typeof days.value)[number]) =>
  `${fmtShortDay(d.date)}: ${d.xp.total} XP${d.active ? ' · giornata attiva' : ''} — sezioni +${d.xp.sections}, task +${d.xp.tasks}, abitudini +${d.xp.habits}, missioni +${d.xp.quests}${d.xp.fullDay ? `, giornata completa +${d.xp.fullDay}` : ''}`

const medals = computed(() => game.badges.reduce((n, b) => n + b.tier, 0))
const sortedBadges = computed(() => [...game.badges].sort((a, b) => b.tier - a.tier || b.progress - a.progress))

const RULES = [
  { emoji: '📝', text: 'Ogni sezione della giornata compilata', xp: XP.section },
  { emoji: '🌟', text: 'Tutte le sezioni compilate (bonus)', xp: XP.fullDay },
  { emoji: '🎯', text: 'Ogni missione del giorno completata', xp: XP.quest },
  { emoji: '✅', text: 'Ogni task completato', xp: XP.task },
  { emoji: '🔁', text: "Ogni abitudine spuntata", xp: XP.habit },
  { emoji: '🪜', text: 'Ogni tappa di un obiettivo', xp: XP.milestone },
  { emoji: '🏁', text: 'Ogni obiettivo raggiunto', xp: XP.goal },
]
</script>

<template>
  <div class="rw">
    <div class="rw__top">
      <section class="panel rw__level">
        <span class="rw__big" aria-hidden="true">{{ lv.emoji }}</span>
        <div class="rw__lvtext">
          <span class="muted small">Livello {{ lv.level }}</span>
          <h2>{{ lv.title }}</h2>
          <div class="rw__track" role="progressbar" :aria-valuenow="game.totalXp" :aria-valuemin="lv.from" :aria-valuemax="lv.to" :aria-label="`Avanzamento verso il livello ${lv.level + 1}`">
            <span :style="{ width: `${Math.round(lv.progress * 100)}%` }" />
          </div>
          <span class="small"><strong class="num">{{ game.totalXp }}</strong> XP totali · mancano <strong class="num">{{ missing }}</strong> XP al livello {{ lv.level + 1 }}</span>
        </div>
      </section>

      <div class="rw__stats">
        <div class="kpi" :class="{ 'kpi--hot': game.streak.todayDone }">
          <span class="kpi__label">🔥 Serie attuale</span>
          <span class="kpi__value num">{{ game.streak.days }}<small> gg</small></span>
          <span class="kpi__hint">{{ game.streak.todayDone ? 'Oggi già contato!' : `Fai ${Math.max(0, ACTIVE_DAY_XP - game.today.xp.total)} XP oggi` }}</span>
        </div>
        <div class="kpi">
          <span class="kpi__label">🏆 Serie migliore</span>
          <span class="kpi__value num">{{ game.stats.bestStreak }}<small> gg</small></span>
          <span class="kpi__hint">{{ game.stats.activeDays }} giornate attive in tutto</span>
        </div>
        <div class="kpi">
          <span class="kpi__label">🌟 Giornate perfette</span>
          <span class="kpi__value num">{{ game.stats.fullDays }}</span>
          <span class="kpi__hint">tutte le sezioni compilate</span>
        </div>
        <div class="kpi">
          <span class="kpi__label">🏅 Medaglie</span>
          <span class="kpi__value num">{{ medals }}<small> / {{ game.badges.length * 3 }}</small></span>
          <span class="kpi__hint">{{ game.stats.quests }} missioni completate</span>
        </div>
      </div>
    </div>

    <section class="panel">
      <div class="panel__head">
        <h2 class="panel__title">XP degli ultimi 14 giorni</h2>
        <span class="muted small"><span class="bars__key" aria-hidden="true" /> giornata attiva (almeno {{ ACTIVE_DAY_XP }} XP): allunga la serie</span>
      </div>
      <div class="bars" role="list">
        <RouterLink v-for="d in days" :key="d.date" role="listitem" :to="{ name: 'agenda-today', query: { giorno: d.date } }" class="bars__col" :title="barTitle(d)" :aria-label="barTitle(d)">
          <span class="bars__val num small">{{ d.xp.total || '' }}</span>
          <span class="bars__bar" :class="{ active: d.active }" :style="{ height: `${(d.xp.total / maxXp) * 100}%` }" />
          <span class="bars__day small">{{ fmtWeekdayShort(d.date).slice(0, 3) }}</span>
        </RouterLink>
      </div>
    </section>

    <section class="panel">
      <div class="panel__head"><h2 class="panel__title">Medaglie</h2><span class="muted small">🥉 Bronzo · 🥈 Argento · 🥇 Oro</span></div>
      <ul class="badges">
        <li v-for="b in sortedBadges" :key="b.family.id" class="badge" :class="`badge--t${b.tier}`">
          <span class="badge__emoji" aria-hidden="true">{{ b.family.emoji }}</span>
          <div class="badge__body">
            <div class="badge__head">
              <strong>{{ b.family.label }}</strong>
              <span class="badge__tiers" :aria-label="b.tier ? `Medaglia ${TIERS[b.tier - 1].name}` : 'Nessuna medaglia'">
                <span v-for="(t, i) in TIERS" :key="t.name" :class="{ on: i < b.tier }" :title="`${t.name}: ${goalText(b.family, b.family.tiers[i])}`">{{ t.emoji }}</span>
              </span>
            </div>
            <template v-if="b.next !== null">
              <span class="badge__goal small">{{ goalText(b.family, b.next) }}</span>
              <span class="badge__track" aria-hidden="true"><span :style="{ width: `${Math.round(b.progress * 100)}%` }" /></span>
              <span class="badge__num small num">{{ b.value }} / {{ b.next }}</span>
            </template>
            <span v-else class="badge__goal small">Completata! {{ goalText(b.family, b.family.tiers[2]) }} ✨</span>
          </div>
        </li>
      </ul>
    </section>

    <section class="panel">
      <h2 class="panel__title rw__rt">Come si guadagnano XP</h2>
      <ul class="rules">
        <li v-for="r in RULES" :key="r.text"><span aria-hidden="true">{{ r.emoji }}</span><span>{{ r.text }}</span><strong class="num">+{{ r.xp }}</strong></li>
      </ul>
      <p class="muted small rw__note">
        I punti si calcolano da quello che registri: se togli una spunta, tolgono anche i punti. Livelli: il 2 a {{ xpForLevel(2) }} XP, il 3 a {{ xpForLevel(3) }}, il 5 a {{ xpForLevel(5) }}, il 10 a {{ xpForLevel(10) }}.
      </p>
    </section>
  </div>
</template>

<style scoped>
.rw { display: flex; flex-direction: column; gap: var(--space-4); }
.rw__top { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr); gap: var(--space-4); }
.rw__level { display: flex; gap: 20px; align-items: center; background: linear-gradient(135deg, color-mix(in srgb, var(--series-6) 18%, var(--surface)), var(--surface) 70%); }
.rw__big { font-size: 3.6rem; line-height: 1; width: 92px; height: 92px; border-radius: 50%; background: var(--surface); display: grid; place-items: center; flex: none; box-shadow: inset 0 0 0 3px color-mix(in srgb, var(--series-6) 40%, transparent); }
.rw__lvtext { display: flex; flex-direction: column; gap: 6px; flex: 1; min-width: 0; }
.rw__lvtext h2 { font-size: 1.6rem; font-weight: 600; letter-spacing: -0.02em; margin: 0; }
.rw__track { height: 12px; border-radius: 999px; background: var(--surface-2); overflow: hidden; }
.rw__track span { display: block; height: 100%; border-radius: 999px; background: linear-gradient(90deg, var(--series-6), var(--series-4)); }
.rw__stats { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-4); }
.kpi { background: var(--surface); border-radius: var(--radius-lg); padding: 16px 18px; display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.kpi__label { font-size: 0.84rem; color: var(--text-secondary); }
.kpi__value { font-size: 1.9rem; letter-spacing: -0.03em; line-height: 1.05; }
.kpi__value small { font-size: 0.95rem; color: var(--text-muted); letter-spacing: 0; }
.kpi__hint { font-size: 0.8rem; color: var(--text-muted); }
.kpi--hot { background: linear-gradient(135deg, color-mix(in srgb, var(--series-4) 16%, var(--surface)), var(--surface)); }

.bars { position: relative; display: grid; grid-template-columns: repeat(14, minmax(0, 1fr)); gap: 6px; height: 180px; align-items: end; }
.bars__col { height: 100%; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; gap: 4px; text-decoration: none; color: inherit; border-radius: 8px; padding-top: 4px; }
.bars__col:hover { background: var(--surface-2); text-decoration: none; }
.bars__val { color: var(--text-secondary); min-height: 1.1em; }
.bars__bar { width: min(100%, 26px); max-height: 78%; min-height: 2px; border-radius: 4px 4px 0 0; background: var(--border-strong); }
.bars__bar.active { background: var(--series-4); }
.bars__day { color: var(--text-muted); }
.bars__key { display: inline-block; width: 10px; height: 10px; border-radius: 3px; background: var(--series-4); vertical-align: -1px; }

.badges { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 10px; }
.badge { display: flex; gap: 12px; padding: 14px; border-radius: 18px; background: var(--surface-2); align-items: flex-start; }
.badge--t0 .badge__emoji { filter: grayscale(1); opacity: 0.6; }
.badge--t3 { background: linear-gradient(135deg, color-mix(in srgb, var(--series-6) 20%, var(--surface)), var(--surface-2)); }
.badge__emoji { font-size: 1.8rem; width: 48px; height: 48px; display: grid; place-items: center; border-radius: 50%; background: var(--surface); flex: none; }
.badge__body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 5px; }
.badge__head { display: flex; justify-content: space-between; gap: 8px; align-items: center; }
.badge__head strong { font-weight: 600; font-size: 0.95rem; }
.badge__tiers span { filter: grayscale(1); opacity: 0.35; font-size: 1.05rem; }
.badge__tiers span.on { filter: none; opacity: 1; }
.badge__goal { color: var(--text-secondary); }
.badge__track { height: 6px; border-radius: 999px; background: var(--surface); overflow: hidden; }
.badge__track span { display: block; height: 100%; background: var(--series-1); border-radius: 999px; }
.badge__num { color: var(--text-muted); align-self: flex-end; }

.rw__rt { font-size: 1rem; margin-bottom: 10px; }
.rules { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 6px 20px; }
.rules li { display: flex; gap: 10px; align-items: center; padding: 6px 0; border-bottom: 1px solid var(--border); font-size: 0.9rem; }
.rules li span:nth-child(2) { flex: 1; }
.rules strong { color: var(--series-4); }
.rw__note { margin: 12px 0 0; }
@media (max-width: 1000px) { .rw__top { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 560px) { .bars { gap: 2px; } .bars__val { display: none; } .rw__big { width: 70px; height: 70px; font-size: 2.6rem; } }
</style>
