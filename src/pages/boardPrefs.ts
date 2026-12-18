// Board display preferences kept in localStorage.
export type GroupBy = 'none' | 'assignee' | 'section'

const GROUP_BY_KEY = 'bracka.board.groupBy'

/** Anything other than 'assignee' or 'section' (or no storage) means no grouping. */
export function readGroupBy(): GroupBy {
  try {
    const stored = localStorage.getItem(GROUP_BY_KEY)
    return stored === 'assignee' || stored === 'section' ? stored : 'none'
  } catch {
    return 'none'
  }
}

export function writeGroupBy(value: GroupBy): void {
  try {
    if (value !== 'none') localStorage.setItem(GROUP_BY_KEY, value)
    else localStorage.removeItem(GROUP_BY_KEY)
  } catch {
    // Storage can be unavailable (private mode); the preference just isn't remembered.
  }
}
