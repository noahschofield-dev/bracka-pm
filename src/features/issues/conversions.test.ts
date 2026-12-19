// E27 and E30: which parents and types a conversion offers, and what "Promote" does.
import { describe, expect, it } from 'vitest'
import type { Hierarchy } from '../../../shared/hierarchy.ts'
import { flexibleScheme, freeScheme, hierarchy, makeIssue, otherProject } from '../../test/fixtures'
import { conversionTypes, planPromote, preferredType, subtaskParentOptions } from './conversions'

const names = (types: { name: string }[]) => types.map((t) => t.name)
const keys = (options: { key: string }[]) => options.map((o) => o.key)

// Epic BRK-1 and BRK-2; Story BRK-3 (no children) and Story BRK-4 (with a Sub-task BRK-5) under BRK-1; Task BRK-6 at the top.
const e1 = makeIssue({ id: 'e1', number: 1, typeId: 't-epic' })
const e2 = makeIssue({ id: 'e2', number: 2, typeId: 't-epic' })
const bare = makeIssue({ id: 'bare', number: 3, typeId: 't-story', parentId: 'e1' })
const held = makeIssue({ id: 'held', number: 4, typeId: 't-story', parentId: 'e1' })
const sub = makeIssue({ id: 'sub', number: 5, typeId: 't-sub', parentId: 'held' })
const task = makeIssue({ id: 'task', number: 6, typeId: 't-task' })
const all = [e1, e2, bare, held, sub, task]

describe('E27: subtaskParentOptions in a strict scheme', () => {
  it('a childless Story is offered the Epics and the Standard issues (newest first), never itself', () => {
    expect(keys(subtaskParentOptions(all, hierarchy, bare))).toEqual(['BRK-6', 'BRK-4', 'BRK-2', 'BRK-1'])
  })

  it('a Story with Sub-tasks is offered only the Epics (its children need it on the Standard level)', () => {
    expect(keys(subtaskParentOptions(all, hierarchy, held))).toEqual(['BRK-2', 'BRK-1'])
  })

  it('a Sub-task is offered the Standard issues (stays a Sub-task) and the Epics (becomes a Story or Task); options carry the type for the picker', () => {
    const options = subtaskParentOptions(all, hierarchy, sub)
    expect(keys(options)).toEqual(['BRK-6', 'BRK-4', 'BRK-3', 'BRK-2', 'BRK-1'])
    expect(options[0]).toMatchObject({ id: 'task', typeName: 'Task', title: task.title })
  })

  it('never offers the issue itself or any descendant, even in a free scheme', () => {
    const a = makeIssue({ id: 'a', number: 1, typeId: 't3-task' })
    const b = makeIssue({ id: 'b', number: 2, typeId: 't3-task', parentId: 'a' })
    const c = makeIssue({ id: 'c', number: 3, typeId: 't3-task', parentId: 'b' })
    const d = makeIssue({ id: 'd', number: 4, typeId: 't3-task' })
    expect(keys(subtaskParentOptions([a, b, c, d], freeScheme, a))).toEqual(['BRK-4'])
  })

  it('leaves out parents that would make the tree too deep, counting the whole subtree, and keeps the current parent', () => {
    const limited: Hierarchy = { ...freeScheme, maxDepth: 3 }
    const a = makeIssue({ id: 'a', number: 1, typeId: 't3-task' })
    const b = makeIssue({ id: 'b', number: 2, typeId: 't3-task', parentId: 'a' })
    const x = makeIssue({ id: 'x', number: 3, typeId: 't3-task' })
    const x2 = makeIssue({ id: 'x2', number: 4, typeId: 't3-task', parentId: 'x' })
    const lone = makeIssue({ id: 'lone', number: 5, typeId: 't3-task' })
    // x has two levels: under b (level 2) that is 4 deep. A lone item under b is 3 deep.
    expect(keys(subtaskParentOptions([a, b, x, x2, lone], limited, x))).toEqual(['BRK-5', 'BRK-1'])
    expect(keys(subtaskParentOptions([a, b, x, x2, lone], limited, lone))).toEqual(['BRK-4', 'BRK-3', 'BRK-2', 'BRK-1'])
  })

  it('leaves out issues of another project', () => {
    const foreign = makeIssue({ id: 'f', number: 9, typeId: 't-epic', projectId: otherProject.id })
    expect(keys(subtaskParentOptions([...all, foreign], hierarchy, bare))).not.toContain('BRK-9')
  })

  it('flexible: a Sub-task may go under an Epic too', () => {
    const e = makeIssue({ id: 'e', number: 1, typeId: 't4-epic' })
    const s = makeIssue({ id: 's', number: 2, typeId: 't4-sub', parentId: 'e' })
    const t = makeIssue({ id: 't', number: 3, typeId: 't4-task', parentId: 'e' })
    expect(keys(subtaskParentOptions([e, s, t], flexibleScheme, s))).toEqual(['BRK-3', 'BRK-1'])
  })
})

describe('conversionTypes', () => {
  it('a childless Story under an Epic keeps Story and Task; under a Story it can only be a Sub-task', () => {
    expect(names(conversionTypes(all, hierarchy, bare, 'e1'))).toEqual(['Story', 'Task'])
    expect(names(conversionTypes(all, hierarchy, bare, 'held'))).toEqual(['Sub-task'])
  })

  it('to the top level every type fits a childless issue; with Sub-task children only the Standard level does', () => {
    expect(names(conversionTypes(all, hierarchy, bare, null))).toEqual(['Epic', 'Story', 'Task', 'Sub-task'])
    expect(names(conversionTypes(all, hierarchy, held, null))).toEqual(['Story', 'Task'])
  })

  it('an unknown parent id gives no types', () => {
    expect(conversionTypes(all, hierarchy, bare, 'gone')).toEqual([])
  })
})

describe('preferredType', () => {
  const storyTask = hierarchy.levels[1].types

  it('the current type when it is in the list', () => {
    expect(preferredType(hierarchy, storyTask, bare, 't-epic')).toBe('t-story')
  })

  it('else the default type for a child of the parent, if it is in the list', () => {
    expect(preferredType(hierarchy, storyTask, sub, 't-epic')).toBe('t-story')
  })

  it('else the first type; null for an empty list', () => {
    expect(preferredType(hierarchy, [hierarchy.levels[2].types[0]], bare, 't-epic')).toBe('t-sub')
    expect(preferredType(hierarchy, [], bare, 't-epic')).toBeNull()
  })

  it('at the top level there is no default child, so it is the current type or the first', () => {
    expect(preferredType(hierarchy, hierarchy.levels[0].types, bare, null)).toBe('t-epic')
  })
})

describe('E30: planPromote', () => {
  it('runs at once when the current type fits the level above', () => {
    expect(planPromote(all, hierarchy, bare)).toEqual({ kind: 'now' })
    expect(planPromote(all, hierarchy, held)).toEqual({ kind: 'now' })
  })

  it('asks for a type when it must change (a Sub-task under a Story goes under an Epic)', () => {
    const plan = planPromote(all, hierarchy, sub)
    expect(plan).toMatchObject({ kind: 'choose', parentId: 'e1' })
    expect(plan.kind === 'choose' && names(plan.types)).toEqual(['Story', 'Task'])
  })

  it('is refused, with the message, when no type fits both the level above and the children', () => {
    // Four strict levels A > B > C > D: C with a D child under a B under an A can only be a B (above), but then D is not directly below.
    const deep: Hierarchy = {
      levels: ['A', 'B', 'C', 'D'].map((name, i) => ({
        id: `L${name}`,
        name,
        position: i,
        types: [{ ...hierarchy.levels[0].types[0], id: `t-${name}`, name, levelId: `L${name}`, position: 0 }],
      })),
    }
    const a = makeIssue({ id: 'a', number: 1, typeId: 't-A' })
    const b = makeIssue({ id: 'b', number: 2, typeId: 't-B', parentId: 'a' })
    const c = makeIssue({ id: 'c', number: 3, typeId: 't-C', parentId: 'b' })
    const d = makeIssue({ id: 'd', number: 4, typeId: 't-D', parentId: 'c' })
    expect(planPromote([a, b, c, d], deep, c)).toEqual({
      kind: 'refused',
      reason: "Can't promote BRK-3: no issue type fits both the level above and its child issues.",
    })
  })

  it('an issue without a parent is refused as already at the top level', () => {
    expect(planPromote(all, hierarchy, e1)).toEqual({ kind: 'refused', reason: 'BRK-1 is already at the top level.' })
  })

  it('flexible: the type usually fits, free: always', () => {
    const e = makeIssue({ id: 'e', number: 1, typeId: 't4-epic' })
    const t = makeIssue({ id: 't', number: 2, typeId: 't4-task', parentId: 'e' })
    const s = makeIssue({ id: 's', number: 3, typeId: 't4-sub', parentId: 't' })
    expect(planPromote([e, t, s], flexibleScheme, s)).toEqual({ kind: 'now' })
    const a = makeIssue({ id: 'a', number: 1, typeId: 't3-task' })
    const b = makeIssue({ id: 'b', number: 2, typeId: 't3-task', parentId: 'a' })
    expect(planPromote([a, b], freeScheme, b)).toEqual({ kind: 'now' })
  })
})
