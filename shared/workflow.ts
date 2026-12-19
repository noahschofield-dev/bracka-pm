// Workflow types and helpers shared by the API (server/) and the frontend (src/).
// Keep this file free of runtime dependencies so both sides can import it.

export const STATUS_CATEGORIES = ['todo', 'in_progress', 'done'] as const
export type StatusCategory = (typeof STATUS_CATEGORIES)[number]

export const STATUS_CATEGORY_LABELS: Record<StatusCategory, string> = {
  todo: 'To do',
  in_progress: 'In progress',
  done: 'Done',
}

/** The longest workflow or status name. */
export const WORKFLOW_NAME_MAX = 50

export interface WorkflowStatus {
  id: string
  name: string
  category: StatusCategory
  /** Lowercase #rrggbb. */
  color: string
  /** 0 to n-1, in display order. */
  position: number
  /** Issues using this status, in any project (archived ones included). */
  issueCount: number
}

export interface Workflow {
  id: string
  name: string
  isDefault: boolean
  /** Projects using this workflow (archived ones included). */
  projectCount: number
  /** In position order. */
  statuses: WorkflowStatus[]
  /** When true, an item may only change status along `transitions`. Off by default. */
  enforceTransitions: boolean
  /** The saved moves, ordered by the from status's position, then the to status's. Also filled while the rule is off. */
  transitions: StatusTransition[]
}

/** One allowed move: items may change from `fromId` to `toId`. Both belong to the same workflow and differ. */
export interface StatusTransition {
  fromId: string
  toId: string
}

/** One status a project's own items use, and how many items use it. */
export interface StatusUsage {
  statusId: string
  name: string
  category: StatusCategory
  count: number
}

/** Status in use -> status in the target workflow. */
export type StatusMap = Record<string, string>

export function findStatus(workflow: Workflow, statusId: string): WorkflowStatus | undefined {
  return workflow.statuses.find((status) => status.id === statusId)
}

/** The status new items start in: the first To do status by position. */
export function defaultStatus(workflow: Workflow): WorkflowStatus | undefined {
  return [...workflow.statuses].sort((a, b) => a.position - b.position).find((status) => status.category === 'todo')
}

/**
 * The status in `target` that best matches: the same name (case-insensitive) and category, else
 * the first of that category by position, else null.
 */
export function matchStatus<T extends { name: string; category: StatusCategory; position: number }>(
  status: { name: string; category: StatusCategory },
  target: { statuses: T[] },
): T | null {
  const sorted = [...target.statuses].sort((a, b) => a.position - b.position)
  const name = status.name.toLowerCase()
  const sameName = sorted.find((candidate) => candidate.category === status.category && candidate.name.toLowerCase() === name)
  if (sameName) return sameName
  return sorted.find((candidate) => candidate.category === status.category) ?? null
}

/** A preselected mapping for the statuses in use. Statuses without a match are left out. */
export function suggestStatusMap(used: { statusId: string; name: string; category: StatusCategory }[], target: Workflow): StatusMap {
  const map: StatusMap = {}
  for (const status of used) {
    const match = matchStatus(status, target)
    if (match) map[status.statusId] = match.id
  }
  return map
}

/** True when the rule is off, when the status doesn't change, or when the move is listed. */
export function canTransition(workflow: Workflow, fromId: string, toId: string): boolean {
  if (!workflow.enforceTransitions || fromId === toId) return true
  return workflow.transitions.some((transition) => transition.fromId === fromId && transition.toId === toId)
}

/**
 * The statuses every one of `fromIds` can move to, in position order. With one id that includes the
 * status itself (staying is always allowed).
 */
export function allowedStatuses(workflow: Workflow, fromIds: string[]): WorkflowStatus[] {
  return [...workflow.statuses]
    .sort((a, b) => a.position - b.position)
    .filter((status) => fromIds.every((fromId) => canTransition(workflow, fromId, status.id)))
}

/** The message for a refused move. `items` is the ready-made list, such as `BRK-4 (To do)`. */
export function transitionRefusal(workflowName: string, items: string, toName: string): string {
  return `The workflow "${workflowName}" doesn't allow moving ${items} to "${toName}".`
}
