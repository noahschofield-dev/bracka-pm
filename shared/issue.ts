// Types and constants shared by the API (server/) and the frontend (src/).
// Keep this file free of runtime dependencies so both sides can import it.

export const ISSUE_STATUSES = ['todo', 'in_progress', 'done'] as const
export type IssueStatus = (typeof ISSUE_STATUSES)[number]

export const ISSUE_STATUS_LABELS: Record<IssueStatus, string> = {
  todo: 'To do',
  in_progress: 'In progress',
  done: 'Done',
}

/** An issue as returned by the API (dates are ISO strings). */
export interface Issue {
  id: string
  /** Human-friendly sequence number. The UI shows it as BRK-<number>. */
  number: number
  title: string
  description: string | null
  status: IssueStatus
  createdAt: string
  updatedAt: string
}

export const ISSUE_KEY_PREFIX = 'BRK'
export const issueKey = (number: number) => `${ISSUE_KEY_PREFIX}-${number}`
