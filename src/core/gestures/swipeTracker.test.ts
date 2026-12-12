import { describe, expect, it } from 'vitest'
import { createSwipeTracker, rubberBand, SLOP } from './swipeTracker'

/** Trascina in linea retta da (0,0) a (dx,dy) in `ms` millisecondi, con un punto ogni 10 ms. */
function drag(dx: number, dy: number, ms: number) {
  const t = createSwipeTracker({ x: 0, y: 0, t: 0 })
  const steps = Math.max(1, Math.round(ms / 10))
  for (let i = 1; i <= steps; i++) t.move({ x: (dx * i) / steps, y: (dy * i) / steps, t: (ms * i) / steps })
  return t
}

describe('asse del gesto', () => {
  it('resta da decidere finché il dito non si sposta abbastanza', () => {
    const t = createSwipeTracker({ x: 0, y: 0, t: 0 })
    expect(t.move({ x: SLOP - 2, y: 0, t: 16 })).toBe('pending')
  })

  it('orizzontale se il movimento è nettamente orizzontale', () => {
    expect(drag(-60, 10, 100).axis).toBe('x')
    expect(drag(-60, 10, 100).dir()).toBe('left')
    expect(drag(60, -12, 100).dir()).toBe('right')
  })

  it('verticale per uno scorrimento, anche un po’ storto', () => {
    expect(drag(30, 80, 200).axis).toBe('y')
    // Diagonale quasi a 45°: è più probabile che si stia scorrendo la pagina.
    expect(drag(50, 47, 200).axis).toBe('y')
  })

  it('una volta deciso, l’asse non cambia', () => {
    const t = createSwipeTracker({ x: 0, y: 0, t: 0 })
    t.move({ x: 20, y: 0, t: 20 })
    t.move({ x: 20, y: 200, t: 200 })
    expect(t.axis).toBe('x')
  })
})

describe('conferma del gesto', () => {
  it('oltre la soglia, anche lentamente', () => {
    expect(drag(-130, 0, 1500).commits(110, -1)).toBe(true)
  })

  it('sotto la soglia e lento: si annulla', () => {
    expect(drag(-60, 0, 900).commits(110, -1)).toBe(false)
  })

  it('un lancio veloce basta anche se corto', () => {
    expect(drag(-70, 0, 80).commits(110, -1)).toBe(true)
  })

  it('un lancio troppo corto non conta (dito che scivola sul tocco)', () => {
    expect(drag(-20, 0, 20).commits(110, -1)).toBe(false)
  })

  it('tornando indietro prima di rilasciare si annulla', () => {
    const t = drag(-140, 0, 300)
    for (let i = 1; i <= 10; i++) t.move({ x: -140 + i * 12, y: 0, t: 300 + i * 10 })
    expect(t.commits(110, -1)).toBe(false)
  })

  it('nel verso opposto a quello atteso non conferma', () => {
    expect(drag(150, 0, 200).commits(110, -1)).toBe(false)
  })

  it('funziona anche in verticale (pannello trascinato verso il basso)', () => {
    expect(drag(0, 160, 600).commits(120, 1, 'y')).toBe(true)
    expect(drag(0, 50, 60).commits(120, 1, 'y')).toBe(true)
    expect(drag(0, 50, 900).commits(120, 1, 'y')).toBe(false)
  })
})

describe('rubberBand', () => {
  it('cresce sempre meno e non supera il limite', () => {
    const a = rubberBand(50, 40)
    const b = rubberBand(200, 40)
    const c = rubberBand(2000, 40)
    expect(a).toBeGreaterThan(0)
    expect(b).toBeGreaterThan(a)
    expect(b - a).toBeLessThan(150)
    expect(c).toBeLessThan(40)
  })

  it('mantiene il segno ed è zero a riposo', () => {
    expect(rubberBand(-100, 40)).toBeCloseTo(-rubberBand(100, 40))
    expect(rubberBand(0, 40)).toBe(0)
  })
})
