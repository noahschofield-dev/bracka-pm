import { describe, expect, it } from 'vitest'
import { computeRollups } from '../../../shared/rollup.ts'
import type { Issue } from '../../../shared/issue.ts'
import { ada, makeIssue, otherScheme, scheme, users, workflow } from '../../test/fixtures'
import { EMPTY_LIST_QUERY } from './listQuery'
import { buildListRows, type BuildListRowsInput, type ListIssueRow, type ListRow } from './listRows'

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
    hierarchies: [scheme, otherScheme],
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
const issueRows = (rows: ListRow[]) => rows.filter((r): r is ListIssueRow => r.kind === 'issue')
const byTitle = (rows: ListRow[], title: string) => issueRows(rows).find((r) => r.title === title)!

describe('buildListRows with two schemes', () => {
  it('E33: type name, level index and "can have children" come from the item\'s own scheme', () => {
    // The default scheme has 3 levels, the other one has 2: a Step is the last level, a Task (standard) is not.
    const std = mk('Standard task', { typeId: 't-task' })
    const phase = mk('A phase', { typeId: 't2-phase' })
    const step = mk('A step', { typeId: 't2-task' })
    const sub = mk('A sub-task', { typeId: 't-sub' })
    const { rows } = build([std, phase, step, sub])
    expect(byTitle(rows, 'Standard task')).toMatchObject({ typeName: 'Task', levelIndex: 1, canHaveChildren: true })
    expect(byTitle(rows, 'A phase')).toMatchObject({ typeName: 'Phase', levelIndex: 0, canHaveChildren: true })
    // Same name "Task" in the other scheme, but it is the bottom level there.
    expect(byTitle(rows, 'A step')).toMatchObject({ typeName: 'Task', levelIndex: 1, canHaveChildren: false })
    expect(byTitle(rows, 'A sub-task')).toMatchObject({ typeName: 'Sub-task', levelIndex: 2, canHaveChildren: false })
  })

  it('E33: add-child rows appear under items that can have children in their own scheme only', () => {
    const phase = mk('Phase', { typeId: 't2-phase' })
    const step = mk('Step', { typeId: 't2-task', parentId: phase.id })
    const { rows } = build([phase, step], { expandedIds: new Set([phase.id]) })
    const ids = rows.map((r) => r.id)
    expect(ids).toContain(`add:${phase.id}`)
    expect(ids).not.toContain(`add:${step.id}`)
  })

  it('E33: with only the first scheme, an item of the other scheme shows no type info', () => {
    const step = mk('A step', { typeId: 't2-task' })
    const { rows } = build([step], { hierarchies: [scheme] })
    expect(byTitle(rows, 'A step')).toMatchObject({ typeName: null, typeIcon: null, levelIndex: null, canHaveChildren: false })
  })

  it('E34: filtering by a type id of the other scheme shows only that scheme\'s items, not same-named ones', () => {
    const own = mk('Own task', { typeId: 't-task' })
    const foreign = mk('Foreign task', { typeId: 't2-task' })
    const { rows } = build([own, foreign], { query: { ...EMPTY_LIST_QUERY, types: ['t2-task'] } })
    expect(issueRows(rows).map((r) => r.title)).toEqual(['Foreign task'])
    const own2 = build([own, foreign], { query: { ...EMPTY_LIST_QUERY, types: ['t-task'] } })
    expect(issueRows(own2.rows).map((r) => r.title)).toEqual(['Own task'])
  })

  it('E34: a type id from a scheme that is not listed is ignored (the filter is off when none is known)', () => {
    const own = mk('Own task', { typeId: 't-task' })
    const foreign = mk('Foreign task', { typeId: 't2-task' })
    const { rows } = build([own, foreign], { hierarchies: [scheme], query: { ...EMPTY_LIST_QUERY, types: ['t2-task'] } })
    expect(issueRows(rows).map((r) => r.title).sort()).toEqual(['Foreign task', 'Own task'])
    // A known and an unknown id: only the known one filters.
    const mixed = build([own, foreign], { hierarchies: [scheme], query: { ...EMPTY_LIST_QUERY, types: ['t2-task', 't-task'] } })
    expect(issueRows(mixed.rows).map((r) => r.title)).toEqual(['Own task'])
  })
})
