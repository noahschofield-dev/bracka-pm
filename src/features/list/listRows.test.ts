import { describe, expect, it } from 'vitest'
import { computeRollups } from '../../../shared/rollup.ts'
import type { Issue } from '../../../shared/issue.ts'
import { hierarchy, makeIssue, users, ada, bob, workflow } from '../../test/fixtures'
import { EMPTY_LIST_QUERY, type ListQuery } from './listQuery'
import {
  buildListRows,
  compareSiblings,
  rowsChanged,
  siblingNeighbours,
  visibleMatchIds,
  type BuildListRowsInput,
  type ListAddRow,
  type ListIssueRow,
  type ListRow,
} from './listRows'


let n = 0
const mk = (title: string, o: Partial<Issue> = {}) => {
  n += 1
  return makeIssue({ title, rank: `a${String(n).padStart(5, '0')}`, ...o })
}

const none = new Set<string>()
function build(issues: Issue[], o: Partial<BuildListRowsInput> = {}) {
  return buildListRows({
    projectId: 'p-brk',
    issues,
    hierarchies: [hierarchy],
    users,
    workflows: [workflow],
    rollups: computeRollups(issues),
    query: EMPTY_LIST_QUERY,
    currentUserId: ada.id,
    today: '2026-12-16',
    expandedIds: none,
    pinnedIds: none,
    addingUnder: none,
    ...o,
  })
}
const q = (o: Partial<ListQuery>): ListQuery => ({ ...EMPTY_LIST_QUERY, ...o })
const issueRows = (rows: ListRow[]) => rows.filter((r): r is ListIssueRow => r.kind === 'issue')
const ids = (rows: ListRow[]) => rows.map((r) => r.id)
const titleOf = (issues: Issue[]) => (id: string) => issues.find((i) => i.id === id)?.title ?? id

function tree() {
  const epic = mk('Epic A', { typeId: 't-epic' })
  const s1 = mk('Story 1', { typeId: 't-story', parentId: epic.id })
  const s2 = mk('Story 2', { typeId: 't-story', parentId: epic.id })
  const sub1 = mk('Login sub', { typeId: 't-sub', parentId: s1.id })
  const sub2 = mk('Other sub', { typeId: 't-sub', parentId: s1.id })
  const task = mk('Root task', { typeId: 't-task' })
  return { epic, s1, s2, sub1, sub2, task, all: [epic, s1, s2, sub1, sub2, task] }
}

describe('buildListRows: tree', () => {
  it('E24: roots in rank order, children after parent in rank order, treeParentId matches parentId', () => {
    const t = tree()
    // Provide the issues shuffled; order must come from rank.
    const shuffled = [t.task, t.sub2, t.s2, t.epic, t.sub1, t.s1]
    const { rows } = build(shuffled)
    expect(ids(issueRows(rows))).toEqual([t.epic.id, t.s1.id, t.sub1.id, t.sub2.id, t.s2.id, t.task.id])
    for (const r of issueRows(rows)) {
      expect(r.treeParentId).toBe(shuffled.find((i) => i.id === r.id)!.parentId)
    }
  })

  it('E24: a parentless Sub-task is a root, and only add:root is emitted when no parent has shown children', () => {
    const a = mk('Lonely sub', { typeId: 't-sub' })
    const t1 = mk('Task', { typeId: 't-task' })
    const { rows } = build([a, t1])
    expect(ids(rows)).toEqual([a.id, t1.id, 'add:root'])
    expect((rows[0] as ListIssueRow).treeParentId).toBeNull()
  })

  it('E24: an empty list has only add:root', () => {
    expect(ids(build([]).rows)).toEqual(['add:root'])
  })

  it('E34: an issue whose parent is not in the list is a root', () => {
    const orphan = mk('Orphan', { typeId: 't-story', parentId: 'missing' })
    const { rows } = build([orphan])
    expect((rows[0] as ListIssueRow).treeParentId).toBeNull()
  })

  it('E33: a parent cycle still shows both issues, as roots, and finishes', () => {
    const a = mk('A', { typeId: 't-story' })
    const b = mk('B', { typeId: 't-story', parentId: a.id })
    a.parentId = b.id
    const { rows } = build([a, b])
    const found = issueRows(rows)
    expect(found.map((r) => r.id).sort()).toEqual([a.id, b.id].sort())
    expect(found.every((r) => r.treeParentId === null)).toBe(true)
  })

  it('fills row fields: type, assignee name, unknown user, progress, estimate rollup, overdue', () => {
    const epic = mk('E', { typeId: 't-epic', assigneeId: bob.id })
    const s = mk('S', { typeId: 't-story', parentId: epic.id, statusId: 'st-done', statusCategory: 'done', estimate: 3, dueDate: '2026-12-01' })
    const t = mk('T', { typeId: 't-task', assigneeId: 'ghost', dueDate: '2026-12-01' })
    const odd = mk('Odd', { typeId: 'nope' })
    const { rows } = build([epic, s, t, odd])
    const byId = new Map(issueRows(rows).map((r) => [r.id, r]))
    expect(byId.get(epic.id)).toMatchObject({ code: `BRK-${epic.number}`, typeName: 'Epic', assigneeName: 'Bob Byron', canHaveChildren: true, progress: { done: 1, total: 1 }, estimateRollup: 3 })
    expect(byId.get(s.id)).toMatchObject({ statusId: 'st-done', statusCategory: 'done', overdue: false, canHaveChildren: true, progress: null })
    expect(byId.get(t.id)).toMatchObject({ assigneeName: 'Unknown user', overdue: true })
    expect(byId.get(odd.id)).toMatchObject({ typeName: null, canHaveChildren: false })
    expect(byId.get(s.id)!.assigneeName).toBe('Unassigned')
  })

  it('users null gives Unknown user for assigned issues; hierarchies null gives unknown types and no add rows under parents', () => {
    const epic = mk('E', { typeId: 't-epic', assigneeId: ada.id })
    const s = mk('S', { typeId: 't-story', parentId: epic.id })
    const { rows } = build([epic, s], { hierarchies: null, users: null })
    expect(ids(rows)).toEqual([epic.id, s.id, 'add:root'])
    expect((rows[0] as ListIssueRow).assigneeName).toBe('Unknown user')
    expect((rows[0] as ListIssueRow).typeName).toBeNull()
  })
})

describe('buildListRows: search and filters', () => {
  it('E25: a search matching a Sub-task shows Epic and Story as context, expanded, without the siblings', () => {
    const t = tree()
    const { rows } = build(t.all, { query: q({ q: 'login' }) })
    expect(ids(issueRows(rows))).toEqual([t.epic.id, t.s1.id, t.sub1.id])
    const byId = new Map(issueRows(rows).map((r) => [r.id, r]))
    expect(byId.get(t.epic.id)).toMatchObject({ isContext: true, expanded: true })
    expect(byId.get(t.s1.id)).toMatchObject({ isContext: true, expanded: true })
    expect(byId.get(t.sub1.id)).toMatchObject({ isContext: false })
    expect(ids(rows)).not.toContain(t.sub2.id)
    expect(ids(rows)).not.toContain(t.s2.id)
  })

  it('E26: BRK-n, brk-n and n all match issue n (and anything containing it)', () => {
    const a = mk('Alpha')
    const b = mk('Beta')
    for (const text of [`BRK-${a.number}`, `brk-${a.number}`, String(a.number)]) {
      const { matchIds } = build([a, b], { query: q({ q: text }) })
      expect(matchIds.has(a.id)).toBe(true)
    }
    const c = mk('Mentions the number', { title: `see ${a.number} please` })
    const { matchIds } = build([a, b, c], { query: q({ q: String(a.number) }) })
    expect(matchIds.has(c.id)).toBe(true)
    if (!String(b.number).includes(String(a.number))) expect(matchIds.has(b.id)).toBe(false)
  })

  it('E27: OR within a filter, AND between filters', () => {
    const label = ['Frontend']
    const hit1 = mk('hit1', { statusId: 'st-todo', statusCategory: 'todo', assigneeId: ada.id, labels: label })
    const hit2 = mk('hit2', { statusId: 'st-progress', statusCategory: 'in_progress', assigneeId: ada.id, labels: ['frontend'] })
    const wrongStatus = mk('x1', { statusId: 'st-done', statusCategory: 'done', assigneeId: ada.id, labels: label })
    const wrongAssignee = mk('x2', { statusId: 'st-todo', statusCategory: 'todo', assigneeId: bob.id, labels: label })
    const wrongLabel = mk('x3', { statusId: 'st-todo', statusCategory: 'todo', assigneeId: ada.id, labels: ['Back'] })
    const all = [hit1, hit2, wrongStatus, wrongAssignee, wrongLabel]
    const { matchIds } = build(all, {
      query: q({ statuses: ['st-todo', 'st-progress'], assignees: ['me'], labels: ['Frontend'] }),
    })
    expect([...matchIds].sort()).toEqual([hit1.id, hit2.id].sort())
  })

  it('E27: unassigned, me without a current user, and unknown type ids', () => {
    const a = mk('a', { assigneeId: null })
    const b = mk('b', { assigneeId: ada.id })
    expect([...build([a, b], { query: q({ assignees: ['unassigned'] }) }).matchIds]).toEqual([a.id])
    expect(build([a, b], { query: q({ assignees: ['me'] }), currentUserId: null }).matchIds.size).toBe(0)
    expect([...build([a, b], { query: q({ assignees: [bob.id, 'unassigned'] }) }).matchIds]).toEqual([a.id])
    // An unknown type id alone turns the type filter off (but the issues still count as filtered).
    expect(build([a, b], { query: q({ types: ['no-such-type'] }) }).matchIds.size).toBe(2)
    expect([...build([a, mk('s', { typeId: 't-story' })], { query: q({ types: ['t-story', 'ghost'] }) }).matchIds]).toHaveLength(1)
  })

  it('priority filter', () => {
    const a = mk('a', { priority: 'high' })
    const b = mk('b', { priority: 'low' })
    expect([...build([a, b], { query: q({ priorities: ['high'] }) }).matchIds]).toEqual([a.id])
  })

  it('E28: due this week runs from today through Sunday; overdue ignores Done', () => {
    const d = (due: string, done = false) => mk(due, { dueDate: due, ...(done ? { statusId: 'st-done', statusCategory: 'done' } : { statusId: 'st-todo', statusCategory: 'todo' }) })
    const before = d('2026-12-15')
    const today = d('2026-12-16')
    const sunday = d('2026-12-20')
    const after = d('2026-12-21')
    const none_ = mk('none')
    const week = build([before, today, sunday, after, none_], { query: q({ due: 'week' }) })
    expect([...week.matchIds].sort()).toEqual([today.id, sunday.id].sort())
    const overdueTodo = d('2026-12-15')
    const overdueDone = d('2026-12-15', true)
    const over = build([overdueTodo, overdueDone, today], { query: q({ due: 'overdue' }) })
    expect([...over.matchIds]).toEqual([overdueTodo.id])
  })

  it('E29: a pinned issue that does not match still shows as a match, with its ancestors', () => {
    const t = tree()
    const { rows, matchIds } = build(t.all, { query: q({ q: 'login' }), pinnedIds: new Set([t.s2.id]) })
    const byId = new Map(issueRows(rows).map((r) => [r.id, r]))
    expect(byId.get(t.s2.id)).toMatchObject({ isContext: false })
    expect(matchIds.has(t.s2.id)).toBe(true)
    expect(byId.has(t.epic.id)).toBe(true)
  })

  it('E35: unfiltered rows use expandedIds; filtered shown parents are always expanded', () => {
    const t = tree()
    const unf = build(t.all, { expandedIds: new Set([t.epic.id]) })
    const byId = new Map(issueRows(unf.rows).map((r) => [r.id, r]))
    expect(byId.get(t.epic.id)!.expanded).toBe(true)
    expect(byId.get(t.s1.id)!.expanded).toBe(false)
    const filt = build(t.all, { query: q({ q: 'login' }), expandedIds: none })
    const f = new Map(issueRows(filt.rows).map((r) => [r.id, r]))
    expect(f.get(t.epic.id)!.expanded).toBe(true)
    expect(f.get(t.s1.id)!.expanded).toBe(true)
    expect(f.get(t.sub1.id)!.expanded).toBe(false)
  })
})

describe('buildListRows: sorting', () => {
  const sibs = () => {
    const epic = mk('E', { typeId: 't-epic' })
    const a = mk('A', { typeId: 't-story', parentId: epic.id, dueDate: '2026-12-20' })
    const b = mk('B', { typeId: 't-story', parentId: epic.id, dueDate: null })
    const c = mk('C', { typeId: 't-story', parentId: epic.id, dueDate: '2026-12-10' })
    const d = mk('D', { typeId: 't-story', parentId: epic.id, dueDate: '2026-12-10' })
    return { epic, a, b, c, d, all: [epic, a, b, c, d] }
  }
  const order = (rows: ListRow[], all: Issue[]) => issueRows(rows).map((r) => titleOf(all)(r.id))

  it('E30: asc sorts siblings by due date, nulls last, ties by rank', () => {
    const s = sibs()
    const { rows } = build(s.all, { query: q({ sort: 'dueDate' }) })
    expect(order(rows, s.all)).toEqual(['E', 'C', 'D', 'A', 'B'])
  })

  it('E30: desc reverses the key but nulls stay last, and ties still fall back to rank', () => {
    const s = sibs()
    const { rows } = build(s.all, { query: q({ sort: 'dueDate', dir: 'desc' }) })
    expect(order(rows, s.all)).toEqual(['E', 'A', 'C', 'D', 'B'])
  })

  it('E30: children never leave their parent', () => {
    const s = sibs()
    const e2 = mk('E2', { typeId: 't-epic' })
    const kid = mk('Kid', { typeId: 't-sub', parentId: s.a.id, dueDate: '2000-01-01' })
    const all = [...s.all, e2, kid]
    const { rows } = build(all, { query: q({ sort: 'dueDate' }) })
    const list = order(rows, all)
    expect(list.indexOf('Kid')).toBe(list.indexOf('A') + 1)
  })

  it('E31: priority asc is Highest first; status asc is To do, In progress, Done', () => {
    const lo = mk('lo', { priority: 'lowest', statusId: 'st-done', statusCategory: 'done' })
    const hi = mk('hi', { priority: 'highest', statusId: 'st-todo', statusCategory: 'todo' })
    const md = mk('md', { priority: 'medium', statusId: 'st-progress', statusCategory: 'in_progress' })
    const all = [lo, hi, md]
    expect(order(build(all, { query: q({ sort: 'priority' }) }).rows, all)).toEqual(['hi', 'md', 'lo'])
    expect(order(build(all, { query: q({ sort: 'status' }) }).rows, all)).toEqual(['hi', 'md', 'lo'])
  })

  it('E31: assignee sorts by name with Unassigned last; progress puts leaves last', () => {
    const un = mk('un', { assigneeId: null })
    const b = mk('b', { assigneeId: bob.id })
    const a = mk('a', { assigneeId: ada.id })
    const all = [un, b, a]
    expect(order(build(all, { query: q({ sort: 'assignee' }) }).rows, all)).toEqual(['a', 'b', 'un'])
    expect(order(build(all, { query: q({ sort: 'assignee', dir: 'desc' }) }).rows, all)).toEqual(['b', 'a', 'un'])

    const leaf = mk('leaf', { typeId: 't-task' })
    const p1 = mk('p1', { typeId: 't-task' })
    const p2 = mk('p2', { typeId: 't-task' })
    const k1 = mk('k1', { typeId: 't-sub', parentId: p1.id, statusId: 'st-done', statusCategory: 'done' })
    const k2 = mk('k2', { typeId: 't-sub', parentId: p2.id, statusId: 'st-todo', statusCategory: 'todo' })
    const k3 = mk('k3', { typeId: 't-sub', parentId: p2.id, statusId: 'st-todo', statusCategory: 'todo' })
    const all2 = [leaf, p1, p2, k1, k2, k3]
    const o = order(build(all2, { query: q({ sort: 'progress' }), expandedIds: none }).rows, all2).filter((t) => t.startsWith('p') || t === 'leaf')
    expect(o).toEqual(['p2', 'p1', 'leaf'])
  })

  it('compareSiblings: no sort uses rank then number', () => {
    const rows = issueRows(build([mk('x'), mk('y')]).rows)
    const ranks = new Map(rows.map((r, i) => [r.id, `a${i}`]))
    expect(compareSiblings(rows[0], rows[1], null, 'asc', ranks)).toBeLessThan(0)
    expect(compareSiblings(rows[1], rows[0], null, 'asc', ranks)).toBeGreaterThan(0)
  })
})

describe('buildListRows: add rows', () => {
  it('E32: an expanded Epic with two Stories gets add:<epic> after its last Story subtree', () => {
    const t = tree()
    const { rows } = build(t.all, { expandedIds: new Set([t.epic.id, t.s1.id]) })
    const list = ids(rows)
    expect(list).toEqual([t.epic.id, t.s1.id, t.sub1.id, t.sub2.id, `add:${t.s1.id}`, t.s2.id, `add:${t.epic.id}`, t.task.id, 'add:root'])
    const add = rows.find((r) => r.id === `add:${t.epic.id}`) as ListAddRow
    expect(add).toMatchObject({ kind: 'add', treeParentId: t.epic.id, parentCode: `BRK-${t.epic.number}` })
  })

  it('E32: a childless Story gets no add row unless in addingUnder, which also expands it', () => {
    const s = mk('S', { typeId: 't-story' })
    expect(ids(build([s]).rows)).toEqual([s.id, 'add:root'])
    const { rows } = build([s], { addingUnder: new Set([s.id]) })
    expect(ids(rows)).toEqual([s.id, `add:${s.id}`, 'add:root'])
    expect((rows[0] as ListIssueRow).expanded).toBe(true)
  })

  it('E32: no add rows under bottom-level issues, even when adding', () => {
    const sub = mk('Sub', { typeId: 't-sub' })
    expect(ids(build([sub], { addingUnder: new Set([sub.id]) }).rows)).toEqual([sub.id, 'add:root'])
  })

  it('E32: add:root is last, and absent when filtered with no matches', () => {
    const t = tree()
    expect(build(t.all).rows.at(-1)!.id).toBe('add:root')
    expect(ids(build(t.all, { query: q({ q: 'zzzz-nothing' }) }).rows)).toEqual([])
  })

  it('E32: with the hierarchies null only add:root exists as an add row', () => {
    const t = tree()
    const { rows } = build(t.all, { hierarchies: null })
    expect(rows.filter((r) => r.kind === 'add').map((r) => r.id)).toEqual(['add:root'])
  })
})

describe('rowsChanged, siblingNeighbours, visibleMatchIds', () => {
  it('E36: a status change is non-structural with that row changed', () => {
    const t = tree()
    const before = build(t.all).rows
    const changed = t.all.map((i) => (i.id === t.s2.id ? { ...i, statusId: 'st-done', statusCategory: 'done' as const } : i))
    const after = build(changed).rows
    const diff = rowsChanged(before, after)
    expect(diff.structural).toBe(false)
    expect(diff.changed.map((r) => r.id)).toContain(t.s2.id)
    expect(diff.changed.length).toBeGreaterThanOrEqual(1)
  })

  it('E36: identical rows give no changes; labels compared by content', () => {
    const t = tree()
    const a = build(t.all).rows
    const b = build(t.all.map((i) => ({ ...i, labels: [...i.labels] }))).rows
    expect(rowsChanged(a, b)).toEqual({ structural: false, changed: [] })
  })

  it('E36: a new issue, a moved issue and a different sort are structural; expanded alone is not', () => {
    const t = tree()
    const base = build(t.all).rows
    expect(rowsChanged(base, build([...t.all, mk('new', { typeId: 't-task' })]).rows).structural).toBe(true)
    const moved = t.all.map((i) => (i.id === t.s2.id ? { ...i, parentId: null } : i))
    expect(rowsChanged(base, build(moved).rows).structural).toBe(true)
    const sorted = build(t.all, { query: q({ sort: 'summary', dir: 'desc' }) }).rows
    expect(rowsChanged(base, sorted).structural).toBe(true)
    const expanded = build(t.all, { expandedIds: new Set([t.epic.id]) }).rows
    expect(rowsChanged(base, expanded)).toMatchObject({ structural: false })
  })

  it('E45 helper: siblingNeighbours skips add rows and only considers the same parent', () => {
    const t = tree()
    const { rows } = build(t.all, { expandedIds: new Set([t.epic.id, t.s1.id]) })
    const nb = siblingNeighbours(rows)
    expect(nb.get(t.s1.id)).toEqual({ previousId: null, nextId: t.s2.id })
    expect(nb.get(t.s2.id)).toEqual({ previousId: t.s1.id, nextId: null })
    expect(nb.get(t.sub1.id)).toEqual({ previousId: null, nextId: t.sub2.id })
    expect(nb.get(t.epic.id)).toEqual({ previousId: null, nextId: t.task.id })
    expect(nb.has('add:root')).toBe(false)
  })

  it('E37: visibleMatchIds leaves out rows under a collapsed parent and context rows', () => {
    const t = tree()
    const unfiltered = build(t.all, { expandedIds: new Set([t.epic.id]) })
    // Epic expanded, Story 1 collapsed: Login sub and Other sub are hidden.
    expect(visibleMatchIds(unfiltered.rows, unfiltered.matchIds)).toEqual([t.epic.id, t.s1.id, t.s2.id, t.task.id])
    const filtered = build(t.all, { query: q({ q: 'login' }) })
    expect(visibleMatchIds(filtered.rows, filtered.matchIds)).toEqual([t.sub1.id])
  })

  it('E38: 5,000 issues with a search and a sort build in under 1 second', () => {
    const issues: Issue[] = []
    let rank = 0
    const nextRank = () => `a${String(++rank).padStart(6, '0')}`
    const epics: Issue[] = []
    for (let i = 0; i < 500; i++) epics.push(makeIssue({ title: `Epic ${i}`, typeId: 't-epic', rank: nextRank() }))
    const stories: Issue[] = []
    for (let i = 0; i < 2000; i++) stories.push(makeIssue({ title: `Story ${i}`, typeId: 't-story', parentId: epics[i % 500].id, rank: nextRank(), dueDate: i % 3 ? '2026-12-20' : null }))
    const subs: Issue[] = []
    for (let i = 0; i < 2500; i++) subs.push(makeIssue({ title: `Login sub ${i}`, typeId: 't-sub', parentId: stories[i % 2000].id, rank: nextRank() }))
    issues.push(...epics, ...stories, ...subs)
    expect(issues).toHaveLength(5000)
    const rollups = computeRollups(issues)
    const start = performance.now()
    const { rows } = buildListRows({
      projectId: 'p-brk', issues, hierarchies: [hierarchy], users, workflows: [workflow], rollups, query: q({ q: 'login', sort: 'dueDate' }), currentUserId: ada.id,
      today: '2026-12-16', expandedIds: none, pinnedIds: none, addingUnder: none,
    })
    const elapsed = performance.now() - start
    expect(rows.length).toBeGreaterThan(2500)
    expect(elapsed).toBeLessThan(1000)
    const start2 = performance.now()
    buildListRows({ projectId: 'p-brk', issues, hierarchies: [hierarchy], users, workflows: [workflow], rollups, query: EMPTY_LIST_QUERY, currentUserId: null, today: '2026-12-16', expandedIds: none, pinnedIds: none, addingUnder: none })
    expect(performance.now() - start2).toBeLessThan(1000)
  })
})

describe('buildListRows: items from other projects', () => {
  it('E25: root rows are ordered by their rank in the open project, and foreign rows are flagged', () => {
    const home1 = mk('Home 1', { rank: 'a1' })
    const home2 = mk('Home 2', { rank: 'a3' })
    const extra = mk('Extra', {
      projectId: 'p-ops',
      key: 'OPS-1',
      sectionId: 's-ops-1',
      rank: 'a0',
      extraProjects: [{ projectId: 'p-brk', sectionId: 's-brk-1', rank: 'a2' }],
    })
    const { rows } = build([home1, home2, extra])
    const issueRows = rows.filter((r): r is ListIssueRow => r.kind === 'issue')
    expect(issueRows.map((r) => r.id)).toEqual([home1.id, extra.id, home2.id])
    expect(issueRows.map((r) => r.foreign)).toEqual([false, true, false])
  })

  it('E32: a root item in its own project is not foreign', () => {
    const a = mk('A')
    expect((build([a]).rows[0] as ListIssueRow).foreign).toBe(false)
  })
})
