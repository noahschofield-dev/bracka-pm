// Date-only values ("YYYY-MM-DD") with no time zone. Never use toISOString() for these:
// it shifts the day for people west or east of UTC. Use these helpers instead.
import type { StatusCategory } from './workflow.ts'

export function isDateOnly(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const date = new Date(Date.UTC(y, mo - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d
}

const pad = (n: number, width = 2) => String(n).padStart(width, '0')

/** Uses the local year, month and day. */
export function toDateOnly(d: Date): string {
  return `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Local midnight of the given date. */
export function parseDateOnly(s: string): Date {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function todayDateOnly(now: Date = new Date()): string {
  return toDateOnly(now)
}

export function isOverdue(dueDate: string | null, category: StatusCategory, today: string): boolean {
  return dueDate !== null && dueDate < today && category !== 'done'
}

/** The Sunday of the Monday-to-Sunday week that contains `today` (a Sunday returns itself). */
export function endOfWeekDateOnly(today: string): string {
  const date = parseDateOnly(today)
  const daysSinceMonday = (date.getDay() + 6) % 7
  date.setDate(date.getDate() + (6 - daysSinceMonday))
  return toDateOnly(date)
}
