import { describe, expect, it } from 'vitest'
import { averageClock, careHas, mergeOptions, normalizeCatalog, blankEntry, compactEntry, daysSinceLast, filledSections, fmtDuration, isEmptyEntry, normalizeEntry, recentValues, sleepMinutes, summarize, type DayEntry } from '../daylog.js'

const entry = (date: string, patch: Partial<DayEntry> = {}): DayEntry => ({ ...blankEntry(date), ...patch })

describe('sonno', () => {
  it('calcola la durata anche a cavallo della mezzanotte', () => {
    expect(sleepMinutes({ bedtime: '23:30', wake: '07:00' })).toBe(450)
    expect(sleepMinutes({ bedtime: '00:45', wake: '08:15' })).toBe(450)
    expect(sleepMinutes({ bedtime: '14:00', wake: '15:30' })).toBe(90)
    expect(sleepMinutes({ bedtime: null, wake: '07:00' })).toBeNull()
  })

  it('formatta le durate', () => {
    expect(fmtDuration(450)).toBe('7h 30')
    expect(fmtDuration(480)).toBe('8h')
    expect(fmtDuration(null)).toBe('—')
  })

  it("fa la media degli orari attorno alla mezzanotte, non a mezzogiorno", () => {
    expect(averageClock(['23:30', '00:30'], 0)).toBe('00:00')
    expect(averageClock(['22:00', '23:00'], 0)).toBe('22:30')
    expect(averageClock(['06:30', '07:30'], 420)).toBe('07:00')
    expect(averageClock([], 0)).toBeNull()
  })
})

describe('pagine', () => {
  it('completa le pagine del vecchio diario con i campi del benessere', () => {
    const old = { date: '2026-11-01', mood: 4, text: 'ciao', gratitude: ['a'], tags: ['x'], updatedAt: '2026-11-01T10:00:00Z' }
    const e = normalizeEntry(old as never)
    expect(e.gratitude).toEqual(['a', '', ''])
    expect(e.sleep).toEqual({ score: null, bedtime: null, wake: null })
    expect(e.workouts).toEqual([])
    expect(e.care).toEqual([])
    expect(e.food).toEqual({ water: null, flags: [], notes: '' })
    expect(filledSections(e)).toEqual(new Set(['journal']))
  })

  it('considera vuota una pagina con solo righe vuote e le toglie al salvataggio', () => {
    const e = entry('2026-12-01', { workouts: [{ id: '1', type: '', minutes: null, intensity: null, notes: '' }] })
    expect(isEmptyEntry(e)).toBe(true)
    const full = entry('2026-12-01', {
      workouts: [
        { id: '1', type: 'Corsa', minutes: 30, intensity: 2, notes: '' },
        { id: '2', type: ' ', minutes: null, intensity: null, notes: '' },
      ],
    })
    expect(compactEntry(full).workouts).toHaveLength(1)
    expect(filledSections(full).has('workouts')).toBe(true)
  })

  it('converte i dati delle prime versioni (pasti, categorie brain, interruttori cura di sé)', () => {
    const e = normalizeEntry({
      date: '2026-12-01',
      food: { quality: 4, water: 6, meals: { breakfast: 'yogurt', lunch: '', dinner: 'zuppa', snacks: '' }, flags: ['veg'] },
      brain: [{ id: 'a', kind: 'podcast', title: 'X', minutes: 10, notes: '' }],
      care: { shampoo: true, skincareAm: false, skincarePm: true },
    } as never)
    expect(e.food).toEqual({ water: 6, flags: ['veg'], notes: 'Colazione: yogurt\nCena: zuppa' })
    expect(e.brain[0].category).toBe('Podcast')
    expect(e.care).toEqual(['Shampoo', 'Skincare sera'])
  })

  it('unisce preimpostati e valori recenti senza doppioni', () => {
    expect(mergeOptions(['Shampoo', 'Skincare sera'], ['shampoo', 'Maschera viso', ' '])).toEqual(['Shampoo', 'Skincare sera', 'Maschera viso'])
  })

  it('segna le sezioni compilate', () => {
    const e = entry('2026-12-01', { sleep: { score: 80, bedtime: null, wake: null }, care: ['Shampoo'] })
    expect([...filledSections(e)].sort()).toEqual(['care', 'sleep'])
  })
})

describe('andamento', () => {
  const data: Record<string, DayEntry> = {
    '2026-12-01': entry('2026-12-01', {
      mood: 4,
      sleep: { score: 80, bedtime: '23:00', wake: '07:00' },
      workouts: [{ id: 'a', type: 'Corsa', minutes: 30, intensity: 2, notes: '' }],
      brain: [{ id: 'b', category: 'Lettura', title: 'Il nome della rosa', minutes: 20, notes: '' }],
      care: ['Shampoo', 'Skincare mattina'],
      food: { water: 8, flags: ['veg'], notes: '' },
    }),
    '2026-12-02': entry('2026-12-02', {
      mood: 2,
      sleep: { score: 60, bedtime: '01:00', wake: '07:00' },
      workouts: [{ id: 'c', type: 'corsa', minutes: 40, intensity: 3, notes: '' }],
      brain: [
        { id: 'd', category: 'lettura', title: 'Il nome della rosa', minutes: 30, notes: '' },
        { id: 'e', category: 'Podcast', title: 'Morning', minutes: 15, notes: '' },
      ],
      solidarity: [{ id: 'f', what: 'Nonna', minutes: 60, notes: '' }],
      food: { water: 4, flags: ['veg', 'sweets'], notes: 'pasta al pesto' },
      care: ['Maschera viso'],
    }),
  }
  const get = (d: string) => data[d] ?? null

  it('riassume il periodo', () => {
    const s = summarize(get, '2026-11-30', '2026-12-03')
    expect(s.days).toBe(4)
    expect(s.logged).toBe(2)
    expect(s.mood).toBe(3)
    expect(s.sleepScore).toBe(70)
    expect(s.sleepMinutes).toBe(420)
    expect(s.bedtime).toBe('00:00')
    expect(s.wake).toBe('07:00')
    expect(s.workoutDays).toBe(2)
    expect(s.workoutMinutes).toBe(70)
    expect(s.workoutsByType).toEqual([{ type: 'Corsa', count: 2, minutes: 70 }])
    expect(s.brainMinutes).toBe(65)
    expect(s.brainDays).toBe(2)
    expect(s.brainByCategory).toEqual([
      { category: 'Lettura', count: 2, minutes: 50 },
      { category: 'Podcast', count: 1, minutes: 15 },
    ])
    expect(s.brainTitles[0]).toEqual({ category: 'Lettura', title: 'Il nome della rosa', minutes: 50, days: 2 })
    expect(s.foodDays).toBe(2)
    expect(s.water).toBe(6)
    expect(s.flagDays).toEqual({ veg: 2, sweets: 1 })
    expect(s.careDays).toBe(2)
    expect(s.careByItem).toEqual([
      { item: 'Shampoo', days: 1 },
      { item: 'Skincare mattina', days: 1 },
      { item: 'Maschera viso', days: 1 },
    ])
    expect(s.solidarityCount).toBe(1)
    expect(s.solidarityMinutes).toBe(60)
  })

  it("conta i giorni dall'ultima volta", () => {
    expect(daysSinceLast(get, (e) => careHas(e.care, 'shampoo'), '2026-12-04')).toBe(3)
    expect(daysSinceLast(get, (e) => e.solidarity.length > 0, '2026-12-02')).toBe(0)
    expect(daysSinceLast(get, (e) => careHas(e.care, 'Skincare sera'), '2026-12-04', 10)).toBeNull()
  })

  it('propone i valori usati di recente', () => {
    expect(recentValues(Object.values(data), (e) => e.workouts.map((w) => w.type))).toEqual(['corsa'])
    expect(recentValues(Object.values(data), (e) => e.brain.map((b) => b.title))).toEqual(['Il nome della rosa', 'Morning'])
  })
})

describe('categorie', () => {
  it('senza catalogo parte dai predefiniti più le categorie già usate nelle pagine', () => {
    const pages = [entry('2026-12-01', { workouts: [{ id: 'a', type: 'Tennis', minutes: 60, intensity: null, notes: '' }], care: ['Maschera viso', 'shampoo'] })]
    const c = normalizeCatalog(undefined, pages)
    expect(c.workouts.map((x) => x.name)).toEqual(['Palestra', 'Corsa', 'Camminata', 'Yoga', 'Pilates', 'Nuoto', 'Bici', 'Stretching', 'Tennis'])
    expect(c.workouts.at(-1)!.emoji).toBe('🏅')
    expect(c.care.map((x) => x.name)).toEqual(['Shampoo', 'Skincare mattina', 'Skincare sera', 'Maschera viso'])
  })

  it('con un catalogo salvato lo rispetta (anche le categorie eliminate restano eliminate)', () => {
    const c = normalizeCatalog({ workouts: [{ name: 'Corsa', emoji: '🦵' }, { name: 'corsa', emoji: 'x' }, { name: ' ', emoji: '?' }], brain: [], care: [{ name: 'Shampoo', emoji: '' }] }, [])
    expect(c.workouts).toEqual([{ name: 'Corsa', emoji: '🦵' }])
    expect(c.brain).toEqual([])
    expect(c.care).toEqual([{ name: 'Shampoo', emoji: '✨' }])
    // Sezione assente nei dati: si usano i predefiniti.
    expect(c.solidarity.map((x) => x.name)).toEqual(['Nonna', 'Caritas'])
  })
})

describe('peso', () => {
  it('normalizza il peso e lo conta come dato del giorno senza segnare sezioni', async () => {
    const { normalizeWeight, fmtWeight } = await import('../daylog.js')
    expect(normalizeWeight('62,45')).toBe(62.45)
    expect(normalizeWeight(-1)).toBeNull()
    expect(normalizeWeight('abc')).toBeNull()
    expect(fmtWeight(62.45)).toBe('62,5 kg')
    const e = { ...blankEntry('2026-12-10'), weight: 62.4 }
    expect(filledSections(e).size).toBe(0)
    expect(isEmptyEntry(e)).toBe(false)
    expect(normalizeEntry({ date: '2026-12-10', weight: 62.4 } as Partial<DayEntry> & { date: string }).weight).toBe(62.4)
    expect(summarize((d) => (d === '2026-12-10' ? e : null), '2026-12-01', '2026-12-13').weights).toEqual([{ date: '2026-12-10', kg: 62.4 }])
  })
})

describe('passi', () => {
  it('normalizza i passi e li conta come dato del giorno senza segnare sezioni', async () => {
    const { normalizeSteps, fmtSteps } = await import('../daylog.js')
    expect(normalizeSteps('8.500')).toBe(8500)
    expect(normalizeSteps('12 000')).toBe(12000)
    expect(normalizeSteps(0)).toBeNull()
    expect(normalizeSteps('abc')).toBeNull()
    expect(normalizeSteps(500000)).toBeNull()
    expect(fmtSteps(8500)).toBe('8.500')
    const e = { ...blankEntry('2026-12-10'), steps: 8000 }
    const f = { ...blankEntry('2026-12-11'), steps: 10000 }
    expect(filledSections(e).size).toBe(0)
    expect(isEmptyEntry(e)).toBe(false)
    expect(normalizeEntry({ date: '2026-12-10', steps: 8000 } as Partial<DayEntry> & { date: string }).steps).toBe(8000)
    const s = summarize((d) => (d === '2026-12-10' ? e : d === '2026-12-11' ? f : null), '2026-12-01', '2026-12-13')
    expect(s.steps).toEqual([{ date: '2026-12-10', steps: 8000 }, { date: '2026-12-11', steps: 10000 }])
    expect(s.stepsAvg).toBe(9000)
  })
})
