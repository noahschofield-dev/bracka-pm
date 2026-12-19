// Pure helpers for DatePicker. Dates are 'YYYY-MM-DD' strings (see shared/dates.ts), which sort as text.
import { isDateOnly, parseDateOnly, toDateOnly } from '../../../shared/dates.ts'

export function addDays(date: string, days: number): string {
  const d = parseDateOnly(date)
  d.setDate(d.getDate() + days)
  return toDateOnly(d)
}

/** The same day in another month, or that month's last day (31 Jan + 1 month = 28 or 29 Feb). */
export function addMonths(date: string, months: number): string {
  const d = parseDateOnly(date)
  const day = d.getDate()
  d.setDate(1)
  d.setMonth(d.getMonth() + months)
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()))
  return toDateOnly(d)
}

/** Six Monday-to-Sunday weeks that cover the month of `date`. */
export function monthWeeks(date: string): string[][] {
  const first = `${date.slice(0, 7)}-01`
  const start = addDays(first, -((parseDateOnly(first).getDay() + 6) % 7))
  return Array.from({ length: 6 }, (_, week) => Array.from({ length: 7 }, (_, day) => addDays(start, week * 7 + day)))
}

/** 1 to 12 for a month name of three letters or more, in English or the browser's language. */
function monthNumber(name: string): number | null {
  const wanted = name.toLowerCase().replace('.', '')
  if (wanted.length < 3) return null
  for (const locale of ['en', undefined]) {
    const format = new Intl.DateTimeFormat(locale, { month: 'long' })
    for (let month = 0; month < 12; month++) {
      if (format.format(new Date(2000, month, 1)).toLowerCase().startsWith(wanted)) return month + 1
    }
  }
  return null
}

/** 'day', 'month' and 'year' in the order the locale writes them. */
function localeOrder(locale?: string): string[] {
  return new Intl.DateTimeFormat(locale)
    .formatToParts(new Date(2000, 0, 1))
    .map((part) => part.type as string)
    .filter((type) => ['day', 'month', 'year'].includes(type))
}

function build(year: string, month: number | string, day: string): string | null {
  const date = `${year}-${String(month).padStart(2, '0')}-${day.padStart(2, '0')}`
  return isDateOnly(date) ? date : null
}

/**
 * Reads a typed date: '2026-12-17', '17 Dec 2026', 'Dec 17, 2026', '17 Dec' (this year), or all
 * numbers in the locale's own order ('17/12/2026' or '12/17/2026'). Null when it isn't a date.
 */
export function parseTypedDate(text: string, today: string, locale?: string): string | null {
  const parts = text.trim().split(/[\s,/-]+/)
  if (parts.length < 2 || parts.length > 3) return null

  const nameAt = parts.findIndex((part) => /^\p{L}/u.test(part))
  if (nameAt === 0 || nameAt === 1) {
    const day = parts[1 - nameAt]
    const year = parts[2] ?? today.slice(0, 4)
    const month = monthNumber(parts[nameAt])
    return month === null ? null : build(year, month, day)
  }

  if (parts.length !== 3) return null
  if (parts[0].length === 4) return build(parts[0], parts[1], parts[2])
  const order = localeOrder(locale).filter((type) => type !== 'year')
  return build(parts[2], parts[order.indexOf('month')], parts[order.indexOf('day')])
}
