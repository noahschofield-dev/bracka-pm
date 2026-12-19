// E30, E31 and E34: "can have children" and "can have a parent" follow each item's own scheme.
import { describe, expect, it } from 'vitest'
import { computeRollups } from '../../../shared/rollup.ts'
import type { Hierarchy } from '../../../shared/hierarchy.ts'
import type { Issue } from '../../../shared/issue.ts'
import { ada, flexibleScheme, freeScheme, makeIssue, scheme, users } from '../../test/fixtures'
import { EMPTY_LIST_QUERY } from './listQuery'
import { buildListRows, type BuildListRowsInput, type ListIssueRow, type ListRow } from './listRows'

const none = new Set<string>()
function build(issues: Issue[], hierarchies: Hierarchy[], o: Partial<BuildListRowsInput> = {}) {
  return buildListRows({
    projectId: 'p-brk',
    issues,
    hierarchies,
    users,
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
const rowsOf = (rows: ListRow[]) => rows.filter((r): r is ListIssueRow => r.kind === 'issue')
const get = (rows: ListRow[], id: string) => rowsOf(rows).find((r) => r.id === id)!

describe('E30: canHaveParent', () => {
  it('false for a top-level type in strict and flexible schemes, true in free', () => {
    const strictEpic = makeIssue({ id: 'se', typeId: 't-epic' })
    const flexEpic = makeIssue({ id: 'fe', typeId: 't4-epic' })
    const freeTask = makeIssue({ id: 'ft', typeId: 't3-task' })
    const { rows } = build([strictEpic, flexEpic, freeTask], [scheme, flexibleScheme, freeScheme])
    expect(get(rows, 'se').canHaveParent).toBe(false)
    expect(get(rows, 'fe').canHaveParent).toBe(false)
    expect(get(rows, 'ft').canHaveParent).toBe(true)
  })

  it('true for lower-level types in strict and flexible schemes', () => {
    const story = makeIssue({ id: 'st', typeId: 't-story' })
    const sub = makeIssue({ id: 'sb', typeId: 't4-sub' })
    const { rows } = build([story, sub], [scheme, flexibleScheme])
    expect(get(rows, 'st').canHaveParent).toBe(true)
    expect(get(rows, 'sb').canHaveParent).toBe(true)
  })

  it('a free scheme with several levels: even its top-level types can have a parent', () => {
    const multi: Hierarchy = {
      ...freeScheme,
      levels: [{ id: 'U', name: 'Upper', position: 0, types: [{ ...freeScheme.levels[0].types[0], id: 'tu', levelId: 'U' }] }, ...freeScheme.levels],
    }
    const { rows } = build([makeIssue({ id: 'u', typeId: 'tu' })], [multi])
    expect(get(rows, 'u')).toMatchObject({ levelIndex: 0, canHaveParent: true })
  })
})

describe('E31: canHaveChildren and add rows', () => {
  it('free without a limit: every item can have children, and the add rows show', () => {
    const a = makeIssue({ id: 'a', typeId: 't3-task' })
    const b = makeIssue({ id: 'b', typeId: 't3-approval', parentId: 'a' })
    const { rows } = build([a, b], [freeScheme], { expandedIds: new Set(['a', 'b']), addingUnder: new Set(['b']) })
    expect(get(rows, 'a').canHaveChildren).toBe(true)
    expect(get(rows, 'b').canHaveChildren).toBe(true)
    expect(rows.map((r) => r.id)).toContain('add:a')
    expect(rows.map((r) => r.id)).toContain('add:b')
  })

  it('free with a max depth: items at the max depth cannot have children and get no add row', () => {
    const limited: Hierarchy = { ...freeScheme, maxDepth: 2 }
    const a = makeIssue({ id: 'a', typeId: 't3-task' })
    const b = makeIssue({ id: 'b', typeId: 't3-task', parentId: 'a' })
    const { rows } = build([a, b], [limited], { expandedIds: new Set(['a', 'b']), addingUnder: new Set(['b']) })
    expect(get(rows, 'a').canHaveChildren).toBe(true)
    expect(get(rows, 'b').canHaveChildren).toBe(false)
    expect(rows.map((r) => r.id)).toContain('add:a')
    expect(rows.map((r) => r.id)).not.toContain('add:b')
  })

  it('free with max depth 1: nothing can have children', () => {
    const limited: Hierarchy = { ...freeScheme, maxDepth: 1 }
    const { rows } = build([makeIssue({ id: 'a', typeId: 't3-task' })], [limited])
    expect(get(rows, 'a').canHaveChildren).toBe(false)
  })

  it('flexible: hidden when no level below has types, shown when a deeper level has', () => {
    const gap: Hierarchy = {
      ...flexibleScheme,
      levels: flexibleScheme.levels.map((l, i) => (i === 1 ? { ...l, types: [] } : l)),
    }
    const epic = makeIssue({ id: 'e', typeId: 't4-epic' })
    const sub = makeIssue({ id: 's', typeId: 't4-sub' })
    const { rows } = build([epic, sub], [gap])
    expect(get(rows, 'e').canHaveChildren).toBe(true) // the Sub-task level is two levels below
    expect(get(rows, 's').canHaveChildren).toBe(false)
    const empty: Hierarchy = { ...flexibleScheme, levels: flexibleScheme.levels.map((l, i) => (i > 0 ? { ...l, types: [] } : l)) }
    const { rows: rows2 } = build([epic], [empty])
    expect(get(rows2, 'e').canHaveChildren).toBe(false)
  })

  it('strict stays as today: only when the level directly below has types', () => {
    const story = makeIssue({ id: 'st', typeId: 't-story' })
    const sub = makeIssue({ id: 'sb', typeId: 't-sub' })
    const { rows } = build([story, sub], [scheme])
    expect(get(rows, 'st').canHaveChildren).toBe(true)
    expect(get(rows, 'sb').canHaveChildren).toBe(false)
  })
})

describe('E34: each item follows its home scheme', () => {
  it('a free item and a strict item side by side keep their own rules', () => {
    const foreignFree = makeIssue({ id: 'ff', typeId: 't3-task', projectId: 'p-ops', extraProjects: [] })
    const strictSub = makeIssue({ id: 'ss', typeId: 't-sub' })
    const { rows } = build([foreignFree, strictSub], [scheme, freeScheme], { projectId: 'p-ops' })
    expect(get(rows, 'ff')).toMatchObject({ canHaveChildren: true, canHaveParent: true })
    expect(get(rows, 'ss')).toMatchObject({ canHaveChildren: false, canHaveParent: true })
  })

  it('a max depth of one scheme does not limit the items of another', () => {
    const limited: Hierarchy = { ...freeScheme, maxDepth: 1 }
    const a = makeIssue({ id: 'a', typeId: 't3-task' })
    const strictEpic = makeIssue({ id: 'e', typeId: 't-epic' })
    const { rows } = build([a, strictEpic], [limited, scheme])
    expect(get(rows, 'a').canHaveChildren).toBe(false)
    expect(get(rows, 'e').canHaveChildren).toBe(true)
  })
})

describe('E40: parent cycles', () => {
  it('rows still build when schemes have a max depth and the data has a cycle', () => {
    const limited: Hierarchy = { ...freeScheme, maxDepth: 3 }
    const a = makeIssue({ id: 'a', typeId: 't3-task', parentId: 'b' })
    const b = makeIssue({ id: 'b', typeId: 't3-task', parentId: 'a' })
    const { rows } = build([a, b], [limited])
    expect(rowsOf(rows)).toHaveLength(2)
  })
})
