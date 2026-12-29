import { describe, expect, it } from 'vitest'
import { displayKeys, eventCombo, matchCombo, type KeyLike } from './shortcutKeys'

const ev = (key: string, mods: Partial<KeyLike> = {}): KeyLike => ({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods })

describe('eventCombo', () => {
  it('lettere in minuscolo, con shift solo se premuto', () => {
    expect(eventCombo(ev('n'))).toBe('n')
    expect(eventCombo(ev('T', { shiftKey: true }))).toBe('shift+t')
  })
  it('Ctrl e ⌘ sono entrambi «mod»', () => {
    expect(eventCombo(ev('s', { ctrlKey: true }))).toBe('mod+s')
    expect(eventCombo(ev('s', { metaKey: true }))).toBe('mod+s')
  })
  it('i simboli non contano lo shift (? sulla tastiera italiana è Maiusc + \')', () => {
    expect(eventCombo(ev('?', { shiftKey: true }))).toBe('?')
    expect(eventCombo(ev('/', { shiftKey: true }))).toBe('/')
  })
  it('tasti con nome e spazio', () => {
    expect(eventCombo(ev('ArrowLeft'))).toBe('ArrowLeft')
    expect(eventCombo(ev(' '))).toBe('space')
    expect(eventCombo(ev('Enter', { ctrlKey: true }))).toBe('mod+Enter')
  })
  it('AltGr (Ctrl+Alt) non diventa una lettera semplice', () => {
    expect(eventCombo(ev('[', { ctrlKey: true, altKey: true }))).toBe('mod+alt+[')
  })
})

describe('matchCombo', () => {
  const items = [
    { id: 'help', keys: ['?'] },
    { id: 'cal', keys: ['g c'] },
    { id: 'home', keys: ['g h'] },
    { id: 'prev', keys: ['ArrowLeft', 'k'] },
  ]
  it('tasto singolo', () => {
    expect(matchCombo(items, ['?'])).toEqual({ kind: 'run', item: items[0] })
    expect(matchCombo(items, ['k'])).toEqual({ kind: 'run', item: items[3] })
  })
  it('sequenza: prima il prefisso, poi la corrispondenza', () => {
    expect(matchCombo(items, ['g'])).toEqual({ kind: 'prefix' })
    expect(matchCombo(items, ['g', 'h'])).toEqual({ kind: 'run', item: items[2] })
    expect(matchCombo(items, ['g', 'x'])).toEqual({ kind: 'none' })
  })
  it('a parità vince la prima della lista (la vista più interna)', () => {
    const inner = { id: 'inner', keys: ['k'] }
    expect(matchCombo([inner, ...items], ['k'])).toEqual({ kind: 'run', item: inner })
  })
})

describe('displayKeys', () => {
  it('nomi leggibili per sistema', () => {
    expect(displayKeys('mod+s', false)).toEqual([['Ctrl', 'S']])
    expect(displayKeys('mod+s', true)).toEqual([['⌘', 'S']])
    expect(displayKeys('g c', false)).toEqual([['G'], ['C']])
    expect(displayKeys('ArrowLeft', false)).toEqual([['←']])
  })
})
