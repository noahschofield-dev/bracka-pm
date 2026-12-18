import { describe, expect, it } from 'vitest'
import { endOfWeekDateOnly, isDateOnly, isOverdue, parseDateOnly, toDateOnly, todayDateOnly } from './dates.ts'

describe('isDateOnly', () => {
  it('handles leap years', () => {
    expect(isDateOnly('2024-02-29')).toBe(true)
    expect(isDateOnly('2026-02-29')).toBe(false)
  })
  it.each(['2026-13-01', '2026-00-10', '2026-02-30', '2026-1-1', '2026-12-31T00:00:00Z', '31/12/2026', ''])(
    'rejects %j',
    (s) => expect(isDateOnly(s)).toBe(false),
  )
  it('accepts a normal date', () => expect(isDateOnly('2026-12-31')).toBe(true))
})

describe('toDateOnly / parseDateOnly', () => {
  it('round-trips using local parts', () => {
    for (const s of ['2026-12-31', '2026-01-01', '2024-02-29']) expect(toDateOnly(parseDateOnly(s))).toBe(s)
  })
  it('parses to local midnight', () => {
    const d = parseDateOnly('2026-12-31')
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2026, 11, 31, 0])
  })
  it('todayDateOnly uses the local date of the given instant', () => {
    expect(todayDateOnly(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31')
  })
})

describe('E52: isOverdue', () => {
  it('overdue when before today and not done', () => expect(isOverdue('2026-12-17', 'todo', '2026-12-18')).toBe(true))
  it('not overdue when done', () => expect(isOverdue('2026-12-17', 'done', '2026-12-18')).toBe(false))
  it('not overdue on the due day', () => expect(isOverdue('2026-12-17', 'todo', '2026-12-17')).toBe(false))
  it('not overdue without a due date', () => expect(isOverdue(null, 'todo', '2026-12-18')).toBe(false))
})

describe('E28: endOfWeekDateOnly', () => {
  it.each([
    ['2026-12-14', '2026-12-20'], // Monday
    ['2026-12-15', '2026-12-20'],
    ['2026-12-16', '2026-12-20'], // Wednesday
    ['2026-12-17', '2026-12-20'],
    ['2026-12-18', '2026-12-20'],
    ['2026-12-19', '2026-12-20'], // Saturday
    ['2026-12-20', '2026-12-20'], // Sunday returns itself
    ['2026-12-21', '2026-12-27'], // next Monday
    ['2026-12-31', '2027-01-03'], // across the year boundary
    ['2026-03-30', '2026-04-05'], // across a month boundary
  ])('%s -> %s', (today, end) => expect(endOfWeekDateOnly(today)).toBe(end))
})
