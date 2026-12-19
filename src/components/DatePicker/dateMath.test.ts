import { describe, expect, it } from 'vitest'
import { addDays, addMonths, monthWeeks, parseTypedDate } from './dateMath'

describe('addDays and addMonths', () => {
  it('cross month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-15')
    expect(addMonths('2026-01-15', -1)).toBe('2025-12-15')
  })

  it('keep to the last day of a shorter month', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonths('2028-02-29', 12)).toBe('2029-02-28')
  })
})

describe('monthWeeks', () => {
  it('starts on the Monday on or before the 1st', () => {
    const weeks = monthWeeks('2026-12-19')
    expect(weeks).toHaveLength(6)
    expect(weeks[0][0]).toBe('2026-11-30')
    expect(weeks[0][1]).toBe('2026-12-01')
    expect(monthWeeks('2026-06-10')[0][0]).toBe('2026-06-01')
  })
})

describe('parseTypedDate', () => {
  const today = '2026-12-19'

  it.each(['2027-01-05', '5 Jan 2027', '05 january 2027', 'Jan 5, 2027', 'January 5 2027', '5-Jan-2027'])(
    'reads %s',
    (text) => expect(parseTypedDate(text, today)).toBe('2027-01-05'),
  )

  it('uses this year when there is none', () => {
    expect(parseTypedDate('5 Jan', today)).toBe('2026-01-05')
  })

  it('reads all-number dates in the order of the locale', () => {
    expect(parseTypedDate('5/1/2027', today, 'en-GB')).toBe('2027-01-05')
    expect(parseTypedDate('1/5/2027', today, 'en-US')).toBe('2027-01-05')
  })

  it.each(['', 'soon', '31 Feb 2026', '5 Ja 2027', '13/13/2026', '5/1/27', '5', 'Jan Feb 2026'])('rejects "%s"', (text) =>
    expect(parseTypedDate(text, today, 'en-GB')).toBeNull(),
  )
})
