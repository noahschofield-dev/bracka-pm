// E29: dropping in the list follows the scheme's mode and max depth, with the server's messages.
import { describe, expect, it } from 'vitest'
import type { Hierarchy } from '../../../shared/hierarchy.ts'
import type { Issue } from '../../../shared/issue.ts'
import { flexibleScheme, freeScheme, makeIssue } from '../../test/fixtures'
import { moveTargetCheck, planDrop } from './listDrop'
import type { ListIssueRow } from './listRows'

const row = (issue: Issue): ListIssueRow =>
  ({ kind: 'issue', id: issue.id, treeParentId: issue.parentId, code: issue.key }) as ListIssueRow

describe('E29: flexible drops', () => {
  const epic = makeIssue({ title: 'Epic', typeId: 't4-epic' })
  const epic2 = makeIssue({ title: 'Epic 2', typeId: 't4-epic' })
  const task = makeIssue({ title: 'Task', typeId: 't4-task' })
  const task2 = makeIssue({ title: 'Task 2', typeId: 't4-task' })
  const sub = makeIssue({ title: 'Sub', typeId: 't4-sub' })
  const issues = [epic, epic2, task, task2, sub]

  it('a Sub-task can go straight under an Epic', () => {
    expect(moveTargetCheck(issues, flexibleScheme, sub.id, epic.id)).toBeNull()
    expect(moveTargetCheck(issues, flexibleScheme, sub.id, task.id)).toBeNull()
  })

  it('the same level is refused with the flexible message', () => {
    expect(moveTargetCheck(issues, flexibleScheme, task.id, task2.id)).toBe(
      `${task2.key} is on the "Standard" level. A Task's parent must be on a level above "Standard".`,
    )
  })

  it('a lower level is refused with the flexible message', () => {
    expect(moveTargetCheck(issues, flexibleScheme, task.id, sub.id)).toBe(
      `${sub.key} is on the "Sub-task" level. A Task's parent must be on a level above "Standard".`,
    )
  })

  it('a top-level type is refused with the top-level message', () => {
    expect(moveTargetCheck(issues, flexibleScheme, epic.id, epic2.id)).toBe(
      'Epic issues are on the top level ("Epic"), so they can\'t have a parent.',
    )
  })

  it('a refused drop gives no move plan, an allowed one does', () => {
    const refused = planDrop({ issues, hierarchy: flexibleScheme, draggedId: task.id, target: row(task2), position: 'child' })
    expect(refused).toMatchObject({ kind: 'refused' })
    const ok = planDrop({ issues, hierarchy: flexibleScheme, draggedId: sub.id, target: row(epic), position: 'child' })
    expect(ok).toEqual({ kind: 'move', body: { parentId: epic.id }, newParentId: epic.id })
  })
})

describe('E29: free drops', () => {
  const a = makeIssue({ title: 'A', typeId: 't3-task' })
  const b = makeIssue({ title: 'B', typeId: 't3-task', parentId: a.id })
  const c = makeIssue({ title: 'C', typeId: 't3-approval', parentId: b.id })
  const d = makeIssue({ title: 'D', typeId: 't3-milestone' })
  const e = makeIssue({ title: 'E', typeId: 't3-task' })
  const issues = [a, b, c, d, e]

  it('any item can go under any other item, including the same type', () => {
    expect(moveTargetCheck(issues, freeScheme, d.id, e.id)).toBeNull()
    expect(moveTargetCheck(issues, freeScheme, e.id, c.id)).toBeNull()
    expect(moveTargetCheck(issues, freeScheme, e.id, null)).toBeNull()
  })

  it('cycles are still refused, in the server\'s words', () => {
    expect(moveTargetCheck(issues, freeScheme, a.id, c.id)).toBe("it can't go under itself or one of its own child issues.")
    expect(moveTargetCheck(issues, freeScheme, a.id, a.id)).toBe("it can't go under itself or one of its own child issues.")
  })

  it('another project and multi-homed items are still refused', () => {
    const other = makeIssue({ title: 'Other', typeId: 't3-task', projectId: 'p-ops' })
    expect(moveTargetCheck([...issues, other], freeScheme, e.id, other.id)).toBe(
      `${other.key} is in another project. A parent must be in the same project.`,
    )
    const homed = makeIssue({
      title: 'Homed',
      typeId: 't3-task',
      extraProjects: [{ projectId: 'p-ops', sectionId: 's-ops-1', rank: 'a1' }],
    })
    expect(moveTargetCheck([...issues, homed], freeScheme, homed.id, e.id)).toBe("it's also in other projects. Remove it from them first.")
  })

  const limited = (maxDepth: number): Hierarchy => ({ ...freeScheme, maxDepth })

  it('a max depth refuses a drop that makes the tree too deep, with the server message', () => {
    // c is on item level 3. Dropping e (1 level) under c makes 4 levels.
    expect(moveTargetCheck(issues, limited(3), e.id, c.id)).toBe('That would make the tree 4 levels deep. This hierarchy allows at most 3.')
    expect(moveTargetCheck(issues, limited(4), e.id, c.id)).toBeNull()
  })

  it('a dragged subtree counts its own levels', () => {
    // a spans 3 levels (a > b > c). Under d (level 1) -> 4 levels deep.
    expect(moveTargetCheck(issues, limited(3), a.id, d.id)).toBe('That would make the tree 4 levels deep. This hierarchy allows at most 3.')
    // a's own subtree is within the limit when moved to the top level.
    expect(moveTargetCheck(issues, limited(3), a.id, null)).toBeNull()
    // Moving a leaf under a root with a 2-level limit.
    expect(moveTargetCheck(issues, limited(2), c.id, d.id)).toBeNull()
  })

  it('limit 1: nothing can have a parent, but dropping at the top level works', () => {
    expect(moveTargetCheck([d, e], limited(1), d.id, e.id)).toBe('That would make the tree 2 levels deep. This hierarchy allows at most 1.')
    expect(moveTargetCheck([d, e], limited(1), d.id, null)).toBeNull()
  })

  it('the level checks (cycle first, then project) come before the depth check', () => {
    expect(moveTargetCheck(issues, limited(1), a.id, c.id)).toBe("it can't go under itself or one of its own child issues.")
  })

  it('E40: a parent cycle in bad data does not hang the check', () => {
    const p = makeIssue({ title: 'P', typeId: 't3-task' })
    const q = makeIssue({ title: 'Q', typeId: 't3-task', parentId: p.id })
    const looped = { ...p, parentId: q.id }
    expect(() => moveTargetCheck([looped, q, e], limited(5), e.id, q.id)).not.toThrow()
  })

  it('a refused drop gives no move plan', () => {
    const plan = planDrop({ issues, hierarchy: limited(3), draggedId: e.id, target: row(c), position: 'child' })
    expect(plan).toEqual({ kind: 'refused', reason: 'That would make the tree 4 levels deep. This hierarchy allows at most 3.' })
  })
})
