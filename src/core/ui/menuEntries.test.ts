import { describe, expect, it } from 'vitest'
import { actionForKey, cleanEntries, hasActions, nextActionIndex, SEPARATOR, type MenuEntry } from './menuEntries'

const noop = () => {}

describe('cleanEntries', () => {
  it('salta le voci vuote e i separatori in eccesso', () => {
    const a = { label: 'A', run: noop }
    const b = { label: 'B', run: noop }
    expect(cleanEntries([SEPARATOR, false, a, SEPARATOR, null, SEPARATOR, b, SEPARATOR, undefined])).toEqual([a, SEPARATOR, b])
  })
  it('senza azioni il menu non si apre', () => {
    expect(hasActions(cleanEntries([{ heading: 'Titolo' }, SEPARATOR]))).toBe(false)
    expect(hasActions(cleanEntries([{ heading: 'Titolo' }, { label: 'A', run: noop }]))).toBe(true)
  })
})

describe('navigazione', () => {
  const list: MenuEntry[] = [{ heading: 'T' }, { label: 'A', run: noop }, SEPARATOR, { label: 'B', run: noop, disabled: true }, { label: 'C', run: noop, key: 'c' }]
  it('giù dalla prima voce attiva, su dall\'ultima, saltando titoli, separatori e voci disattivate', () => {
    expect(nextActionIndex(list, -1, 1)).toBe(1)
    expect(nextActionIndex(list, -1, -1)).toBe(4)
    expect(nextActionIndex(list, 1, 1)).toBe(4)
    expect(nextActionIndex(list, 4, 1)).toBe(1)
    expect(nextActionIndex(list, 1, -1)).toBe(4)
  })
  it('tasto della voce, senza distinguere maiuscole', () => {
    expect(actionForKey(list, 'C')).toBe(list[4])
    expect(actionForKey(list, 'x')).toBeNull()
  })
  it('nessuna voce attiva', () => {
    expect(nextActionIndex([{ heading: 'T' }], -1, 1)).toBe(-1)
  })
})
