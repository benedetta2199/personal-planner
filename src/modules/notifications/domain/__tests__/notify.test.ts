import { describe, expect, it } from 'vitest'
import type { Commitment } from '../../../agenda/domain/recurrence'
import { deadlinesMessage, defaultPrefs, dueSlots, localNow, normalizePrefs, tasksMessage, waterMessage, type NotifyPrefs } from '../notify'

const task = (over: Partial<Commitment> & Pick<Commitment, 'id' | 'title' | 'start'>): Commitment => ({
  kind: 'task',
  category: '',
  repeat: { unit: 'none', every: 1 },
  mode: 'fixed',
  remindDays: 0,
  createdAt: '2026-01-01T00:00:00Z',
  ...over,
})

const at = (day: string, time: string) => ({ day, minutes: Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) })
const prefs = (over: Partial<NotifyPrefs> = {}): NotifyPrefs => ({ ...defaultPrefs(), ...over })

describe('preferenze', () => {
  it('completa e corregge i valori non validi', () => {
    const p = normalizePrefs({ timeZone: 'Marte/Base', water: { on: false, from: '25:00', to: '08:00', everyMinutes: 7, target: 99 }, deadlines: { daysBefore: [1, 1, 5, 30] } })
    expect(p.timeZone).toBe('Europe/Rome')
    expect(p.water).toEqual({ on: false, from: '09:00', to: '21:00', everyMinutes: 120, target: 8 })
    expect(p.deadlines.daysBefore).toEqual([30, 1])
    expect(normalizePrefs(null)).toEqual(defaultPrefs())
  })

  it('legge l’ora locale nel fuso dell’utente (anche a cavallo della mezzanotte UTC)', () => {
    expect(localNow(new Date('2026-12-22T23:30:00Z'), 'Europe/Rome')).toEqual({ day: '2026-12-23', minutes: 30 })
    expect(localNow(new Date('2026-07-01T08:05:00Z'), 'Europe/Rome')).toEqual({ day: '2026-07-01', minutes: 10 * 60 + 5 })
  })
})

describe('promemoria dovuti', () => {
  const water = (time: string, sent: string[] = []) => dueSlots(prefs({ tasks: { on: false, at: '08:00' }, deadlines: { on: false, at: '09:00', daysBefore: [] } }), at('2026-12-22', time), new Set(sent))

  it('acqua: un promemoria per ogni orario della serie, solo entro la sua finestra', () => {
    expect(water('08:59')).toEqual([])
    expect(water('09:00')).toEqual([{ kind: 'water', key: 'water:2026-12-22:09:00' }])
    expect(water('11:20')).toEqual([{ kind: 'water', key: 'water:2026-12-22:11:00' }])
    expect(water('12:30')).toEqual([]) // finestra di 11:00 passata, 13:00 non ancora arrivata
    expect(water('21:10')).toEqual([{ kind: 'water', key: 'water:2026-12-22:21:00' }])
    expect(water('22:30')).toEqual([])
  })

  it('non ripete quelli già inviati', () => {
    expect(water('11:20', ['water:2026-12-22:11:00'])).toEqual([])
  })

  it('riepiloghi del giorno: dall’orario scelto per tre ore', () => {
    const p = prefs({ water: { ...defaultPrefs().water, on: false } })
    expect(dueSlots(p, at('2026-12-22', '07:59'), new Set())).toEqual([])
    expect(dueSlots(p, at('2026-12-22', '09:05'), new Set()).map((s) => s.key)).toEqual(['tasks:2026-12-22', 'deadlines:2026-12-22'])
    expect(dueSlots(p, at('2026-12-22', '09:05'), new Set(['tasks:2026-12-22'])).map((s) => s.key)).toEqual(['deadlines:2026-12-22'])
    expect(dueSlots(p, at('2026-12-22', '12:30'), new Set())).toEqual([])
  })
})

describe('testo delle notifiche', () => {
  it('acqua: niente notifica se l’obiettivo è raggiunto', () => {
    expect(waterMessage(8, 8, '2026-12-22')).toBeNull()
    expect(waterMessage(3, 8, '2026-12-22')?.body).toBe('Finora 3 bicchieri su 8: ne mancano 5.')
    expect(waterMessage(null, 8, '2026-12-22')?.body).toContain('non hai ancora segnato')
  })

  it('acqua: apre l’alimentazione e ha il pulsante del bicchiere', () => {
    expect(waterMessage(3, 8, '2026-12-22')).toMatchObject({
      url: '/agenda?sezione=food',
      actions: [{ title: '💧 Bevuto un bicchiere', act: { kind: 'water', day: '2026-12-22' } }],
    })
  })

  it('task di oggi, in ritardo e in pausa', () => {
    const list = [
      task({ id: 'a', title: 'Bolletta', start: '2026-12-22' }),
      task({ id: 'b', title: 'Revisione', start: '2026-12-10' }),
      task({ id: 'c', title: 'In pausa', start: '2026-12-22', paused: true }),
      task({ id: 'd', title: 'Fatto', start: '2026-12-22' }),
      task({ id: 'e', title: 'Compleanno', start: '2026-12-22', kind: 'event' }),
    ]
    const msg = tasksMessage(list, [{ commitmentId: 'd', due: '2026-12-22', doneOn: '2026-12-22' }], '2026-12-22')
    expect(msg).toMatchObject({ title: '📋 Oggi: 1 task per oggi, 1 in ritardo, 1 evento', url: '/agenda?sezione=impegni' })
    expect(msg?.body).toBe('Bolletta\nIn ritardo: Revisione\n📅 Compleanno')
    // Pulsanti «fatto»: prima i task di oggi, poi quelli in ritardo (con la loro scadenza); gli eventi no.
    expect(msg?.actions).toEqual([
      { title: '✓ Bolletta', act: { kind: 'done', id: 'a', due: '2026-12-22' } },
      { title: '✓ Revisione', act: { kind: 'done', id: 'b', due: '2026-12-10' } },
    ])
    expect(tasksMessage([], [], '2026-12-22')).toBeNull()
  })

  it('task: al massimo due pulsanti, con il titolo accorciato', () => {
    const list = ['Chiamare il commercialista per la dichiarazione', 'B', 'C'].map((title, i) => task({ id: String(i), title, start: '2026-12-22' }))
    const msg = tasksMessage(list, [], '2026-12-22')
    expect(msg?.actions?.map((a) => a.title)).toEqual(['✓ Chiamare il commercialist…', '✓ B'])
  })

  it('solo eventi: nessun pulsante', () => {
    const msg = tasksMessage([task({ id: 'e', title: 'Compleanno', start: '2026-12-22', kind: 'event' })], [], '2026-12-22')
    expect(msg?.actions).toBeUndefined()
  })

  it('scadenze: primo giorno del preavviso, giorno prima, obiettivi e tappe', () => {
    const msg = deadlinesMessage(
      {
        commitments: [
          task({ id: 'a', title: 'Bollo auto', start: '2026-12-29', remindDays: 7 }), // primo giorno del preavviso
          task({ id: 'b', title: 'Assicurazione', start: '2026-12-26', remindDays: 7 }), // a metà preavviso: no
          task({ id: 'c', title: 'Dentista', start: '2026-12-23', remindDays: 3 }), // domani
        ],
        completions: [],
        goals: [
          { id: 'g', title: 'Maratona', status: 'active', targetOn: '2026-12-29' },
          { id: 'p', title: 'In pausa', status: 'paused', targetOn: '2026-12-23' },
        ],
        milestones: [
          { goalId: 'g', title: 'Lungo 30 km', dueOn: '2026-12-22', done: false },
          { goalId: 'g', title: 'Fatta', dueOn: '2026-12-22', done: true },
        ],
      },
      '2026-12-22',
      [7, 1, 0],
    )
    expect(msg?.title).toBe('⏰ 4 scadenze in arrivo')
    expect(msg?.body.split('\n')).toEqual(['🚩 Lungo 30 km oggi', 'Dentista domani', '🎯 Maratona: scade tra 7 giorni', 'Bollo auto tra 7 giorni'])
    expect(msg?.url).toBe('/agenda/lista')
  })
})
