import { describe, expect, it } from 'vitest'
import { DATA_TAB, handlePlannerLegacy, parseStore } from './plannerLegacy.js'

const env = {
  APP_ACCESS_TOKEN: 'tok',
  APPS_SCRIPT_URL: 'https://script.google.com/macros/s/AKfy-test/exec',
  APPS_SCRIPT_SECRET: 's',
  PLANNER_SHEET_ID: 'https://docs.google.com/spreadsheets/d/planner-id-1234567890/edit#gid=0',
}

/** Righe della scheda nascosta come le scriveva la vecchia app: metadati, poi JSON a blocchi da 10 caratteri. */
function storeRows(modules: Record<string, unknown>): string[][] {
  const json = JSON.stringify({ modules })
  const chunks = json.match(/.{1,10}/g) ?? []
  return [[JSON.stringify({ format: 1, chunks: chunks.length })], ...chunks.map((c) => [c])]
}

function bridge(reply: (req: Record<string, unknown>) => unknown) {
  const calls: Record<string, unknown>[] = []
  const fetchImpl = (async (_u: string | URL | Request, init?: RequestInit) => {
    const req = JSON.parse(String(init?.body)) as Record<string, unknown>
    calls.push(req)
    return new Response(JSON.stringify(reply(req)))
  }) as typeof fetch
  return { calls, fetchImpl }
}

describe('parseStore', () => {
  it('ricompone i blocchi e tiene solo i moduli del planner', () => {
    const rows = storeRows({
      habits: { updatedAt: '2026-12-01T10:00:00.000Z', data: { version: 1, habits: [{ id: 'h1' }], log: {} } },
      finanze: { updatedAt: '2026-12-01T10:00:00.000Z', data: {} },
    })
    expect(parseStore(rows)).toEqual({ habits: { updatedAt: '2026-12-01T10:00:00.000Z', data: { version: 1, habits: [{ id: 'h1' }], log: {} } } })
  })
  it('scheda vuota: nessun modulo', () => {
    expect(parseStore([])).toEqual({})
  })
  it('dati rovinati: errore chiaro', () => {
    expect(() => parseStore([['{"chunks":1}'], ['{rotto']])).toThrow(/non è leggibile/)
  })
})

describe('handlePlannerLegacy', () => {
  it('legge la scheda nascosta del foglio del planner, senza crearla né scriverci', async () => {
    const b = bridge(() => ({ ok: true, rows: storeRows({ goals: { updatedAt: '2026-12-01T10:00:00.000Z', data: { version: 1, goals: [] } } }) }))
    const res = await handlePlannerLegacy({ method: 'GET', authorization: 'Bearer tok', env, fetchImpl: b.fetchImpl })
    expect(res).toEqual({ status: 200, body: { ok: true, modules: { goals: { updatedAt: '2026-12-01T10:00:00.000Z', data: { version: 1, goals: [] } } } } })
    expect(b.calls).toHaveLength(1)
    expect(b.calls[0]).toMatchObject({ action: 'table.read', spreadsheetId: 'planner-id-1234567890', tab: DATA_TAB })
    expect(b.calls[0].create).toBeUndefined()
  })
  it('scheda mai creata: niente da importare', async () => {
    const b = bridge(() => ({ ok: false, code: 'script_error', message: `Scheda non trovata: ${DATA_TAB}` }))
    expect((await handlePlannerLegacy({ method: 'GET', authorization: 'Bearer tok', env, fetchImpl: b.fetchImpl })).body).toEqual({ ok: true, modules: {} })
  })
  it('senza foglio del planner configurato: niente da importare', async () => {
    const { PLANNER_SHEET_ID: _, ...noSheet } = env
    expect((await handlePlannerLegacy({ method: 'GET', authorization: 'Bearer tok', env: noSheet })).body).toEqual({ ok: true, modules: {} })
  })
  it('richiede il token e il metodo GET', async () => {
    expect((await handlePlannerLegacy({ method: 'GET', authorization: 'Bearer altro', env })).status).toBe(401)
    expect((await handlePlannerLegacy({ method: 'POST', authorization: 'Bearer tok', env })).status).toBe(405)
  })
})
