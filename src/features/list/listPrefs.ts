// The List page's per-user preferences, kept in localStorage (like src/pages/boardPrefs.ts).
import { DEFAULT_COLUMN_STATE, normalizeColumnState, type ListColumnState } from './listColumns'

const columnsKey = (userId: string) => `bracka.list.columns.${userId}`
// Expansion is kept per project. The key from before projects existed is only read, as a starting point.
const legacyExpandedKey = (userId: string) => `bracka.list.expanded.${userId}`
const expandedKey = (userId: string, projectId: string) => `bracka.list.expanded.${userId}.${projectId}`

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

/**
 * The ids of the expanded parents in one project. When nothing is saved for the project yet, the old
 * per-user key (from before projects) is the starting point. Anything unexpected reads as "nothing expanded".
 */
export function readExpanded(userId: string, projectId: string): Set<string> {
  try {
    const raw = localStorage.getItem(expandedKey(userId, projectId)) ?? localStorage.getItem(legacyExpandedKey(userId))
    const parsed: unknown = JSON.parse(raw ?? 'null')
    if (!Array.isArray(parsed) || parsed.length > EXPANDED_MAX || !parsed.every((id) => typeof id === 'string')) {
      return new Set()
    }
    return new Set(parsed as string[])
  } catch {
    return new Set()
  }
}

export function writeExpanded(userId: string, projectId: string, ids: ReadonlySet<string>): void {
  try {
    localStorage.setItem(expandedKey(userId, projectId), JSON.stringify([...ids]))
  } catch {
    // Storage can be unavailable (private mode); expansion just isn't remembered.
  }
}
