/** Conversioni comuni tra dati dell'app e righe del database, nel rispetto dei vincoli delle tabelle. */

export const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Testo obbligatorio: tagliato alla lunghezza massima, con un segnaposto se vuoto. */
export const text = (v: unknown, max: number, fallback: string) => (typeof v === 'string' && v.trim() ? v.slice(0, max) : fallback)
/** Testo facoltativo: null se vuoto. */
export const optText = (v: unknown) => (typeof v === 'string' && v ? v : null)
/** Intero nell'intervallo, o null se il valore non è un numero. */
export function int(v: unknown, min: number, max: number): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null
  return Math.min(max, Math.max(min, Math.round(v)))
}
/** Giorni della settimana validi (1 = lunedì … 7 = domenica), senza doppioni. */
export const weekdays = (v: unknown): number[] => (Array.isArray(v) ? [...new Set(v.filter((d): d is number => Number.isInteger(d) && d >= 1 && d <= 7))].sort((a, b) => a - b) : [])
/** Giorno «AAAA-MM-GG» o null. */
export const day = (v: unknown): string | null => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)
/** Ora del database («hh:mm:ss») nella forma dell'app («hh:mm»). */
export const hhmm = (v: unknown): string | null => (typeof v === 'string' && /^\d{2}:\d{2}/.test(v) ? v.slice(0, 5) : null)
export const str = (v: unknown) => (v === null || v === undefined ? '' : String(v))
