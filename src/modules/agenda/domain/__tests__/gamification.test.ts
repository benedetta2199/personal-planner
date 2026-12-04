import { describe, expect, it } from 'vitest'
import { blankEntry, type DayEntry } from '../daylog.js'
import { badgeProgress, bestStreak, computeGame, currentStreak, levelOf, questsOf, scoreDay, unlockedIds, XP, xpForLevel } from '../gamification.js'

const entry = (date: string, patch: Partial<DayEntry> = {}): DayEntry => ({ ...blankEntry(date), ...patch })
const sleepy = (date: string) => entry(date, { sleep: { score: 80, bedtime: '23:00', wake: '07:00' }, mood: 4, care: ['Shampoo'] })

describe('missioni', () => {
  it('sono sempre le stesse per lo stesso giorno, tre e di gruppi diversi', () => {
    const a = questsOf('2026-12-05')
    expect(a.map((q) => q.id)).toEqual(questsOf('2026-12-05').map((q) => q.id))
    expect(a).toHaveLength(3)
    expect(new Set(a.map((q) => q.group)).size).toBe(3)
  })

  it('cambiano da un giorno all’altro (almeno in una settimana)', () => {
    const sets = new Set(['01', '02', '03', '04', '05', '06', '07'].map((d) => questsOf(`2026-12-${d}`).map((q) => q.id).join()))
    expect(sets.size > 1).toBe(true)
  })
})

describe('punti del giorno', () => {
  it('somma sezioni, task, abitudini e missioni', () => {
    const s = scoreDay('2026-12-01', sleepy('2026-12-01'), { tasks: 2, habits: 3 })
    expect(s.sections).toBe(3)
    expect(s.xp.sections).toBe(3 * XP.section)
    expect(s.xp.tasks).toBe(2 * XP.task)
    expect(s.xp.habits).toBe(3 * XP.habit)
    expect(s.xp.total).toBe(s.xp.sections + s.xp.tasks + s.xp.habits + s.xp.quests)
    expect(s.active).toBe(true)
  })

  it('una giornata vuota vale zero e non è attiva', () => {
    const s = scoreDay('2026-12-01', null, { tasks: 0, habits: 0 })
    expect(s.xp.total).toBe(0)
    expect(s.active).toBe(false)
  })
})

describe('serie', () => {
  const game = computeGame({
    entries: { '2026-12-01': sleepy('2026-12-01'), '2026-12-02': sleepy('2026-12-02'), '2026-12-04': sleepy('2026-12-04'), '2026-12-05': sleepy('2026-12-05') },
    taskDays: ['2026-12-20'],
    habitDays: [],
    goalsReached: 1,
    milestonesDone: 2,
  })

  it('conta le giornate attive consecutive; oggi non ancora attivo non spezza la serie', () => {
    expect(currentStreak(game.days, '2026-12-05')).toEqual({ days: 2, todayDone: true })
    expect(currentStreak(game.days, '2026-12-06')).toEqual({ days: 2, todayDone: false })
    expect(currentStreak(game.days, '2026-12-07')).toEqual({ days: 0, todayDone: false })
  })

  it('un giorno senza attività spezza la serie; un task vale 10 XP più l’eventuale missione', () => {
    expect(game.days.has('2026-12-03')).toBe(false)
    expect(bestStreak(game.days)).toBe(2)
    const t = game.days.get('2026-12-20')!
    expect(t.xp.total).toBe(XP.task + t.xp.quests)
  })

  it('include obiettivi e tappe nei punti totali', () => {
    const days = [...game.days.values()].reduce((n, d) => n + d.xp.total, 0)
    expect(game.totalXp).toBe(days + XP.goal + 2 * XP.milestone)
    expect(game.stats.tasks).toBe(1)
    expect(game.stats.goodNights).toBe(4)
    expect(game.stats.careDays).toBe(4)
  })
})

describe('livelli e medaglie', () => {
  it('calcola livello e avanzamento', () => {
    expect(xpForLevel(1)).toBe(0)
    expect(xpForLevel(2)).toBe(100)
    expect(xpForLevel(3)).toBe(300)
    expect(levelOf(0).level).toBe(1)
    expect(levelOf(99).level).toBe(1)
    expect(levelOf(100).level).toBe(2)
    expect(levelOf(200).progress).toBe(0.5)
    expect(levelOf(xpForLevel(12)).title).toBe('Leggenda 3')
  })

  it('assegna i gradi delle medaglie', () => {
    const stats = computeGame({ entries: {}, taskDays: Array(12).fill('2026-12-01'), habitDays: [], goalsReached: 0, milestonesDone: 0 }).stats
    const tasks = badgeProgress(stats).find((b) => b.family.id === 'tasks')!
    expect(tasks.tier).toBe(1)
    expect(tasks.next).toBe(50)
    expect(unlockedIds(badgeProgress(stats))).toEqual(['tasks:1'])
  })
})
