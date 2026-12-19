// What a drop (or a Move up / Move down) means, checked against the hierarchy rules before any
// request is sent. The server checks the same rules again (server/hierarchy/rules.ts planMove).
import { depthLimitRefusal, findType, maxDepthOf, parentRefusal, type Hierarchy } from '../../../shared/hierarchy.ts'
import type { Issue, MoveIssueBody } from '../../../shared/issue.ts'
import { issueDepths, subtreeOf } from '../issues/issueDepth'
import type { ListRow } from './listRows'

/** Where in the target row the pointer was: its top, middle or bottom third. */
export type DropPosition = 'above' | 'child' | 'below'

export type DropPlan =
  | { kind: 'none' }
  | { kind: 'refused'; reason: string }
  | { kind: 'move'; body: MoveIssueBody; newParentId: string | null }

/** A reason the dragged issue can't go under `newParentId`, or null when it can. */
export function moveTargetCheck(
  issues: Issue[],
  hierarchy: Hierarchy,
  draggedId: string,
  newParentId: string | null,
): string | null {
  // D3: any issue may be on the top level.
  if (newParentId === null) return null
  const byId = new Map(issues.map((issue) => [issue.id, issue]))
  const dragged = byId.get(draggedId)
  const parent = byId.get(newParentId)
  if (!dragged || !parent) return 'that issue no longer exists.'

  const seen = new Set<string>()
  for (let current: Issue | undefined = parent; current && !seen.has(current.id); current = current.parentId ? byId.get(current.parentId) : undefined) {
    if (current.id === draggedId) return "it can't go under itself or one of its own child issues."
    seen.add(current.id)
  }

  if (parent.projectId !== dragged.projectId) {
    return `${parent.key} is in another project. A parent must be in the same project.`
  }
  if (dragged.extraProjects.length > 0) return "it's also in other projects. Remove it from them first."

  const draggedType = findType(hierarchy, dragged.typeId)
  const parentType = findType(hierarchy, parent.typeId)
  if (!draggedType || !parentType) return 'its issue type is unknown.'
  const levelRefusal = parentRefusal(hierarchy, dragged.typeId, { key: parent.key, typeId: parent.typeId })
  if (levelRefusal !== null) return levelRefusal
  // The depths are only worked out with a max depth, because this runs while dragging.
  if (maxDepthOf(hierarchy) !== null) {
    const parentLevel = (issueDepths(issues).get(parent.id) ?? 0) + 1
    return depthLimitRefusal(hierarchy, parentLevel + subtreeOf(issues, draggedId).levels)
  }
  return null
}

export function planDrop(input: {
  issues: Issue[]
  hierarchy: Hierarchy | null
  draggedId: string
  target: ListRow
  position: DropPosition
}): DropPlan {
  const { issues, hierarchy, draggedId, target, position } = input
  if (target.id === draggedId) return { kind: 'none' }
  if (!hierarchy) return { kind: 'refused', reason: "issue types couldn't be loaded." }

  let newParentId: string | null
  let body: MoveIssueBody
  if (target.kind === 'add') {
    // Any part of an add row means "last child of that parent".
    newParentId = target.treeParentId
    body = { parentId: newParentId }
  } else if (position === 'child') {
    newParentId = target.id
    body = { parentId: target.id }
  } else {
    const real = issues.find((issue) => issue.id === target.id)
    if (!real) return { kind: 'none' }
    newParentId = real.parentId
    body = position === 'above' ? { parentId: newParentId, beforeId: target.id } : { parentId: newParentId, afterId: target.id }
  }

  const reason = moveTargetCheck(issues, hierarchy, draggedId, newParentId)
  if (reason !== null) return { kind: 'refused', reason }
  return { kind: 'move', body, newParentId }
}

/** The body for Move up / Move down, or null when there's no sibling in that direction. */
export function planMoveStep(
  neighbours: Map<string, { previousId: string | null; nextId: string | null }>,
  id: string,
  direction: 'up' | 'down',
): MoveIssueBody | null {
  const entry = neighbours.get(id)
  if (!entry) return null
  if (direction === 'up') return entry.previousId ? { beforeId: entry.previousId } : null
  return entry.nextId ? { afterId: entry.nextId } : null
}
