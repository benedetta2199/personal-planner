<script setup lang="ts">
/** Archivio del diario: umore degli ultimi 30 giorni e ricerca tra le pagine. Si scrive dalla pagina «Oggi». */
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { addDaysTo, dayRange, fmtFullDate, type IsoDay } from '@/core/utils/dates'
import { MOODS, fmtDuration, sleepMinutes, isEmptyEntry, type DayEntry } from '../domain/daylog'
import { useAgendaStore } from '../store/agendaStore'
import { useDayStore } from '../store/dayStore'

const agenda = useAgendaStore()
const days = useDayStore()
const router = useRouter()
const open = (d: IsoDay) => void router.push({ name: 'agenda-today', query: { giorno: d } })

const query = ref('')
const onlyWritten = ref(true)
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const written = (e: DayEntry) => !!(e.text.trim() || e.gratitude.some((g) => g.trim()) || e.mood || e.tags.length)
const haystack = (e: DayEntry) =>
  [e.text, ...e.gratitude, ...e.tags, ...e.workouts.map((w) => `${w.type} ${w.notes}`), ...e.brain.map((b) => `${b.category} ${b.title} ${b.notes}`), ...e.care, ...e.solidarity.map((x) => `${x.what} ${x.notes}`), e.food.notes].join(' ')
const results = computed(() => {
  const q = norm(query.value.trim().replace(/^#/, ''))
  let list = days.entries.filter((e) => !isEmptyEntry(e))
  if (onlyWritten.value && !q) list = list.filter(written)
  if (q) list = list.filter((e) => norm(haystack(e)).includes(q))
  return list.slice(0, 80)
})
const excerpt = (e: DayEntry) => e.text.replace(/[#*_>-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 160) || e.gratitude.filter(Boolean).join(' · ') || ''
const badges = (e: DayEntry) =>
  [
    sleepMinutes(e.sleep) !== null ? `😴 ${fmtDuration(sleepMinutes(e.sleep))}` : '',
    e.workouts.length ? `🏋️ ${e.workouts.map((w) => w.type).filter(Boolean).join(', ') || e.workouts.length}` : '',
    e.brain.length ? `🧠 ${e.brain.reduce((a, b) => a + (b.minutes ?? 0), 0) || e.brain.length}${e.brain.some((b) => b.minutes) ? '′' : ''}` : '',
    e.solidarity.length ? `🤝 ${e.solidarity.map((x) => x.what).join(', ')}` : '',
  ].filter(Boolean)

const last30 = computed(() => dayRange(addDaysTo(agenda.today, -29), agenda.today))
const moodOf = (d: IsoDay) => MOODS.find((m) => m.value === days.get(d)?.mood) ?? null
const avgMood = computed(() => {
  const v = last30.value.map((d) => days.get(d)?.mood).filter((m): m is NonNullable<typeof m> => !!m)
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
})
const writtenDays = computed(() => last30.value.filter((d) => { const e = days.get(d); return !!e && written(e) }).length)
</script>

<template>
  <div class="jv">
    <section class="panel">
      <h2 class="panel__title">Umore · ultimi 30 giorni</h2>
      <div class="strip" role="img" :aria-label="`Umore degli ultimi 30 giorni, diario scritto in ${writtenDays} giorni`">
        <button v-for="d in last30" :key="d" type="button" class="strip__day" :class="{ has: days.get(d), today: d === agenda.today }" :style="{ background: moodOf(d)?.color }" :title="`${fmtFullDate(d)}${moodOf(d) ? ' · ' + moodOf(d)!.label : ''}`" @click="open(d)" />
      </div>
      <p class="muted small strip__info">{{ writtenDays }} pagine scritte<template v-if="avgMood"> · umore medio {{ MOODS[Math.round(avgMood) - 1].emoji }} {{ avgMood.toFixed(1).replace('.', ',') }}</template></p>
    </section>

    <section class="panel">
      <div class="panel__head">
        <h2 class="panel__title">Pagine</h2>
        <label class="small jv__only"><input v-model="onlyWritten" type="checkbox" /> Solo con diario scritto</label>
      </div>
      <input v-model="query" class="input jv__search" type="search" placeholder="Cerca nel diario, #tag, libri, allenamenti…" aria-label="Cerca nelle pagine" />
      <ul v-if="results.length" class="entries">
        <li v-for="e in results" :key="e.date">
          <button type="button" class="entry" @click="open(e.date)">
            <span class="entry__head">
              <strong>{{ fmtFullDate(e.date) }}</strong>
              <span v-if="e.mood" aria-hidden="true">{{ MOODS[e.mood - 1].emoji }}</span>
            </span>
            <span v-if="excerpt(e)" class="entry__text small">{{ excerpt(e) }}</span>
            <span v-if="badges(e).length" class="entry__badges small">{{ badges(e).join('  ·  ') }}</span>
            <span v-if="e.tags.length" class="entry__tags small">{{ e.tags.map((t) => '#' + t).join(' ') }}</span>
          </button>
        </li>
      </ul>
      <p v-else class="muted small">{{ days.entries.length ? 'Nessuna pagina trovata.' : 'Le pagine che compili in «Oggi» compariranno qui.' }}</p>
    </section>
  </div>
</template>

<style scoped>
.jv { display: flex; flex-direction: column; gap: var(--space-4); }
.strip { display: grid; grid-template-columns: repeat(30, minmax(0, 1fr)); gap: 4px; margin-top: 10px; }
.strip__day { aspect-ratio: 1; max-height: 30px; border-radius: 6px; border: 1px solid var(--border); background: var(--surface-2); cursor: pointer; padding: 0; }
.strip__day.has:not([style*='background']) { background: var(--border-strong); }
.strip__day.today { outline: 2px solid var(--ink); outline-offset: 1px; }
.strip__info { margin-top: 8px; }
.jv__only { display: inline-flex; align-items: center; gap: 6px; color: var(--text-secondary); cursor: pointer; }
.jv__search { width: 100%; margin-bottom: 10px; }
.entries { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
.entry { width: 100%; text-align: left; border: 0; background: none; padding: 10px 12px; border-radius: 12px; cursor: pointer; display: flex; flex-direction: column; gap: 3px; }
.entry:hover { background: var(--surface-2); }
.entry__head { display: flex; justify-content: space-between; gap: 8px; }
.entry__head strong { font-weight: 500; font-size: 0.92rem; }
.entry__text { color: var(--text-secondary); display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.entry__badges { color: var(--text-muted); }
.entry__tags { color: var(--accent); }
@media (max-width: 640px) { .strip { grid-template-columns: repeat(15, minmax(0, 1fr)); } }
</style>
