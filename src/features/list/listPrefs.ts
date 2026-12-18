// The List page's per-user preferences, kept in localStorage (like src/pages/boardPrefs.ts).
import { DEFAULT_COLUMN_STATE, normalizeColumnState, type ListColumnState } from './listColumns'

const columnsKey = (userId: string) => `bracka.list.columns.${userId}`
const expandedKey = (userId: string) => `bracka.list.expanded.${userId}`

/** More ids than this is treated as corrupt data. */
const EXPANDED_MAX = 10_000

export function readColumnState(userId: string): ListColumnState {
  try {
    const raw = localStorage.getItem(columnsKey(userId))
    return raw === null ? normalizeColumnState(DEFAULT_COLUMN_STATE) : normalizeColumnState(JSON.parse(raw))
  } catch {
    return normalizeColumnState(DEFAULT_COLUMN_STATE)
  }
}

export function writeColumnState(userId: string, state: ListColumnState): void {
  try {
    localStorage.setItem(columnsKey(userId), JSON.stringify(normalizeColumnState(state)))
  } catch {
    // Storage can be unavailable (private mode); the layout just isn't remembered.
  }
}

/** The ids of the expanded parents. Anything unexpected reads as "nothing expanded". */
export function readExpanded(userId: string): Set<string> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(expandedKey(userId)) ?? 'null')
    if (!Array.isArray(parsed) || parsed.length > EXPANDED_MAX || !parsed.every((id) => typeof id === 'string')) {
      return new Set()
    }
    return new Set(parsed as string[])
  } catch {
    return new Set()
  }
}

export function writeExpanded(userId: string, ids: ReadonlySet<string>): void {
  try {
    localStorage.setItem(expandedKey(userId), JSON.stringify([...ids]))
  } catch {
    // Storage can be unavailable (private mode); expansion just isn't remembered.
  }
}
