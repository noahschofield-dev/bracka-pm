// Turns the loaded issues plus the search, filters and sort into the rows the tree shows.
// Pure and linear-ish (O(n log n)): it builds a child map once. See the List view section of the README.
import { endOfWeekDateOnly, isOverdue } from '../../../shared/dates.ts'
import { canHaveChild, maxDepthOf, type Hierarchy, type IssueType, type IssueTypeIconName } from '../../../shared/hierarchy.ts'
import { ISSUE_PRIORITIES, type Issue, type IssuePriority, type IssueRollup } from '../../../shared/issue.ts'
import { compareRanks } from '../../../shared/rank.ts'
import { issueDepths } from '../issues/issueDepth'
import { rankIn } from '../projects/placement'
import type { UserSummary } from '../../../shared/user.ts'
import { STATUS_CATEGORIES, STATUS_CATEGORY_LABELS, type StatusCategory, type Workflow } from '../../../shared/workflow.ts'
import type { ListSortKey } from './listColumns'
import { isFiltered, type ListQuery } from './listQuery'

export interface ListIssueRow {
  kind: 'issue'
  id: string
  /** The TreeGrid parentIdMapping. */
  treeParentId: string | null
  number: number
  /** The issue's key, e.g. 'BRK-12'. Not called `key`: React reserves that prop name. */
  code: string
  title: string
  typeId: string
  typeName: string | null
  typeIcon: IssueTypeIconName | null
  typeColor: string | null
  levelIndex: number | null
  /** The type's position within its level, for sorting by type. */
  typePosition?: number | null
  /** A child that fits the scheme's mode and max depth is possible (types for it exist, and the depth allows it). */
  canHaveChildren: boolean
  statusId: string
  statusCategory: StatusCategory
  /** The status name, or the category's label when the workflows aren't loaded. */
  statusName: string
  /** Null when the status isn't known. */
  statusColor: string | null
  /** The status's position in its workflow, for sorting. */
  statusPosition: number
  assigneeId: string | null
  /** The name, 'Unassigned' or 'Unknown user'. */
  assigneeName: string
  priority: IssuePriority
  startDate: string | null
  dueDate: string | null
  overdue: boolean
  estimate: number | null
  /** The estimate sum over descendants, or null. */
  estimateRollup: number | null
  labels: string[]
  progress: { done: number; total: number } | null
  createdAt: string
  updatedAt: string
  /** Shown only because a descendant matches. */
  isContext: boolean
  /** The TreeGrid expandStateMapping. */
  expanded: boolean
  /** The issue's home is another project: it is listed here because it was added to this project. */
  foreign: boolean
}

export interface ListAddRow {
  kind: 'add'
  /** 'add:<parentId>' or 'add:root'. */
  id: string
  treeParentId: string | null
  /** e.g. 'BRK-3', or null for the top-level row. */
  parentCode: string | null
  expanded: false
}

export type ListRow = ListIssueRow | ListAddRow

export interface BuildListRowsInput {
  /** The open project: root rows are ordered by each issue's rank in this project. */
  projectId: string
  issues: Issue[]
  /** The hierarchies of every scheme the listed issues use (see listedSchemes), or null when they couldn't be loaded. */
  hierarchies: readonly Hierarchy[] | null
  users: UserSummary[] | null
  /** Every workflow (for status names, colours and order), or null when they couldn't be loaded. */
  workflows: Workflow[] | null
  rollups: Map<string, IssueRollup>
  query: ListQuery
  currentUserId: string | null
  today: string
  expandedIds: ReadonlySet<string>
  pinnedIds: ReadonlySet<string>
  addingUnder: ReadonlySet<string>
}

interface MatchContext {
  knownTypeIds: Set<string>
  knownStatusIds: Set<string>
  currentUserId: string | null
  today: string
  weekEnd: string
}

/** True when the issue passes the search and every filter (OR within a filter, AND between filters). */
export function matchesQuery(issue: Issue, query: ListQuery, ctx: MatchContext): boolean {
  const text = query.q.trim().toLowerCase()
  if (text !== '') {
    const found =
      issue.key.toLowerCase().includes(text) ||
      String(issue.number).includes(text) ||
      issue.title.toLowerCase().includes(text)
    if (!found) return false
  }
  // Unknown type ids are ignored; when none are known the filter is off.
  const types = query.types.filter((id) => ctx.knownTypeIds.has(id))
  if (types.length > 0 && !types.includes(issue.typeId)) return false
  // Unknown status ids (an old link, a deleted status) are ignored; when none are known the filter is off.
  const statuses = query.statuses.filter((id) => ctx.knownStatusIds.has(id))
  if (statuses.length > 0 && !statuses.includes(issue.statusId)) return false
  if (query.assignees.length > 0) {
    const ok = query.assignees.some((a) =>
      a === 'me' ? ctx.currentUserId !== null && issue.assigneeId === ctx.currentUserId : a === 'unassigned' ? issue.assigneeId === null : issue.assigneeId === a,
    )
    if (!ok) return false
  }
  if (query.priorities.length > 0 && !query.priorities.includes(issue.priority)) return false
  if (query.labels.length > 0) {
    const wanted = new Set(query.labels.map((name) => name.toLowerCase()))
    if (!issue.labels.some((name) => wanted.has(name.toLowerCase()))) return false
  }
  if (query.due === 'overdue' && !isOverdue(issue.dueDate, issue.statusCategory, ctx.today)) return false
  if (query.due === 'week' && !(issue.dueDate !== null && issue.dueDate >= ctx.today && issue.dueDate <= ctx.weekEnd)) {
    return false
  }
  return true
}

type SortValue = number | string | number[] | null

function sortValue(row: ListIssueRow, key: ListSortKey): SortValue {
  switch (key) {
    case 'key':
      return row.number
    case 'type':
      return row.levelIndex === null ? null : [row.levelIndex, row.typePosition ?? 0]
    case 'summary':
      return row.title.toLowerCase() || null
    case 'status':
      return [STATUS_CATEGORIES.indexOf(row.statusCategory), row.statusPosition]
    case 'assignee':
      return row.assigneeId === null ? null : row.assigneeName.toLowerCase()
    case 'priority':
      return ISSUE_PRIORITIES.indexOf(row.priority)
    case 'startDate':
      return row.startDate
    case 'dueDate':
      return row.dueDate
    case 'estimate':
      return row.estimate
    case 'progress':
      return row.progress && row.progress.total > 0 ? row.progress.done / row.progress.total : null
    case 'createdAt':
      return row.createdAt || null
    case 'updatedAt':
      return row.updatedAt || null
  }
}

function compareValues(a: Exclude<SortValue, null>, b: Exclude<SortValue, null>, ra: ListIssueRow, rb: ListIssueRow, key: ListSortKey): number {
  if (Array.isArray(a) && Array.isArray(b)) {
    // Types: level, then position, then name. Statuses: category, then position, then name.
    return (
      a[0] - b[0] ||
      a[1] - b[1] ||
      (key === 'status' ? ra.statusName.localeCompare(rb.statusName) : (ra.typeName ?? '').localeCompare(rb.typeName ?? ''))
    )
  }
  if (typeof a === 'number' && typeof b === 'number') return a - b
  if (key === 'summary' || key === 'assignee') return String(a).localeCompare(String(b))
  return a < b ? -1 : a > b ? 1 : 0
}

/**
 * Orders two siblings. With no sort it's rank order. Otherwise it compares the sort key, then falls
 * back to rank and number. `desc` reverses only the key comparison; empty values always sort last.
 */
export function compareSiblings(
  a: ListIssueRow,
  b: ListIssueRow,
  sort: ListSortKey | null,
  dir: 'asc' | 'desc',
  ranks: Map<string, string>,
): number {
  const byRank = () => compareRanks(ranks.get(a.id) ?? '', ranks.get(b.id) ?? '') || a.number - b.number
  if (sort === null) return byRank()
  const va = sortValue(a, sort)
  const vb = sortValue(b, sort)
  if (va === null && vb === null) return byRank()
  if (va === null) return 1
  if (vb === null) return -1
  const result = compareValues(va, vb, a, b, sort)
  if (result !== 0) return dir === 'desc' ? -result : result
  return byRank()
}

export function buildListRows(input: BuildListRowsInput): { rows: ListRow[]; matchIds: Set<string>; filtered: boolean } {
  const { projectId, issues, hierarchies, users, workflows, rollups, query, currentUserId, today, expandedIds, pinnedIds, addingUnder } = input
  const filtered = isFiltered(query)

  const byId = new Map(issues.map((issue) => [issue.id, issue]))
  const ranks = new Map(issues.map((issue) => [issue.id, rankIn(issue, projectId)]))
  // Type ids are unique across schemes, so one map covers them all. The level below is looked up in the type's own scheme.
  const typeById = new Map<string, { type: IssueType; levelIndex: number; hierarchy: Hierarchy }>()
  for (const hierarchy of hierarchies ?? []) {
    hierarchy.levels.forEach((level, levelIndex) => {
      for (const type of level.types) typeById.set(type.id, { type, levelIndex, hierarchy })
    })
  }
  const userById = new Map((users ?? []).map((u) => [u.id, u]))
  const statusById = new Map((workflows ?? []).flatMap((workflow) => workflow.statuses.map((status) => [status.id, status] as const)))

  // 1. Matches.
  const ctx: MatchContext = { knownTypeIds: new Set(typeById.keys()), knownStatusIds: new Set(statusById.keys()), currentUserId, today, weekEnd: endOfWeekDateOnly(today) }
  const matchIds = new Set<string>()
  for (const issue of issues) {
    if (!filtered || pinnedIds.has(issue.id) || matchesQuery(issue, query, ctx)) matchIds.add(issue.id)
  }

  // 2. Shown set: matches plus every ancestor.
  const shown = new Set<string>()
  const walked = new Set<string>()
  for (const issue of issues) {
    if (!matchIds.has(issue.id)) continue
    let current: Issue | undefined = issue
    while (current && !walked.has(current.id)) {
      walked.add(current.id)
      shown.add(current.id)
      current = current.parentId ? byId.get(current.parentId) : undefined
    }
  }

  // 3. Rows for every shown issue. Depths are only needed when a scheme has a max depth.
  const depths = (hierarchies ?? []).some((h) => maxDepthOf(h) !== null) ? issueDepths(issues) : null
  const rowById = new Map<string, ListIssueRow>()
  for (const issue of issues) {
    if (!shown.has(issue.id)) continue
    const found = typeById.get(issue.typeId)
    const rollup = rollups.get(issue.id) ?? null
    const assignee = issue.assigneeId === null ? null : (userById.get(issue.assigneeId) ?? null)
    rowById.set(issue.id, {
      kind: 'issue',
      id: issue.id,
      treeParentId: issue.parentId !== null && shown.has(issue.parentId) ? issue.parentId : null,
      number: issue.number,
      code: issue.key,
      title: issue.title,
      typeId: issue.typeId,
      typeName: found?.type.name ?? null,
      typeIcon: found?.type.icon ?? null,
      typeColor: found?.type.color ?? null,
      levelIndex: found?.levelIndex ?? null,
      typePosition: found?.type.position ?? null,
      canHaveChildren: found ? canHaveChild(found.hierarchy, issue.typeId, depths?.get(issue.id) ?? 0) : false,
      statusId: issue.statusId,
      statusCategory: issue.statusCategory,
      statusName: statusById.get(issue.statusId)?.name ?? STATUS_CATEGORY_LABELS[issue.statusCategory],
      statusColor: statusById.get(issue.statusId)?.color ?? null,
      statusPosition: statusById.get(issue.statusId)?.position ?? 0,
      assigneeId: issue.assigneeId,
      assigneeName: issue.assigneeId === null ? 'Unassigned' : (assignee?.name ?? 'Unknown user'),
      priority: issue.priority,
      startDate: issue.startDate,
      dueDate: issue.dueDate,
      overdue: isOverdue(issue.dueDate, issue.statusCategory, today),
      estimate: issue.estimate,
      estimateRollup: rollup?.estimate ?? null,
      labels: issue.labels,
      progress: rollup ? { done: rollup.done, total: rollup.total } : null,
      createdAt: issue.createdAt,
      updatedAt: issue.updatedAt,
      isContext: !matchIds.has(issue.id),
      expanded: false,
      foreign: issue.projectId !== projectId,
    })
  }

  // Corrupt data (a parent cycle): whatever isn't reachable from a root becomes a root itself.
  const group = (): Map<string | null, ListIssueRow[]> => {
    const map = new Map<string | null, ListIssueRow[]>()
    for (const row of rowById.values()) {
      const list = map.get(row.treeParentId)
      if (list) list.push(row)
      else map.set(row.treeParentId, [row])
    }
    return map
  }
  let children = group()
  const reached = new Set<string>()
  const queue = [...(children.get(null) ?? [])]
  while (queue.length > 0) {
    const row = queue.pop()!
    if (reached.has(row.id)) continue
    reached.add(row.id)
    queue.push(...(children.get(row.id) ?? []))
  }
  if (reached.size < rowById.size) {
    for (const row of rowById.values()) if (!reached.has(row.id)) row.treeParentId = null
    children = group()
  }
  for (const list of children.values()) list.sort((a, b) => compareSiblings(a, b, query.sort, query.dir, ranks))

  // 4. Emit depth-first, parents before children, with an add row after each parent's last child.
  const rows: ListRow[] = []
  type Frame = { row: ListIssueRow; kids: ListIssueRow[]; next: number }
  const stack: Frame[] = []
  const open = (row: ListIssueRow) => {
    const kids = children.get(row.id) ?? []
    row.expanded = filtered ? kids.length > 0 : expandedIds.has(row.id)
    if (kids.length === 0 && addingUnder.has(row.id)) row.expanded = true
    rows.push(row)
    stack.push({ row, kids, next: 0 })
  }
  for (const root of children.get(null) ?? []) {
    open(root)
    while (stack.length > 0) {
      const frame = stack[stack.length - 1]
      if (frame.next < frame.kids.length) {
        open(frame.kids[frame.next++])
        continue
      }
      stack.pop()
      const { row, kids } = frame
      if (hierarchies && row.canHaveChildren && (kids.length > 0 || addingUnder.has(row.id))) {
        rows.push({ kind: 'add', id: `add:${row.id}`, treeParentId: row.id, parentCode: row.code, expanded: false })
      }
    }
  }
  if (!(filtered && matchIds.size === 0)) {
    rows.push({ kind: 'add', id: 'add:root', treeParentId: null, parentCode: null, expanded: false })
  }
  return { rows, matchIds, filtered }
}

/** For each issue row, the previous and next issue row with the same parent, in display order. Add rows are skipped. */
export function siblingNeighbours(rows: ListRow[]): Map<string, { previousId: string | null; nextId: string | null }> {
  const neighbours = new Map<string, { previousId: string | null; nextId: string | null }>()
  const last = new Map<string | null, string>()
  for (const row of rows) {
    if (row.kind !== 'issue') continue
    const previousId = last.get(row.treeParentId) ?? null
    neighbours.set(row.id, { previousId, nextId: null })
    if (previousId !== null) neighbours.get(previousId)!.nextId = row.id
    last.set(row.treeParentId, row.id)
  }
  return neighbours
}

/** Ids of the matching issue rows that can be seen: every ancestor is expanded, and not just context. */
export function visibleMatchIds(rows: ListRow[], matchIds: Set<string>): string[] {
  const visible = new Map<string, boolean>()
  const expanded = new Map<string, boolean>()
  const result: string[] = []
  for (const row of rows) {
    if (row.kind !== 'issue') continue
    const parentVisible = row.treeParentId === null ? true : (visible.get(row.treeParentId) ?? false) && (expanded.get(row.treeParentId) ?? false)
    visible.set(row.id, parentVisible)
    expanded.set(row.id, row.expanded)
    if (parentVisible && !row.isContext && matchIds.has(row.id)) result.push(row.id)
  }
  return result
}

function sameRow(a: ListRow, b: ListRow): boolean {
  if (a.kind !== b.kind) return false
  const left = a as unknown as Record<string, unknown>
  const right = b as unknown as Record<string, unknown>
  const keys = new Set([...Object.keys(left), ...Object.keys(right)])
  for (const key of keys) {
    const x = left[key]
    const y = right[key]
    if (x === y) continue
    if (key === 'labels' && Array.isArray(x) && Array.isArray(y) && x.join('\u0000') === y.join('\u0000')) continue
    if (key === 'progress' && x && y && typeof x === 'object' && typeof y === 'object') {
      const px = x as { done: number; total: number }
      const py = y as { done: number; total: number }
      if (px.done === py.done && px.total === py.total) continue
    }
    return false
  }
  return true
}

/**
 * Compares two row lists. `structural` means the sequence of id and parent pairs differs (rows
 * were added, removed, moved or reordered); the tree must be rebuilt. Otherwise `changed` lists
 * the rows whose fields differ, which can be updated in place.
 */
export function rowsChanged(previous: ListRow[], next: ListRow[]): { structural: boolean; changed: ListRow[] } {
  if (previous.length !== next.length) return { structural: true, changed: [] }
  const changed: ListRow[] = []
  for (let i = 0; i < next.length; i++) {
    const before = previous[i]
    const after = next[i]
    if (before.id !== after.id || before.treeParentId !== after.treeParentId) return { structural: true, changed: [] }
    if (!sameRow(before, after)) changed.push(after)
  }
  return { structural: false, changed }
}
