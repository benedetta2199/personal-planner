/** Obiettivi ↔ tabelle `goals` e `goal_milestones` del database. */
import type { Rows, SyncedModuleDef } from '@/core/db/tableSync'
import { legacyCopy } from '@/core/db/legacyCopy'
import { day, int, isObj, optText, str, text } from '@/core/db/rowHelpers'
import type { Goal, GoalStatus, Milestone } from './domain'
import { normalizeRule } from './autoRules'

export interface GoalsData {
  version: 1
  goals: Goal[]
}

const STATUSES: GoalStatus[] = ['active', 'paused', 'done']

export const emptyGoals = (): GoalsData => ({ version: 1, goals: [] })

export function normalizeGoals(raw: unknown): GoalsData | null {
  if (!isObj(raw) || !Array.isArray(raw.goals)) return null
  return { version: 1, goals: raw.goals as Goal[] }
}

/** Righe da salvare: sempre tutte le colonne, valori di riserva fissi (stesso stato → stesse righe). */
export function goalsToRows(s: GoalsData): Rows {
  return {
    goals: s.goals.map((g) => ({
      id: g.id,
      title: text(g.title, 300, 'Obiettivo'),
      area: g.area || 'altro',
      why: optText(g.why),
      description: optText(g.description),
      link: optText(g.link),
      target_on: day(g.targetDate),
      manual_progress: int(g.manualProgress, 0, 100) ?? 0,
      status: STATUSES.includes(g.status) ? g.status : 'active',
      created_at: g.createdAt || '2000-01-01T00:00:00Z',
      completed_at: g.completedAt || null,
      auto_rule: normalizeRule(g.auto),
    })),
    goal_milestones: s.goals.flatMap((g) =>
      g.milestones.map((m, i) => ({
        id: m.id || `${g.id}-${i}`,
        goal_id: g.id,
        position: i,
        title: text(m.title, 300, 'Tappa'),
        due_on: day(m.due),
        done: !!m.done,
      })),
    ),
  }
}

export function goalsFromRows(rows: Rows): GoalsData {
  const milestones = new Map<string, (Milestone & { position: number })[]>()
  for (const r of rows.goal_milestones ?? []) {
    const list = milestones.get(str(r.goal_id)) ?? []
    list.push({ id: str(r.id), title: str(r.title), due: day(r.due_on), done: !!r.done, position: Number(r.position ?? 0) })
    milestones.set(str(r.goal_id), list)
  }
  const goals: Goal[] = [...(rows.goals ?? [])]
    .sort((a, b) => str(a.created_at).localeCompare(str(b.created_at)) || str(a.id).localeCompare(str(b.id)))
    .map((r) => ({
      id: str(r.id),
      title: str(r.title),
      area: str(r.area) || 'altro',
      ...(r.why ? { why: str(r.why) } : {}),
      ...(r.description ? { description: str(r.description) } : {}),
      ...(r.link ? { link: str(r.link) } : {}),
      targetDate: day(r.target_on),
      milestones: (milestones.get(str(r.id)) ?? []).sort((a, b) => a.position - b.position).map(({ position: _, ...m }) => m),
      manualProgress: Number(r.manual_progress ?? 0),
      status: (r.status as GoalStatus) ?? 'active',
      createdAt: str(r.created_at),
      completedAt: r.completed_at ? str(r.completed_at) : null,
      ...(normalizeRule(r.auto_rule) ? { auto: normalizeRule(r.auto_rule) } : {}),
    }))
  return { version: 1, goals }
}

/** Aggiunge gli obiettivi che mancano (con le loro tappe), senza toccare quelli già presenti. */
export function mergeGoals(base: GoalsData, extra: GoalsData): GoalsData {
  const known = new Set(base.goals.map((g) => g.id))
  return { version: 1, goals: [...base.goals, ...extra.goals.filter((g) => !known.has(g.id))] }
}

export const goalsSync: SyncedModuleDef<GoalsData> = {
  id: 'goals',
  tables: [
    { name: 'goals', key: ['id'] },
    { name: 'goal_milestones', key: ['id'] },
  ],
  empty: emptyGoals,
  toRows: goalsToRows,
  fromRows: goalsFromRows,
  normalize: normalizeGoals,
  merge: mergeGoals,
  legacy: legacyCopy('gp.goals.v1', 'goals', normalizeGoals),
}
