import { describe, expect, it } from 'vitest'
import type { RouteRecordRaw } from 'vue-router'
import { modules, type AppModule } from '../modules'
import { buildStrips, neighborsIn } from './swipePages'

const mod = (id: string, label: string, swipe: AppModule['swipe'], status: AppModule['status'] = 'active'): AppModule => ({
  id,
  label,
  description: '',
  icon: 'home',
  path: `/${id}`,
  status,
  swipe,
})

const strips = buildStrips([
  mod('fin', 'Finanze', [
    [{ name: 'mese', label: 'Mese' }, { name: 'totale', label: 'Totale', group: 'Panoramica' }, { name: 'annuale', label: 'Annuale', group: 'Panoramica' }],
    [{ name: 'conti', label: 'Conti', group: 'Gestione' }, { name: 'categorie', label: 'Categorie', group: 'Gestione' }],
  ]),
  mod('futuro', 'Futuro', [[{ name: 'x', label: 'X' }]], 'planned'),
  mod('agenda', 'Agenda', [[{ name: 'oggi', label: 'Oggi' }, { name: 'task', label: 'Task', group: 'Impegni' }]]),
])

describe('fila delle pagine', () => {
  it('la Home apre la fila principale, seguita dai moduli nell’ordine della barra', () => {
    expect(strips[0].map((p) => p.name)).toEqual(['home', 'mese', 'totale', 'annuale', 'oggi', 'task'])
  })

  it('i moduli non attivi restano fuori', () => {
    expect(strips.flat().some((p) => p.name === 'x')).toBe(false)
  })

  it('a sinistra la pagina successiva, a destra la precedente', () => {
    expect(neighborsIn(strips, 'totale')).toMatchObject({ prev: { name: 'mese' }, next: { name: 'annuale' } })
  })

  it('ai capi della fila non si va oltre', () => {
    expect(neighborsIn(strips, 'home').prev).toBeNull()
    expect(neighborsIn(strips, 'task').next).toBeNull()
  })

  it('dall’ultima pagina di un modulo si passa al modulo dopo, con il suo nome in evidenza', () => {
    expect(neighborsIn(strips, 'annuale').next).toEqual({ name: 'oggi', label: 'Oggi', caption: 'Agenda' })
    expect(neighborsIn(strips, 'home').next).toEqual({ name: 'mese', label: 'Mese', caption: 'Finanze' })
    expect(neighborsIn(strips, 'mese').prev).toEqual({ name: 'home', label: 'Home', caption: '' })
  })

  it('nello stesso modulo la riga piccola è la scheda che raccoglie la pagina', () => {
    expect(neighborsIn(strips, 'mese').next?.caption).toBe('Panoramica')
    expect(neighborsIn(strips, 'oggi').next?.caption).toBe('Impegni')
  })

  it('le file secondarie si sfogliano a parte', () => {
    expect(neighborsIn(strips, 'conti')).toMatchObject({ prev: null, next: { name: 'categorie' } })
    expect(neighborsIn(strips, 'annuale').next?.name).not.toBe('conti')
  })

  it('una pagina fuori dalle file non ha pagine accanto', () => {
    expect(neighborsIn(strips, 'traguardi')).toEqual({ prev: null, next: null })
  })
})

describe('file dei moduli dell’app', () => {
  const names = new Set<string>(['home'])
  const collect = (routes: RouteRecordRaw[]) => {
    for (const r of routes) {
      if (typeof r.name === 'string') names.add(r.name)
      if (r.children) collect(r.children)
    }
  }
  for (const m of modules) collect(m.routes ?? [])
  const all = buildStrips(modules).flat()

  it('ogni pagina della fila esiste tra le route', () => {
    expect(all.filter((p) => !names.has(p.name)).map((p) => p.name)).toEqual([])
  })

  it('nessuna pagina compare due volte', () => {
    expect(new Set(all.map((p) => p.name)).size).toBe(all.length)
  })

  it('la fila principale segue i menu: Home, Finanze, Agenda', () => {
    const main = buildStrips(modules)[0].map((p) => p.name)
    expect(main.slice(0, 3)).toEqual(['home', 'finance-month', 'finance-dash-total'])
    expect(main.indexOf('finance-investments')).toBe(main.indexOf('agenda-today') - 1)
    // Agenda: Oggi, poi Pianifica (dal calendario) … fino a Crescita, che finisce con Traguardi.
    expect(main.indexOf('agenda-calendar')).toBe(main.indexOf('agenda-today') + 1)
    expect(main.at(-1)).toBe('agenda-rewards')
  })
})
