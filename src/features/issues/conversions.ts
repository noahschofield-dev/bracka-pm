// Pure helpers for "Make subtask of…", "Promote" and "Change type": which parents and types an
// issue can take, judged from the loaded issues (the server makes the final check).
import {
  defaultChildType,
  depthLimitRefusal,
  findType,
  fittingTypes,
  maxDepthOf,
  type Hierarchy,
  type IssueType,
} from '../../../shared/hierarchy.ts'
import type { Issue } from '../../../shared/issue.ts'
import { issueDepths, subtreeOf } from './issueDepth'
import type { ParentOption } from './issueForm'

const childTypeIdsOf = (issues: Issue[], issue: Issue) => issues.filter((i) => i.parentId === issue.id).map((i) => i.typeId)

/**
 * The types `issue` could have under the issue `parentId` (null = the top level) that also fit its
 * child issues. Empty when none does, or when the parent isn't loaded.
 */
export function conversionTypes(issues: Issue[], h: Hierarchy, issue: Issue, parentId: string | null): IssueType[] {
  let parentTypeId: string | null = null
  if (parentId !== null) {
    const parent = issues.find((i) => i.id === parentId)
    if (!parent) return []
    parentTypeId = parent.typeId
  }
  return fittingTypes(h, parentTypeId, childTypeIdsOf(issues, issue))
}

/**
 * The parents "Make subtask of…" offers, newest first: issues of the same project that are not the
 * issue or one of its descendants, that would not make the tree too deep, and under which some type
 * fits. The current parent is always offered.
 */
export function subtaskParentOptions(issues: Issue[], h: Hierarchy, issue: Issue): ParentOption[] {
  const subject = subtreeOf(issues, issue.id)
  const depths = maxDepthOf(h) === null ? null : issueDepths(issues)
  const childTypeIds = childTypeIdsOf(issues, issue)
  const fitsDepth = (i: Issue) =>
    depths === null || i.id === issue.parentId || depthLimitRefusal(h, (depths.get(i.id) ?? 0) + 1 + subject.levels) === null
  return issues
    .filter((i) => i.projectId === issue.projectId && !subject.ids.has(i.id))
    .filter((i) => i.id === issue.parentId || (fitsDepth(i) && fittingTypes(h, i.typeId, childTypeIds).length > 0))
    .sort((a, b) => b.number - a.number)
    .flatMap((i) => {
      const type = findType(h, i.typeId)?.type
      if (!type) return []
      return [{ id: i.id, key: i.key, number: i.number, title: i.title, typeName: type.name, typeIcon: type.icon, typeColor: type.color }]
    })
}

/**
 * The type to preselect among `types`: the issue's current type if it is there, else the default
 * type for a child of the parent, else the first. Null when `types` is empty.
 */
export function preferredType(h: Hierarchy, types: IssueType[], issue: Issue, parentTypeId: string | null): string | null {
  if (types.some((t) => t.id === issue.typeId)) return issue.typeId
  const fallback = parentTypeId === null ? null : defaultChildType(h, parentTypeId)
  if (fallback && types.some((t) => t.id === fallback.id)) return fallback.id
  return types[0]?.id ?? null
}

export type PromotePlan =
  | { kind: 'now' }
  | { kind: 'choose'; parentId: string | null; types: IssueType[] }
  | { kind: 'refused'; reason: string }

/** What "Promote" does: run at once when the type fits, ask for a type when it must change, or refuse. */
export function planPromote(issues: Issue[], h: Hierarchy, issue: Issue): PromotePlan {
  const parent = issue.parentId ? issues.find((i) => i.id === issue.parentId) : undefined
  if (!parent) return { kind: 'refused', reason: `${issue.key} is already at the top level.` }
  const types = conversionTypes(issues, h, issue, parent.parentId)
  if (types.length === 0) {
    return { kind: 'refused', reason: `Can't promote ${issue.key}: no issue type fits both the level above and its child issues.` }
  }
  if (types.some((t) => t.id === issue.typeId)) return { kind: 'now' }
  return { kind: 'choose', parentId: parent.parentId, types }
}
