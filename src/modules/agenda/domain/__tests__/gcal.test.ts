import { describe, expect, it } from 'vitest'
import { eventHash, eventsHash, googleEventsOn, googleSpan, isPlannerEvent, plannerEvents, type GoogleEvent } from '../gcal'
import type { Commitment } from '../recurrence'

const make = (over: Partial<Commitment>): Commitment => ({
  id: 'c1',
  title: 'Bollo auto',
  category: 'car',
  start: '2027-01-31',
  repeat: { unit: 'year', every: 1 },
  mode: 'fixed',
  remindDays: 7,
  createdAt: '2026-01-01T00:00:00Z',
  ...over,
})

describe('plannerEvents', () => {
  it('impegno fisso: evento di un giorno intero ricorrente con promemoria', () => {
    const [e] = plannerEvents([make({})], [], '2026-12-14')
    expect(e.key).toBe('c1')
    expect(e.start).toBe('2027-01-31')
    expect(e.end).toBe('2027-02-01')
    expect(e.rrule).toBe('FREQ=YEARLY')
    expect(e.remindMinutes).toBe(7 * 24 * 60)
    expect(e.summary).toContain('Bollo auto')
    expect(isPlannerEvent(e)).toBe(true)
  })

  it('senza categoria: niente emoji né etichetta di categoria', () => {
    const [e] = plannerEvents([make({ category: '' })], [], '2026-12-14')
    expect(e.summary).toBe('Bollo auto')
    expect(e.description).toBe('Task · dal Growth Planner')
    const [withCat] = plannerEvents([make({ category: 'casa' })], [], '2026-12-14')
    expect(withCat.summary).toBe('🏠 Bollo auto')
    expect(withCat.description).toBe('Task · Casa · dal Growth Planner')
  })

  it('evento su più giorni: la fine è il giorno dopo l’ultimo', () => {
    const [e] = plannerEvents([make({ kind: 'event', start: '2027-03-01', end: '2027-03-03', repeat: { unit: 'none', every: 1 } })], [], '2026-12-14')
    expect(e.end).toBe('2027-03-04')
    expect(e.rrule).toBeNull()
  })

  it('«dal completamento»: un evento solo alla prossima scadenza, che si sposta quando lo fai', () => {
    const c = make({ start: '2026-06-01', repeat: { unit: 'month', every: 6 }, mode: 'afterDone' })
    const before = plannerEvents([c], [], '2026-12-14')[0]
    expect(before.rrule).toBeNull()
    expect(before.start).toBe('2026-06-01')
    const after = plannerEvents([c], [{ commitmentId: 'c1', due: '2026-06-01', doneOn: '2026-12-10' }], '2026-12-14')[0]
    expect(after.start).toBe('2027-06-10')
    expect(eventHash(after)).not.toBe(eventHash(before))
  })

  it('salta gli impegni in pausa; promemoria al massimo 4 settimane', () => {
    const list = plannerEvents([make({ id: 'a', paused: true }), make({ id: 'b', remindDays: 60 })], [], '2026-12-14')
    expect(list.map((e) => e.key)).toEqual(['b'])
    expect(list[0].remindMinutes).toBe(28 * 24 * 60)
  })

  it('impronta stabile: stesso contenuto, stessa impronta', () => {
    const a = plannerEvents([make({ id: 'x' }), make({ id: 'y' })], [], '2026-12-14')
    const b = plannerEvents([make({ id: 'y' }), make({ id: 'x' })], [], '2026-12-14')
    expect(eventsHash(a)).toBe(eventsHash(b))
  })
})

describe('isPlannerEvent', () => {
  const ok = plannerEvents([make({})], [], '2026-12-14')[0]
  it('rifiuta dati malformati', () => {
    expect(isPlannerEvent({ ...ok, start: '31/01/2027' })).toBe(false)
    expect(isPlannerEvent({ ...ok, end: ok.start })).toBe(false)
    expect(isPlannerEvent({ ...ok, rrule: 'FREQ=DAILY\nX-EVIL:1' })).toBe(false)
    expect(isPlannerEvent({ ...ok, remindMinutes: -5 })).toBe(false)
    expect(isPlannerEvent(null)).toBe(false)
  })
})

describe('googleSpan', () => {
  it('giorno intero: la fine di Google è esclusiva', () => {
    expect(googleSpan({ date: '2026-12-14' }, { date: '2026-12-15' })).toEqual({ start: '2026-12-14', end: '2026-12-14', time: null, endTime: null })
    expect(googleSpan({ date: '2026-12-14' }, { date: '2026-12-17' })?.end).toBe('2026-12-16')
  })
  it('a orario: giorno e ora dal testo, mezzanotte chiude il giorno prima', () => {
    expect(googleSpan({ dateTime: '2026-12-14T10:30:00+01:00' }, { dateTime: '2026-12-14T11:15:00+01:00' })).toEqual({ start: '2026-12-14', end: '2026-12-14', time: '10:30', endTime: '11:15' })
    expect(googleSpan({ dateTime: '2026-12-14T22:00:00+01:00' }, { dateTime: '2026-12-15T00:00:00+01:00' })?.end).toBe('2026-12-14')
    expect(googleSpan({ dateTime: '2026-12-14T22:00:00+01:00' }, { dateTime: '2026-12-15T02:00:00+01:00' })?.end).toBe('2026-12-15')
  })
})

describe('googleEventsOn', () => {
  const ev = (over: Partial<GoogleEvent>): GoogleEvent => ({ id: Math.random().toString(), calendar: 'Lavoro', color: '#039be5', title: 'X', start: '2026-12-14', end: '2026-12-14', time: null, endTime: null, location: null, link: null, ...over })
  it('prima i giorni interi, poi per ora; anche gli eventi su più giorni', () => {
    const list = [ev({ title: 'Pranzo', time: '13:00' }), ev({ title: 'Riunione', time: '09:00' }), ev({ title: 'Ferie', start: '2026-12-10', end: '2026-12-20' }), ev({ title: 'Domani', start: '2026-12-15', end: '2026-12-15' })]
    expect(googleEventsOn(list, '2026-12-14').map((e) => e.title)).toEqual(['Ferie', 'Riunione', 'Pranzo'])
  })
})
