// Pure helpers shared by the create dialog and the details panel.
import { ESTIMATE_MAX, type Issue } from '../../../shared/issue.ts'
import {
  depthLimitRefusal,
  findType,
  maxDepthOf,
  parentTypes,
  type Hierarchy,
  type IssueTypeIconName,
} from '../../../shared/hierarchy.ts'
import { compareRanks } from '../../../shared/rank.ts'
import { issueDepths, subtreeOf } from './issueDepth'

/** Which control a server `field` belongs to, for error messages. */
export const ISSUE_FIELD_LABELS: Record<string, string> = {
  title: 'Summary',
  description: 'Description',
  descriptionFormat: 'Description',
  typeId: 'Type',
  parentId: 'Parent',
  projectId: 'Project',
  assigneeId: 'Assignee',
  reporterId: 'Reporter',
  priority: 'Priority',
  startDate: 'Start date',
  dueDate: 'Due date',
  labels: 'Labels',
  estimate: 'Estimate',
  statusId: 'Status',
  sectionId: 'Section',
}

export const ESTIMATE_ERROR = `Estimate must be a whole number from 0 to ${ESTIMATE_MAX}`
export const DATE_ORDER_ERROR = "Due date can't be before the start date."

export interface ParentOption {
  id: string
  key: string
  number: number
  title: string
  typeName: string
  typeIcon: IssueTypeIconName
  typeColor: string
}

/**
 * Issues whose type can be a parent of `typeId` in the scheme's mode, newest first. Only issues whose
 * home is `projectId` count: a project also lists other projects' items, which can't be parents here.
 * With `issueId` (an existing issue), the issue itself and its descendants are left out, and so are
 * parents that would make the tree deeper than the max depth. The issue's current parent stays.
 */
export function parentOptions(
  issues: Issue[],
  hierarchy: Hierarchy,
  typeId: string,
  projectId: string,
  issueId?: string,
): ParentOption[] {
  const allowed = new Set(parentTypes(hierarchy, typeId).map((t) => t.id))
  if (allowed.size === 0) return []
  const subject = issueId === undefined ? null : subtreeOf(issues, issueId)
  const excluded = subject?.ids ?? new Set<string>()
  const depths = maxDepthOf(hierarchy) === null ? null : issueDepths(issues)
  const currentParentId = issueId === undefined ? null : (issues.find((i) => i.id === issueId)?.parentId ?? null)
  const fitsDepth = (i: Issue) =>
    depths === null ||
    i.id === currentParentId ||
    depthLimitRefusal(hierarchy, (depths.get(i.id) ?? 0) + 1 + (subject?.levels ?? 1)) === null
  return issues
    .filter((i) => i.projectId === projectId && allowed.has(i.typeId) && !excluded.has(i.id) && fitsDepth(i))
    .sort((a, b) => b.number - a.number)
    .flatMap((i) => {
      const type = findType(hierarchy, i.typeId)?.type
      if (!type) return []
      return [{ id: i.id, key: i.key, number: i.number, title: i.title, typeName: type.name, typeIcon: type.icon, typeColor: type.color }]
    })
}

/** Matches the key ("BRK-12" or "12") or the title, case-insensitively. Newest first, capped. */
export function filterParentOptions(options: ParentOption[], text: string, limit = 50): ParentOption[] {
  const query = text.trim().toLowerCase()
  const matches =
    query === ''
      ? options
      : options.filter(
          (o) =>
            o.key.toLowerCase().includes(query) ||
            String(o.number).includes(query) ||
            o.title.toLowerCase().includes(query),
        )
  return [...matches].sort((a, b) => b.number - a.number).slice(0, limit)
}

/** An empty string means no estimate. */
export function parseEstimate(raw: string): { value: number | null } | { error: string } {
  const text = raw.trim()
  if (text === '') return { value: null }
  if (!/^\d+$/.test(text)) return { error: ESTIMATE_ERROR }
  const value = Number(text)
  if (value > ESTIMATE_MAX) return { error: ESTIMATE_ERROR }
  return { value }
}

export function dateOrderError(start: string | null, due: string | null): string | null {
  return start !== null && due !== null && due < start ? DATE_ORDER_ERROR : null
}

/** The parent chain, root first, excluding the issue. Safe against cycles in bad data. */
export function ancestorsOf(issues: Issue[], id: string): Issue[] {
  const byId = new Map(issues.map((i) => [i.id, i]))
  const chain: Issue[] = []
  const seen = new Set<string>([id])
  let current = byId.get(id)
  while (current?.parentId && !seen.has(current.parentId)) {
    const parent = byId.get(current.parentId)
    if (!parent) break
    seen.add(parent.id)
    chain.unshift(parent)
    current = parent
  }
  return chain
}

/** Direct children in rank order. */
export function childrenOf(issues: Issue[], id: string): Issue[] {
  return issues
    .filter((i) => i.parentId === id)
    .sort((a, b) => compareRanks(a.rank, b.rank) || a.number - b.number)
}

/** True when the editor's HTML has no visible text (e.g. "<p><br></p>"). */
export function isBlankHtml(html: string): boolean {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  if (doc.body.querySelector('hr')) return false
  return (doc.body.textContent ?? '').replace(/\u00a0/g, '').trim() === ''
}
