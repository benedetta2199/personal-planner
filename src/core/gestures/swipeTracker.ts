/**
 * Riconoscimento di un trascinamento con il dito a partire dai punti toccati: logica pura (testata),
 * senza DOM. La usano gli swipe orizzontali (`swipe.ts`) e il trascinamento dei pannelli dal basso.
 *
 *  - L'asse si decide dopo `SLOP` px: orizzontale solo se il movimento è nettamente orizzontale,
 *    così uno scorrimento verticale un po' storto resta uno scorrimento della pagina.
 *  - Il gesto si conferma superando la soglia oppure con un lancio veloce nella stessa direzione.
 */

export type SwipeDir = 'left' | 'right'
export type Axis = 'pending' | 'x' | 'y'

export interface TouchPoint {
  x: number
  y: number
  /** Millisecondi (es. `event.timeStamp`). */
  t: number
}

/** Px di movimento prima di decidere l'asse. */
export const SLOP = 10
/** Il movimento è orizzontale se |dx| supera |dy| di questo fattore (circa 40° dall'orizzontale). */
const AXIS_RATIO = 1.15
/** Velocità (px/ms) oltre la quale un gesto breve vale come lancio. */
const FLING_SPEED = 0.45
/** Distanza minima di un lancio: un tocco con il dito che scivola non deve bastare. */
const FLING_MIN = 32
/** Finestra (ms) su cui si misura la velocità finale. */
const VELOCITY_WINDOW = 100

export interface SwipeTracker {
  readonly axis: Axis
  readonly dx: number
  readonly dy: number
  /** Aggiunge un punto e restituisce l'asse (deciso una volta per tutte). */
  move(p: TouchPoint): Axis
  /** Direzione orizzontale del movimento dall'inizio. */
  dir(): SwipeDir
  /** Velocità recente lungo l'asse, in px/ms (con segno). */
  velocity(axis?: 'x' | 'y'): number
  /** Il gesto va confermato? `sign` è il verso atteso lungo l'asse (+1 destra/giù, −1 sinistra/su). */
  commits(threshold: number, sign: 1 | -1, axis?: 'x' | 'y'): boolean
}

export function createSwipeTracker(start: TouchPoint): SwipeTracker {
  let axis: Axis = 'pending'
  let last = start
  let samples: TouchPoint[] = [start]

  function velocity(a: 'x' | 'y' = 'x') {
    const first = samples[0]
    const dt = last.t - first.t
    if (dt <= 0) return 0
    return (a === 'x' ? last.x - first.x : last.y - first.y) / dt
  }

  return {
    get axis() {
      return axis
    },
    get dx() {
      return last.x - start.x
    },
    get dy() {
      return last.y - start.y
    },
    move(p) {
      last = p
      samples.push(p)
      // Solo i punti recenti contano per la velocità (almeno due, per poterla calcolare).
      const from = p.t - VELOCITY_WINDOW
      const keep = samples.findIndex((s) => s.t >= from)
      if (keep > 0) samples = samples.slice(Math.min(keep, samples.length - 2))
      if (axis === 'pending') {
        const dx = p.x - start.x
        const dy = p.y - start.y
        if (Math.hypot(dx, dy) >= SLOP) axis = Math.abs(dx) > Math.abs(dy) * AXIS_RATIO ? 'x' : 'y'
      }
      return axis
    },
    dir() {
      return last.x - start.x < 0 ? 'left' : 'right'
    },
    velocity,
    commits(threshold, sign, a = 'x') {
      const along = (a === 'x' ? last.x - start.x : last.y - start.y) * sign
      if (along >= threshold) return true
      return along >= FLING_MIN && velocity(a) * sign >= FLING_SPEED
    },
  }
}

/**
 * Resistenza elastica (come a fine lista su iOS): lo spostamento cresce sempre meno e non supera `limit`.
 * Serve quando si tira verso qualcosa che non c'è, o oltre il punto utile.
 */
export function rubberBand(offset: number, limit: number): number {
  if (!offset || limit <= 0) return 0
  const a = Math.abs(offset)
  return Math.sign(offset) * limit * (1 - 1 / ((a * 0.55) / limit + 1))
}
