import { describe, expect, it } from 'vitest'
import { decodeStored, encodeStored } from './storage'

describe('salvataggio compresso', () => {
  it('lascia in chiaro i valori piccoli', () => {
    expect(encodeStored({ a: 1 })).toBe('{"a":1}')
    expect(decodeStored(encodeStored('token'))).toBe('token')
  })

  it('comprime i valori grandi e li rilegge identici', () => {
    const diary = { entries: Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`2026-01-${i}`, { text: 'Oggi è stata una bella giornata, ho letto e camminato. '.repeat(3), mood: 4 }])) }
    const stored = encodeStored(diary)
    expect(stored.startsWith('z1:')).toBe(true)
    expect(stored.length).toBeLessThan(JSON.stringify(diary).length / 5)
    expect(decodeStored(stored)).toEqual(diary)
  })

  it('rilegge i valori salvati in chiaro dalle versioni precedenti', () => {
    const old = JSON.stringify({ version: 1, habits: [{ id: 'h1', name: 'Acqua' }] })
    expect(decodeStored(old)).toEqual({ version: 1, habits: [{ id: 'h1', name: 'Acqua' }] })
  })

  it('conserva accenti ed emoji', () => {
    const v = { text: 'Perché no? Così è 🌿 '.repeat(100) }
    expect(decodeStored(encodeStored(v))).toEqual(v)
  })
})
