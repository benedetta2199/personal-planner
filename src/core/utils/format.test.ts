import { describe, expect, it } from 'vitest'
import { parseAmount, parseDecimal } from '@/modules/finance/domain'
import { formatAmount, formatDecimal } from './format'

describe('Italian number formatting round trip', () => {
  it('re-reads the values shown in text fields (e.g. the payslip review)', () => {
    // I campi del cedolino mostrano "1.292,46" e "33,75": riletti devono dare lo stesso numero.
    for (const cents of [129246, 203500, 31805, 171695, 1773301, 5]) expect(parseAmount(formatAmount(cents))).toBe(cents)
    for (const value of [33.75, 23, 168, 10.82589, 129.75, 1292.46, 0.05]) expect(parseDecimal(formatDecimal(value, 6))).toBe(value)
  })
})
