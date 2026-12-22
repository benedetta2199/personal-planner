/**
 * Statistiche robuste sui movimenti delle Finanze, usate dagli obiettivi automatici e dai suggerimenti.
 *
 * - mediana, percentili e MAD invece di media e deviazione standard: un mese eccezionale non sposta l'abitudine;
 * - spese ricorrenti (affitto, bollette, abbonamenti): riconosciute dallo storico per toglierle dalle proiezioni;
 * - arrotondamento a importi «tondi», più facili da ricordare.
 *
 * Gli importi sono in centesimi della valuta base.
 */
import { isSavebackOp, monthOf, toBase, type MonthKey } from '../finance/domain/calculations.js'
import type { Cents, ExpenseOperation, FinanceDataset, Operation } from '../finance/domain/types.js'

// ---- Statistiche ------------------------------------------------------------------

export function median(xs: readonly number[]): number {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** Percentile `p` (0–1) con interpolazione lineare tra i valori ordinati. */
export function percentile(xs: readonly number[], p: number): number {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  const pos = (s.length - 1) * Math.min(1, Math.max(0, p))
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return s[lo] + (s[hi] - s[lo]) * (pos - lo)
}

/** Deviazione assoluta mediana. */
export function mad(xs: readonly number[]): number {
  const m = median(xs)
  return median(xs.map((x) => Math.abs(x - m)))
}

/** Variabilità relativa robusta (equivale al coefficiente di variazione per dati normali). 0 se la mediana è nulla. */
export function robustCv(xs: readonly number[]): number {
  const m = median(xs)
  return m > 0 ? (1.4826 * mad(xs)) / m : 0
}

/** Passo degli importi «tondi»: 1 € fino a 20 €, 5 € fino a 100 €, 10 € fino a 500 €, poi 50 €. */
export function niceStep(c: Cents): Cents {
  const a = Math.abs(c)
  return a < 2000 ? 100 : a < 10000 ? 500 : a < 50000 ? 1000 : 5000
}
export const niceRound = (c: Cents): Cents => Math.round(c / niceStep(c)) * niceStep(c)
export const niceFloor = (c: Cents): Cents => Math.floor(c / niceStep(c)) * niceStep(c)
export const niceCeil = (c: Cents): Cents => Math.ceil(c / niceStep(c)) * niceStep(c)

// ---- Movimenti --------------------------------------------------------------------

/** Chiave di categoria: maiuscole e spazi ai bordi non contano. */
export const catKey = (category: string) => category.trim().toLowerCase()

/** Spesa di consumo (necessaria o aggiuntiva), esclusi investimenti e saveback. */
export const isConsumption = (op: Operation): op is ExpenseOperation =>
  op.kind === 'expense' && op.expenseType !== 'investment' && !isSavebackOp(op)

/** Descrizione senza numeri e punteggiatura: «Netflix 12/2026» e «Netflix 01/2027» sono la stessa voce. */
function descKey(op: Operation): string {
  const d = op.description.toLowerCase().replace(/\d+/g, ' ').replace(/[^\p{L}\s]/gu, ' ').replace(/\s+/g, ' ').trim()
  return d || op.subcategory.trim().toLowerCase()
}
export const recurringKey = (op: Operation) => `${catKey(op.category)}␟${descKey(op)}`

export interface RecurringItem {
  key: string
  /** Chiave della categoria (minuscolo). */
  category: string
  /** Importo tipico (mediana). */
  amount: Cents
  /** Giorno del mese tipico. */
  day: number
  /** Mesi in cui compare, sulla finestra analizzata. */
  months: number
}

/**
 * Voci che si ripetono una volta al mese (di default le spese di consumo) con importo simile (affitto, bollette, abbonamenti).
 * Criteri: al massimo un movimento al mese, presente in almeno il 60% dei mesi (minimo 3),
 * variabilità dell'importo ≤ 25%, ancora attiva in uno degli ultimi due mesi della finestra.
 * Le spese annuali (assicurazione) e quelle frequenti (spesa al supermercato) restano fuori.
 */
export function detectRecurring(ds: FinanceDataset, months: readonly MonthKey[], which: (op: Operation) => boolean = isConsumption): RecurringItem[] {
  if (months.length < 3) return []
  const inWindow = new Set(months)
  const groups = new Map<string, { category: string; byMonth: Map<MonthKey, { amount: Cents; n: number; day: number }> }>()
  for (const op of ds.operations) {
    if (!which(op)) continue
    const m = monthOf(op.date)
    if (!inWindow.has(m)) continue
    const v = toBase(ds, op.amount, op.currency)
    if (v === null) continue
    const key = recurringKey(op)
    let g = groups.get(key)
    if (!g) groups.set(key, (g = { category: catKey(op.category), byMonth: new Map() }))
    const e = g.byMonth.get(m)
    if (e) {
      e.amount += v
      e.n++
    } else g.byMonth.set(m, { amount: v, n: 1, day: Number(op.date.slice(8, 10)) })
  }
  const minMonths = Math.max(3, Math.ceil(months.length * 0.6))
  const recent = new Set(months.slice(-2))
  const out: RecurringItem[] = []
  for (const [key, g] of groups) {
    const entries = [...g.byMonth.entries()]
    if (entries.length < minMonths) continue
    if (entries.some(([, e]) => e.n > 1)) continue
    if (!entries.some(([m]) => recent.has(m))) continue
    const amounts = entries.map(([, e]) => e.amount)
    if (robustCv(amounts) > 0.25) continue
    out.push({ key, category: g.category, amount: Math.round(median(amounts)), day: Math.round(median(entries.map(([, e]) => e.day))), months: entries.length })
  }
  return out.sort((a, b) => a.day - b.day)
}

/** Entrata (non saveback). */
export const isIncome = (op: Operation) => op.kind === 'income' && !isSavebackOp(op)

/** Entrate ricorrenti (stipendio, affitti percepiti…): stessi criteri delle spese ricorrenti. */
export const detectRecurringIncome = (ds: FinanceDataset, months: readonly MonthKey[]) => detectRecurring(ds, months, isIncome)
