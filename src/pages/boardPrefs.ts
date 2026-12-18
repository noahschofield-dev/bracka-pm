// Board display preferences kept in localStorage.
export type GroupBy = 'none' | 'assignee'

const GROUP_BY_KEY = 'bracka.board.groupBy'

/** Anything other than 'assignee' (or no storage) means no grouping. */
export function readGroupBy(): GroupBy {
  try {
    return localStorage.getItem(GROUP_BY_KEY) === 'assignee' ? 'assignee' : 'none'
  } catch {
    return 'none'
  }
}

export function writeGroupBy(value: GroupBy): void {
  try {
    if (value === 'assignee') localStorage.setItem(GROUP_BY_KEY, value)
    else localStorage.removeItem(GROUP_BY_KEY)
  } catch {
    // Storage can be unavailable (private mode); the preference just isn't remembered.
  }
}
