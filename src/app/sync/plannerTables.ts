/**
 * Tabelle leggibili scritte sul foglio Google per ogni modulo del planner.
 * Sono solo una vista dei dati: l'app rilegge dalla copia completa nella scheda nascosta.
 */
import type { IsoDay } from '@/core/utils/dates'
import { extraDays, isEvent, nextDue, recurrenceLabel, type Commitment, type Completion } from '@/modules/agenda/domain/recurrence'
import { categoryOf } from '@/modules/agenda/domain/catalog'
import { areaOf, goalProgress, nextMilestone, type Goal } from '@/modules/goals/domain'
import { bestStreak, completionRate, frequencyLabel, isPeriodic, streak, streakUnit, type Habit } from '@/modules/habits/domain'
import { FOOD_FLAGS, MOODS, filledSections, fmtDuration, isEmptyEntry, normalizeEntry, sleepMinutes, type DayEntry } from '@/modules/agenda/domain/daylog'

export type Cell = string | number | { $date: string }
export type Tables = Record<string, Cell[][]>

const day = (d: IsoDay | null | undefined): Cell => (d ? { $date: d } : '')
const yesNo = (v: boolean | undefined) => (v ? 'Sì' : 'No')
const GOAL_STATUS: Record<Goal['status'], string> = { active: 'Attivo', paused: 'In pausa', done: 'Raggiunto' }

export function agendaTables(data: { commitments: Commitment[]; completions: Completion[] }, today: IsoDay): Tables {
  const titles = new Map(data.commitments.map((c) => [c.id, c.title]))
  const lastDone = new Map<string, IsoDay>()
  for (const x of data.completions) if ((lastDone.get(x.commitmentId) ?? '') < x.doneOn) lastDone.set(x.commitmentId, x.doneOn)

  const commitments = [...data.commitments]
    .map((c) => ({ c, next: c.paused ? null : nextDue(c, data.completions, today) }))
    .sort((a, b) => (a.next ?? '9999').localeCompare(b.next ?? '9999') || a.c.title.localeCompare(b.c.title, 'it'))

  return {
    Scadenze: [
      ['Impegno', 'Tipo', 'Categoria', 'Prossima scadenza', 'Durata (giorni)', 'Cadenza', 'Calcolo', 'Preavviso (giorni)', 'Ultima volta', 'Fine ripetizione', 'In pausa', 'Note', 'ID'],
      ...commitments.map(({ c, next }) => [
        c.title,
        isEvent(c) ? 'Evento' : 'Task',
        categoryOf(c.category).label,
        day(next),
        extraDays(c) + 1,
        recurrenceLabel(c.repeat, c.start),
        c.repeat.unit === 'none' || isEvent(c) ? '' : c.mode === 'afterDone' ? 'Dal completamento' : 'Date fisse',
        c.remindDays,
        day(lastDone.get(c.id)),
        day(c.until),
        yesNo(c.paused),
        c.notes ?? '',
        c.id,
      ]),
    ],
    'Scadenze completate': [
      ['Scadenza', 'Impegno', 'Fatto il'],
      ...[...data.completions]
        .sort((a, b) => b.doneOn.localeCompare(a.doneOn) || b.due.localeCompare(a.due))
        .map((x) => [day(x.due), titles.get(x.commitmentId) ?? '(impegno eliminato)', day(x.doneOn)]),
    ],
  }
}

export function goalsTables(data: { goals: Goal[] }): Tables {
  const goals = [...data.goals].sort((a, b) => (a.targetDate ?? '9999').localeCompare(b.targetDate ?? '9999'))
  return {
    Obiettivi: [
      ['Obiettivo', 'Area', 'Stato', 'Scadenza', 'Avanzamento %', 'Tappe fatte', 'Prossima tappa', 'Data prossima tappa', 'Perché', 'Descrizione', 'Link', 'ID'],
      ...goals.map((g) => {
        const next = nextMilestone(g)
        return [
          g.title,
          areaOf(g.area).label,
          GOAL_STATUS[g.status] ?? g.status,
          day(g.targetDate),
          Math.round(goalProgress(g) * 100),
          g.milestones.length ? `${g.milestones.filter((m) => m.done).length}/${g.milestones.length}` : '',
          next?.title ?? '',
          day(next?.due),
          g.why ?? '',
          g.description ?? '',
          g.link ?? '',
          g.id,
        ]
      }),
    ],
    'Obiettivi - tappe': [
      ['Obiettivo', 'Tappa', 'Scadenza', 'Completata'],
      ...goals.flatMap((g) => g.milestones.map((m) => [g.title, m.title, day(m.due), yesNo(m.done)])),
    ],
  }
}

export function habitsTables(data: { habits: Habit[]; log: Record<string, IsoDay[]> }, today: IsoDay): Tables {
  const names = new Map(data.habits.map((h) => [h.id, `${h.emoji} ${h.name}`]))
  const log = Object.entries(data.log).flatMap(([id, days]) => days.map((d) => [d, names.get(id) ?? '(abitudine eliminata)'] as const))
  return {
    Abitudini: [
      ['Abitudine', 'Cadenza', 'Dal', 'Serie attuale', 'Serie migliore', '% ultimi 30 giorni', 'Archiviata', 'ID'],
      ...data.habits.map((h) => {
        const done = new Set(data.log[h.id] ?? [])
        const rate = completionRate(h, done, today)
        const s = streak(h, done, today)
        const b = bestStreak(h, done, today)
        return [
          `${h.emoji} ${h.name}`,
          frequencyLabel(h),
          day(h.createdAt),
          isPeriodic(h) ? `${s} ${streakUnit(h, s)}` : s,
          isPeriodic(h) ? `${b} ${streakUnit(h, b)}` : b,
          rate === null ? '' : Math.round(rate * 100),
          yesNo(h.archived),
          h.id,
        ]
      }),
    ],
    'Abitudini - registro': [
      ['Data', 'Abitudine'],
      ...log.sort((a, b) => b[0].localeCompare(a[0]) || a[1].localeCompare(b[1], 'it')).map(([d, name]) => [day(d), name]),
    ],
  }
}

const INTENSITY = ['', 'leggero', 'medio', 'intenso']
const mins = (n: number | null) => (n ? ` ${n} min` : '')
const note = (s: string) => (s.trim() ? ` – ${s.trim()}` : '')
const total = (list: { minutes: number | null }[]) => list.reduce((a, x) => a + (x.minutes ?? 0), 0) || ''

/** Pagine del giorno: «Diario» (testo) e «Benessere» (parametri psicofisici), una riga per giorno. */
export function journalTables(data: { entries: Record<IsoDay, DayEntry> }): Tables {
  const entries = Object.values(data.entries)
    .map((e) => normalizeEntry(e))
    .filter((e) => !isEmptyEntry(e))
    .sort((a, b) => b.date.localeCompare(a.date))
  const moodOf = (e: DayEntry) => {
    const mood = MOODS.find((m) => m.value === e.mood)
    return mood ? `${mood.emoji} ${mood.label}` : ''
  }
  return {
    Diario: [
      ['Data', 'Umore', 'Testo', 'Gratitudine', 'Tag'],
      ...entries
        .filter((e) => filledSections(e).has('journal'))
        .map((e) => [day(e.date), moodOf(e), e.text, e.gratitude.filter((g) => g.trim()).join('\n'), e.tags.join(', ')]),
    ],
    Benessere: [
      [
        'Data', 'Umore', 'Punteggio sonno', 'Ora nanna', 'Sveglia', 'Ore di sonno', 'Allenamento', 'Minuti allenamento',
        'Segnali alimentazione', 'Acqua (bicchieri)', 'Alimentazione', 'Brain', 'Minuti brain',
        'Cura di sé', 'Solidarietà', 'Minuti solidarietà',
      ],
      ...entries.map((e) => {
        const sleep = sleepMinutes(e.sleep)
        return [
          day(e.date),
          moodOf(e),
          e.sleep.score ?? '',
          e.sleep.bedtime ?? '',
          e.sleep.wake ?? '',
          sleep === null ? '' : fmtDuration(sleep),
          e.workouts.map((w) => `${w.type || 'Allenamento'}${mins(w.minutes)}${w.intensity ? ` (${INTENSITY[w.intensity]})` : ''}${note(w.notes)}`).join('\n'),
          total(e.workouts),
          FOOD_FLAGS.filter((f) => e.food.flags.includes(f.id)).map((f) => f.label).join(', '),
          e.food.water ?? '',
          e.food.notes.trim(),
          e.brain.map((b) => `${b.category || 'Altro'}${b.title ? `: ${b.title}` : ''}${mins(b.minutes)}${note(b.notes)}`).join('\n'),
          total(e.brain),
          e.care.join(', '),
          e.solidarity.map((x) => `${x.what}${mins(x.minutes)}${note(x.notes)}`).join('\n'),
          total(e.solidarity),
        ]
      }),
    ],
  }
}
