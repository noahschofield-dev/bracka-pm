// Types and constants shared by the API (server/) and the frontend (src/).
// Keep this file free of runtime dependencies so both sides can import it.

export const ISSUE_STATUSES = ['todo', 'in_progress', 'done'] as const
export type IssueStatus = (typeof ISSUE_STATUSES)[number]

export const ISSUE_STATUS_LABELS: Record<IssueStatus, string> = {
  todo: 'To do',
  in_progress: 'In progress',
  done: 'Done',
}

/** Done and total descendant counts (every depth) for an issue that has children. */
export interface IssueRollup {
  done: number
  total: number
}

/** An issue as returned by the API (dates are ISO strings). */
export interface Issue {
  id: string
  /** Human-friendly sequence number. The UI shows it as BRK-<number>. */
  number: number
  title: string
  description: string | null
  status: IssueStatus
  /** The issue's type (see shared/hierarchy.ts). Its level is the type's level. */
  typeId: string
  /** The parent issue, which sits on the level directly above. Null when there is none. */
  parentId: string | null
  /** Fractional order key (see shared/rank.ts). Compare with plain string order. */
  rank: string
  /** Descendant counts, or null when the issue has no descendants. */
  rollup: IssueRollup | null
  createdAt: string
  updatedAt: string
}

export const ISSUE_KEY_PREFIX = 'BRK'
export const issueKey = (number: number) => `${ISSUE_KEY_PREFIX}-${number}`
