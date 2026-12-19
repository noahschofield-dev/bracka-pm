// E28: the parent options in flexible and free schemes.
import { describe, expect, it } from 'vitest'
import { flexibleScheme, freeScheme, makeIssue } from '../../test/fixtures'
import type { Hierarchy } from '../../../shared/hierarchy.ts'
import { parentOptions } from './issueForm'

const ids = (options: { id: string }[]) => options.map((o) => o.id)

describe('E28: parentOptions in a flexible scheme', () => {
  const epic = makeIssue({ id: 'e', number: 1, typeId: 't4-epic', projectId: 'p-x' })
  const task = makeIssue({ id: 't', number: 2, typeId: 't4-task', projectId: 'p-x' })
  const sub = makeIssue({ id: 's', number: 3, typeId: 't4-sub', projectId: 'p-x' })
  const all = [epic, task, sub]

  it('a Sub-task can have an Epic or a Task, but not another Sub-task', () => {
    expect(ids(parentOptions(all, flexibleScheme, 't4-sub', 'p-x'))).toEqual(['t', 'e'])
  })

  it('a Task can have an Epic only; an Epic has no parent options', () => {
    expect(ids(parentOptions(all, flexibleScheme, 't4-task', 'p-x'))).toEqual(['e'])
    expect(parentOptions(all, flexibleScheme, 't4-epic', 'p-x')).toEqual([])
  })

  it('an item of another project is never offered', () => {
    const foreign = makeIssue({ id: 'f', number: 9, typeId: 't4-epic', projectId: 'p-other' })
    expect(ids(parentOptions([...all, foreign], flexibleScheme, 't4-sub', 'p-x'))).toEqual(['t', 'e'])
  })
})

describe('E28: parentOptions in a free scheme', () => {
  const a = makeIssue({ id: 'a', number: 1, typeId: 't3-task', projectId: 'p-x' })
  const b = makeIssue({ id: 'b', number: 2, typeId: 't3-milestone', projectId: 'p-x', parentId: 'a' })
  const c = makeIssue({ id: 'c', number: 3, typeId: 't3-approval', projectId: 'p-x', parentId: 'b' })
  const d = makeIssue({ id: 'd', number: 4, typeId: 't3-task', projectId: 'p-x' })
  const all = [a, b, c, d]

  it('a new item (no issueId) is offered every item in the project, newest first', () => {
    expect(ids(parentOptions(all, freeScheme, 't3-task', 'p-x'))).toEqual(['d', 'c', 'b', 'a'])
  })

  it('an existing item leaves out itself and its descendants', () => {
    expect(ids(parentOptions(all, freeScheme, 't3-milestone', 'p-x', 'b'))).toEqual(['d', 'a'])
    expect(ids(parentOptions(all, freeScheme, 't3-task', 'p-x', 'a'))).toEqual(['d'])
    expect(ids(parentOptions(all, freeScheme, 't3-task', 'p-x', 'd'))).toEqual(['c', 'b', 'a'])
  })

  it('a top-level type has parent options in a free scheme', () => {
    expect(ids(parentOptions(all, freeScheme, 't3-task', 'p-x', 'd'))).not.toEqual([])
  })

  it('a max depth leaves out parents that would make the tree too deep, keeping the current parent', () => {
    const limited: Hierarchy = { ...freeScheme, maxDepth: 3 }
    // d has no children: it may go under a (item level 1) or b (level 2), not under c (level 3).
    expect(ids(parentOptions(all, limited, 't3-task', 'p-x', 'd'))).toEqual(['b', 'a'])
    // A new item (no issueId, 1 level) may go under a, b, but not c.
    expect(ids(parentOptions(all, limited, 't3-task', 'p-x'))).toEqual(['d', 'b', 'a'])
  })

  it('a moved subtree counts its own levels against the max depth', () => {
    const limited: Hierarchy = { ...freeScheme, maxDepth: 3 }
    const x = makeIssue({ id: 'x', number: 5, typeId: 't3-task', projectId: 'p-x' })
    const y = makeIssue({ id: 'y', number: 6, typeId: 't3-task', projectId: 'p-x', parentId: 'x' })
    const z = makeIssue({ id: 'z', number: 7, typeId: 't3-task', projectId: 'p-x' })
    // x spans 2 levels: under a root (level 1) the tree is 3 deep, under b (level 2) it would be 4, under c 5.
    expect(ids(parentOptions([...all, x, y, z], limited, 't3-task', 'p-x', 'x'))).toEqual(['z', 'd', 'a'])
  })

  it('the current parent is always offered, even over the limit', () => {
    const limited: Hierarchy = { ...freeScheme, maxDepth: 2 }
    // c is under b (level 2), so b is the current parent of c and stays; a would also be fine.
    expect(ids(parentOptions(all, limited, 't3-approval', 'p-x', 'c'))).toContain('b')
  })

  it('E40: a parent cycle in bad data still returns options', () => {
    const p = makeIssue({ id: 'p', number: 8, typeId: 't3-task', projectId: 'p-x', parentId: 'q' })
    const q = makeIssue({ id: 'q', number: 9, typeId: 't3-task', projectId: 'p-x', parentId: 'p' })
    expect(ids(parentOptions([p, q, a], freeScheme, 't3-task', 'p-x', 'p'))).toContain('a')
    expect(ids(parentOptions([p, q, a], { ...freeScheme, maxDepth: 4 }, 't3-task', 'p-x', 'p'))).toContain('a')
  })

  it('an unknown type has no options', () => {
    expect(parentOptions(all, freeScheme, 'ghost', 'p-x')).toEqual([])
  })
})
