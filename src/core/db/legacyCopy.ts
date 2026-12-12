import { readJson, removeKey, writeJson } from '@/core/utils/storage'

/** Stato del vecchio salvataggio sul foglio Google, per modulo: modifica locale e ultima confermata. */
const LEGACY_META = 'gp.planner.sync.v1'
type Meta = Record<string, { updatedAt: string | null; syncedAt: string | null }>

/**
 * Copia di un modulo salvata nel browser dalle versioni precedenti (prima del database).
 * `dirty`: conteneva modifiche mai arrivate al foglio Google, quindi da unire al database.
 * Dopo la migrazione su questo dispositivo la copia viene cancellata.
 */
export function legacyCopy<S>(key: string, moduleId: string, normalize: (raw: unknown) => S | null) {
  return {
    load(): { state: S; dirty: boolean } | null {
      const raw = readJson<unknown>(key)
      const state = raw === null ? null : normalize(raw)
      if (!state) return null
      const m = readJson<Meta>(LEGACY_META)?.[moduleId]
      return { state, dirty: !!m?.updatedAt && m.updatedAt !== m.syncedAt }
    },
    clear() {
      removeKey(key)
      const meta = readJson<Meta>(LEGACY_META)
      if (!meta) return
      delete meta[moduleId]
      if (Object.keys(meta).length) writeJson(LEGACY_META, meta)
      else removeKey(LEGACY_META)
    },
  }
}
