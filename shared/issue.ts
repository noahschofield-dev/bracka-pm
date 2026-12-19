// Types and constants shared by the API (server/) and the frontend (src/).
// Keep this file free of runtime dependencies so both sides can import it.
import type { TypeMap } from './hierarchy.ts'
import type { DescriptionFormat } from './richText.ts'
import type { StatusCategory, StatusMap } from './workflow.ts'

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

/** An issue's place in a project other than its home project. */
export interface IssuePlacement {
  projectId: string
  /** The section of that project the issue is in. */
  sectionId: string
  /** The issue's order in that project's list (plain string order). */
  rank: string
}

/** An issue as returned by the API (dates are ISO strings). */
export interface Issue {
  id: string
  /** The project this issue belongs to. */
  projectId: string
  /** Sequence number inside the project. Shown as <PROJECT KEY>-<number>, see `key`. */
  number: number
  /** The display key, e.g. BRK-12, built by the server from the project's current key. */
  key: string
  title: string
  description: string | null
  /** The issue's status: one of the statuses of its home project's workflow (see shared/workflow.ts). */
  statusId: string
  /** The category of that status. */
  statusCategory: StatusCategory
  /** When the issue entered a Done status (ISO string), or null while its status isn't Done. */
  completedAt: string | null
  /** The issue's type (see shared/hierarchy.ts). Its level is the type's level. */
  typeId: string
  /** The parent issue, on a level that fits the scheme's mode (one level up in strict mode). Null when there is none. */
  parentId: string | null
  /** Fractional order key (see shared/rank.ts). Compare with plain string order. This is the order in the home project. */
  rank: string
  /** The issue's section in its home project. Null for an issue with a parent (it follows its root item). */
  sectionId: string | null
  /** The other projects the issue is in, ordered by project key. Always empty for an issue with a parent. */
  extraProjects: IssuePlacement[]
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
  /** Required: the project the issue is created in. */
  projectId: string
  title: string
  description?: string
  descriptionFormat?: DescriptionFormat
  /** Defaults to the first To do status of the project's workflow. */
  statusId?: string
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
  statusId?: string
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
  /** For a top-level move: the project whose order changes. Defaults to the issue's home project. */
  projectId?: string
  /** With a parentId: also change the issue's type in the same step. */
  typeId?: string
}

/** Body of POST /api/issues/:id/promote. */
export interface PromoteIssueBody {
  /** Also change the issue's type in the same step. */
  typeId?: string
}

/** The most levels GET /api/issues/:id/subtree?depth= can ask for. */
export const SUBTREE_DEPTH_MAX = 1000

/** Body of POST /api/issues/bulk. At least one change besides ids. */
export interface BulkIssueUpdate {
  ids: string[]
  statusId?: string
  assigneeId?: string | null
  priority?: IssuePriority
  addLabels?: string[]
  removeLabels?: string[]
}

/** Body of POST /api/issues/:id/move-to-project. `detach` is needed when the issue has a parent. */
export interface MoveToProjectBody {
  projectId: string
  detach?: boolean
  /** Needed when the target project uses another hierarchy scheme: each type being moved -> a type there. */
  typeMap?: TypeMap
  /** Needed when the target project uses another workflow: each status being moved -> a status there. */
  statusMap?: StatusMap
}

/** `movedIds` lists the moved issue and all its descendants, root first. */
export interface MoveToProjectResult {
  issue: Issue
  movedIds: string[]
}

/**
 * The issue's section and rank in one project: its own values in its home project, the matching
 * extra placement in another, or null when it isn't listed there.
 */
export function placementIn(
  issue: Pick<Issue, 'projectId' | 'sectionId' | 'rank' | 'extraProjects'>,
  projectId: string,
): { sectionId: string | null; rank: string } | null {
  if (issue.projectId === projectId) return { sectionId: issue.sectionId, rank: issue.rank }
  const extra = issue.extraProjects.find((placement) => placement.projectId === projectId)
  return extra ? { sectionId: extra.sectionId, rank: extra.rank } : null
}

export const issueKey = (projectKey: string, number: number) => `${projectKey}-${number}`

const ISSUE_KEY_TEXT = /^([A-Za-z][A-Za-z0-9]{1,9})-([1-9][0-9]*)$/
const ISSUE_NUMBER_MAX = 2147483647

/** Reads text like "brk-12" into an upper-case project key and a number, or null when it isn't a key. */
export function parseIssueKey(text: string): { projectKey: string; number: number } | null {
  const match = ISSUE_KEY_TEXT.exec(text.trim())
  if (!match) return null
  if (match[2].length > 10) return null
  const number = Number(match[2])
  if (number > ISSUE_NUMBER_MAX) return null
  return { projectKey: match[1].toUpperCase(), number }
}
