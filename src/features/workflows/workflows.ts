// Helpers that find statuses and workflows in the list the pages load once. All of them accept
// `null` (not loaded yet, or failed to load) and then fall back on the issue's own category.
import type { Issue } from '../../../shared/issue.ts'
import {
  canTransition,
  defaultStatus,
  findStatus,
  matchStatus,
  STATUS_CATEGORY_LABELS,
  transitionRefusal,
  type StatusCategory,
  type Workflow,
  type WorkflowStatus,
} from '../../../shared/workflow.ts'

type StatusFields = Pick<Issue, 'statusId' | 'statusCategory'>

export function workflowById(workflows: Workflow[] | null, id: string | null | undefined): Workflow | null {
  if (!workflows || !id) return null
  return workflows.find((workflow) => workflow.id === id) ?? null
}

/** The workflow that has this status. Status ids are unique across workflows. */
export function workflowOfStatus(workflows: Workflow[] | null, statusId: string): Workflow | null {
  return workflows?.find((workflow) => workflow.statuses.some((status) => status.id === statusId)) ?? null
}

/**
 * The workflows the issues use, the project's own first (like `listedSchemes`). Null while the
 * workflows aren't loaded.
 */
export function listedWorkflows(
  workflows: Workflow[] | null,
  issues: readonly { statusId: string }[],
  projectWorkflowId: string | null | undefined,
): Workflow[] | null {
  if (!workflows) return null
  const result: Workflow[] = []
  const first = workflowById(workflows, projectWorkflowId)
  if (first) result.push(first)
  const seen = new Set<string>(result.map((workflow) => workflow.id))
  const seenStatuses = new Set<string>()
  for (const issue of issues) {
    if (seenStatuses.has(issue.statusId)) continue
    seenStatuses.add(issue.statusId)
    const workflow = workflowOfStatus(workflows, issue.statusId)
    if (workflow && !seen.has(workflow.id)) {
      seen.add(workflow.id)
      result.push(workflow)
    }
  }
  return result
}

export interface StatusView {
  name: string
  /** Null when the status isn't known (the workflows aren't loaded, or the status is gone). */
  color: string | null
  category: StatusCategory
  position: number
}

/** What to show for an issue's status. An unknown status shows its category's label, without a colour. */
export function statusView(workflows: Workflow[] | null, issue: StatusFields): StatusView {
  const status = workflowOfStatus(workflows, issue.statusId)?.statuses.find((candidate) => candidate.id === issue.statusId)
  if (!status) return { name: STATUS_CATEGORY_LABELS[issue.statusCategory], color: null, category: issue.statusCategory, position: 0 }
  return { name: status.name, color: status.color, category: status.category, position: status.position }
}

/**
 * The board column (a status id of `board`) an issue is drawn in: its own status when the board has
 * it, else the best match (same name and category, else the first of its category), else the board's
 * first To do status. Every card always gets a column.
 */
export function columnFor(issue: StatusFields, workflows: Workflow[] | null, board: Workflow): string {
  if (findStatus(board, issue.statusId)) return issue.statusId
  const own = statusView(workflows, issue)
  const matched = matchStatus({ name: own.name, category: own.category }, board)
  if (matched) return matched.id
  return (defaultStatus(board) ?? board.statuses[0]).id
}

/**
 * The status to write when a card is dropped in column `columnId` of `board`: the column itself for an
 * item of the board's own workflow. For an item of another workflow, the matching status of its home
 * workflow, or null when there is none or when that status would be drawn in another column.
 */
export function dropStatus(issue: StatusFields, columnId: string, workflows: Workflow[] | null, board: Workflow): string | null {
  if (findStatus(board, issue.statusId)) return columnId
  const column = findStatus(board, columnId)
  const home = workflowOfStatus(workflows, issue.statusId)
  if (!column || !home) return null
  const match: WorkflowStatus | null = matchStatus(column, home)
  if (!match) return null
  return columnFor({ statusId: match.id, statusCategory: match.category }, workflows, board) === columnId ? match.id : null
}

/** The message for a card whose own workflow has no status that fits the column. */
export function noMatchingStatusMessage(issue: { key: string; statusId: string }, columnId: string, workflows: Workflow[] | null, board: Workflow): string {
  const home = workflowOfStatus(workflows, issue.statusId)
  const column = findStatus(board, columnId)
  return `${issue.key} uses the workflow "${home?.name ?? 'of its project'}", which has no status that matches "${column?.name ?? 'that column'}".`
}

/**
 * Why a card can't be dropped in column `columnId` of `board`, or null when it can: its own workflow has
 * no status that fits the column, or its own workflow doesn't allow that move. The message is the one the
 * board shows, with the status names of the card's own workflow.
 */
export function dropRefusal(
  issue: StatusFields & { key: string },
  columnId: string,
  workflows: Workflow[] | null,
  board: Workflow,
): string | null {
  const home = workflowOfStatus(workflows, issue.statusId)
  const target = dropStatus(issue, columnId, workflows, board)
  if (target === null) return noMatchingStatusMessage(issue, columnId, workflows, board)
  const own = home ?? board
  if (canTransition(own, issue.statusId, target)) return null
  const from = findStatus(own, issue.statusId)
  const to = findStatus(own, target)
  return transitionRefusal(own.name, `${issue.key} (${from?.name ?? STATUS_CATEGORY_LABELS[issue.statusCategory]})`, to?.name ?? 'that status')
}
