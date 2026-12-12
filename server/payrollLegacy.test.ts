import { describe, expect, it } from 'vitest'
import { handlePayrollLegacy, parseYears } from './payrollLegacy.js'

const env = { APP_ACCESS_TOKEN: 'tok' }

describe('parseYears', () => {
  it('tiene solo anni plausibili, senza doppioni, in ordine', () => {
    const now = new Date('2026-12-12')
    expect(parseYears('2026, 2025,2026,1999,2031,abc', now)).toEqual([2025, 2026])
    expect(parseYears(null, now)).toEqual([])
  })
})

describe('handlePayrollLegacy', () => {
  it('senza cartella Drive configurata: nessun cedolino da importare', async () => {
    const res = await handlePayrollLegacy({ method: 'GET', authorization: 'Bearer tok', env, query: new URLSearchParams('years=2026') })
    expect(res).toEqual({ status: 200, body: { ok: true, payslips: [] } })
  })
  it('richiede il token e il metodo GET', async () => {
    expect((await handlePayrollLegacy({ method: 'GET', authorization: 'Bearer no', env, query: new URLSearchParams() })).status).toBe(401)
    expect((await handlePayrollLegacy({ method: 'POST', authorization: 'Bearer tok', env, query: new URLSearchParams() })).status).toBe(405)
  })
})
