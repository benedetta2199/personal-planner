import { strFromU8, strToU8, unzlibSync, zlibSync } from 'fflate'

/**
 * Accesso sicuro a localStorage: in modalità privata o con storage
 * bloccato le operazioni falliscono in silenzio e l'app continua a funzionare.
 *
 * I valori grandi vengono salvati compressi (zlib + base64, prefisso «z1:»): diario, cache e
 * coda delle modifiche occupano molto meno dei ~5 MB che il browser concede. La lettura riconosce
 * da sola i valori compressi e quelli in chiaro (salvati dalle versioni precedenti).
 */
const COMPRESSED = 'z1:'
/** Sotto questa dimensione la compressione non conviene. */
const MIN_COMPRESS = 1024

function toBase64(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

function fromBase64(text: string): Uint8Array {
  const bin = atob(text)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/** Testo da salvare: compresso se grande e se conviene davvero. */
export function encodeStored(value: unknown): string {
  const json = JSON.stringify(value)
  if (json.length < MIN_COMPRESS) return json
  const packed = COMPRESSED + toBase64(zlibSync(strToU8(json), { level: 9 }))
  return packed.length < json.length ? packed : json
}

export function decodeStored<T>(raw: string): T {
  return JSON.parse(raw.startsWith(COMPRESSED) ? strFromU8(unzlibSync(fromBase64(raw.slice(COMPRESSED.length)))) : raw) as T
}

export function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? decodeStored<T>(raw) : null
  } catch {
    return null
  }
}

export function writeJson(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, encodeStored(value))
    return true
  } catch {
    return false
  }
}

export function removeKey(key: string): void {
  try {
    localStorage.removeItem(key)
  } catch {
    /* ignorato */
  }
}
