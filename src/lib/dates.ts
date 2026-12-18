// Display formatting for date-only values ("YYYY-MM-DD"). See shared/dates.ts for the rules.
import { parseDateOnly, todayDateOnly } from '../../shared/dates.ts'

/** "17 Dec", plus the year when it isn't the current year. */
export function formatDateOnly(s: string, today: string = todayDateOnly()): string {
  const date = parseDateOnly(s)
  const sameYear = s.slice(0, 4) === today.slice(0, 4)
  return new Intl.DateTimeFormat(undefined, {
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  }).format(date)
}

/** "17 Dec 2026". */
export function formatDateOnlyLong(s: string): string {
  return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' }).format(parseDateOnly(s))
}
