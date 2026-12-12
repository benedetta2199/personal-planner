/** Agenda ↔ tabelle `commitments` e `commitment_completions` del database. */
import type { Rows, SyncedModuleDef } from '@/core/db/tableSync'
import { legacyCopy } from '@/core/db/legacyCopy'
import { day, int, isObj, optText, str, text, weekdays } from '@/core/db/rowHelpers'
import type { Commitment, CommitmentKind, Completion, RepeatUnit, ScheduleMode } from '../domain/recurrence'

export interface AgendaData {
  version: 1
  commitments: Commitment[]
  completions: Completion[]
}

const UNITS: RepeatUnit[] = ['none', 'day', 'week', 'halfmonth', 'month', 'year']
const completionKey = (x: { commitmentId: string; due: string }) => `${x.commitmentId}|${x.due}`

export const emptyAgenda = (): AgendaData => ({ version: 1, commitments: [], completions: [] })

export function normalizeAgenda(raw: unknown): AgendaData | null {
  if (!isObj(raw) || !Array.isArray(raw.commitments) || !Array.isArray(raw.completions)) return null
  return { version: 1, commitments: raw.commitments as Commitment[], completions: raw.completions as Completion[] }
}

/** Righe da salvare: sempre tutte le colonne, valori di riserva fissi (stesso stato → stesse righe). */
export function agendaToRows(s: AgendaData): Rows {
  const ids = new Set(s.commitments.map((c) => c.id))
  const seen = new Set<string>()
  return {
    commitments: s.commitments.map((c) => {
      const start = day(c.start) ?? '2000-01-01'
      const end = day(c.end)
      return {
        id: c.id,
        kind: c.kind === 'event' ? 'event' : 'task',
        title: text(c.title, 300, 'Impegno'),
        category: str(c.category),
        notes: optText(c.notes),
        start_on: start,
        end_on: end && end >= start ? end : null,
        repeat_unit: UNITS.includes(c.repeat?.unit) ? c.repeat.unit : 'none',
        repeat_every: int(c.repeat?.every, 1, 10000) ?? 1,
        repeat_weekdays: weekdays(c.repeat?.weekdays),
        mode: c.mode === 'afterDone' ? 'afterDone' : 'fixed',
        remind_days: int(c.remindDays, 0, 10000) ?? 0,
        until_on: day(c.until),
        paused: !!c.paused,
        created_at: c.createdAt || `${start}T00:00:00Z`,
      }
    }),
    // Solo i completamenti di impegni esistenti, una volta per scadenza.
    commitment_completions: s.completions
      .filter((x) => ids.has(x.commitmentId) && day(x.due) && !seen.has(completionKey(x)) && seen.add(completionKey(x)))
      .map((x) => ({ commitment_id: x.commitmentId, due_on: x.due, done_on: day(x.doneOn) ?? x.due })),
  }
}

export function agendaFromRows(rows: Rows): AgendaData {
  const commitments: Commitment[] = [...(rows.commitments ?? [])]
    .sort((a, b) => str(a.created_at).localeCompare(str(b.created_at)) || str(a.id).localeCompare(str(b.id)))
    .map((r) => {
      const wd = weekdays(r.repeat_weekdays)
      return {
        id: str(r.id),
        kind: (r.kind as CommitmentKind) ?? 'task',
        title: str(r.title),
        category: str(r.category),
        ...(r.notes ? { notes: str(r.notes) } : {}),
        start: str(r.start_on),
        end: day(r.end_on),
        repeat: { unit: (r.repeat_unit as RepeatUnit) ?? 'none', every: Number(r.repeat_every ?? 1), ...(wd.length ? { weekdays: wd } : {}) },
        mode: (r.mode as ScheduleMode) ?? 'fixed',
        remindDays: Number(r.remind_days ?? 0),
        until: day(r.until_on),
        paused: !!r.paused,
        createdAt: str(r.created_at),
      }
    })
  const completions: Completion[] = [...(rows.commitment_completions ?? [])]
    .map((r) => ({ commitmentId: str(r.commitment_id), due: str(r.due_on), doneOn: str(r.done_on) }))
    .sort((a, b) => a.due.localeCompare(b.due) || a.commitmentId.localeCompare(b.commitmentId))
  return { version: 1, commitments, completions }
}

/** Aggiunge impegni e completamenti che mancano, senza toccare quelli già presenti. */
export function mergeAgenda(base: AgendaData, extra: AgendaData): AgendaData {
  const ids = new Set(base.commitments.map((c) => c.id))
  const commitments = [...base.commitments, ...extra.commitments.filter((c) => !ids.has(c.id))]
  const done = new Set(base.completions.map(completionKey))
  return { version: 1, commitments, completions: [...base.completions, ...extra.completions.filter((x) => !done.has(completionKey(x)))] }
}

export const agendaSync: SyncedModuleDef<AgendaData> = {
  id: 'agenda',
  tables: [
    { name: 'commitments', key: ['id'] },
    { name: 'commitment_completions', key: ['commitment_id', 'due_on'] },
  ],
  empty: emptyAgenda,
  toRows: agendaToRows,
  fromRows: agendaFromRows,
  normalize: normalizeAgenda,
  merge: mergeAgenda,
  legacy: legacyCopy('gp.agenda.v1', 'agenda', normalizeAgenda),
}
