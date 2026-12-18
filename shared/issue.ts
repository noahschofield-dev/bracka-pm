// Types and constants shared by the API (server/) and the frontend (src/).
// Keep this file free of runtime dependencies so both sides can import it.
import type { DescriptionFormat } from './richText.ts'

export const ISSUE_STATUSES = ['todo', 'in_progress', 'done'] as const
export type IssueStatus = (typeof ISSUE_STATUSES)[number]

export const ISSUE_STATUS_LABELS: Record<IssueStatus, string> = {
  todo: 'To do',
  in_progress: 'In progress',
  done: 'Done',
}

export const ISSUE_PRIORITIES = ['highest', 'high', 'medium', 'low', 'lowest'] as const
export type IssuePriority = (typeof ISSUE_PRIORITIES)[number]

export const ISSUE_PRIORITY_LABELS: Record<IssuePriority, string> = {
  highest: 'Highest',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  lowest: 'Lowest',
}

export const DEFAULT_PRIORITY: IssuePriority = 'medium'
export const ISSUE_TITLE_MAX = 200
export const ESTIMATE_MAX = 9999
export const LABEL_NAME_MAX = 50
export const LABELS_PER_ISSUE_MAX = 20

/**
 * Done, total and estimate sum over all descendants (every depth, excluding the issue itself)
 * for an issue that has children. `estimate` is null when no descendant has one.
 */
export interface IssueRollup {
  done: number
  total: number
  estimate: number | null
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
  /** How `description` is stored: plain text (escaped when shown) or sanitized HTML. */
  descriptionFormat: DescriptionFormat
  assigneeId: string | null
  reporterId: string | null
  priority: IssuePriority
  /** 'YYYY-MM-DD' (no time zone), see shared/dates.ts. */
  startDate: string | null
  dueDate: string | null
  estimate: number | null
  /** Canonical label names, sorted case-insensitively. */
  labels: string[]
  createdAt: string
  updatedAt: string
}

export interface NewIssue {
  title: string
  description?: string
  descriptionFormat?: DescriptionFormat
  status?: IssueStatus
  typeId?: string
  parentId?: string
  assigneeId?: string | null
  reporterId?: string
  priority?: IssuePriority
  startDate?: string | null
  dueDate?: string | null
  labels?: string[]
  estimate?: number | null
}

export interface IssueUpdate {
  title?: string
  description?: string | null
  descriptionFormat?: DescriptionFormat
  status?: IssueStatus
  typeId?: string
  parentId?: string | null
  assigneeId?: string | null
  reporterId?: string
  priority?: IssuePriority
  startDate?: string | null
  dueDate?: string | null
  labels?: string[]
  estimate?: number | null
}

/** The most issues one bulk edit (POST /api/issues/bulk) can change. */
export const BULK_ISSUES_MAX = 500

/** Body of POST /api/issues/:id/move. Not both beforeId and afterId. */
export interface MoveIssueBody {
  parentId?: string | null
  beforeId?: string
  afterId?: string
}

/** Body of POST /api/issues/bulk. At least one change besides ids. */
export interface BulkIssueUpdate {
  ids: string[]
  status?: IssueStatus
  assigneeId?: string | null
  priority?: IssuePriority
  addLabels?: string[]
  removeLabels?: string[]
}

export const ISSUE_KEY_PREFIX = 'BRK'
export const issueKey = (number: number) => `${ISSUE_KEY_PREFIX}-${number}`
