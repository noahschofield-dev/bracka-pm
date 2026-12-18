import { describe, expect, it } from 'vitest'
import type { Issue } from '../../../shared/issue.ts'
import { hierarchy, makeIssue } from '../../test/fixtures'
import { moveTargetCheck, planDrop, planMoveStep } from './listDrop'
import type { ListAddRow, ListIssueRow } from './listRows'

const row = (issue: Issue): ListIssueRow =>
  ({ kind: 'issue', id: issue.id, treeParentId: issue.parentId, code: `BRK-${issue.number}` }) as ListIssueRow
const addRow = (parentId: string | null): ListAddRow => ({
  kind: 'add', id: parentId ? `add:${parentId}` : 'add:root', treeParentId: parentId, parentCode: null, expanded: false,
})

const e1 = makeIssue({ title: 'E1', typeId: 't-epic' })
const e2 = makeIssue({ title: 'E2', typeId: 't-epic' })
const s = makeIssue({ title: 'S', typeId: 't-story', parentId: e1.id })
const t = makeIssue({ title: 'T', typeId: 't-story', parentId: e2.id })
const sub = makeIssue({ title: 'Sub', typeId: 't-sub', parentId: s.id })
const rootTask = makeIssue({ title: 'Root', typeId: 't-task' })
const issues = [e1, e2, s, t, sub, rootTask]
const plan = (draggedId: string, target: ReturnType<typeof row> | ListAddRow, position: 'above' | 'child' | 'below', h = hierarchy) =>
  planDrop({ issues, hierarchy: h, draggedId, target, position })

describe('planDrop', () => {
  it('E39: Story onto a Story in another Epic: above/below give before/after, child is refused', () => {
    expect(plan(s.id, row(t), 'above')).toEqual({ kind: 'move', body: { parentId: e2.id, beforeId: t.id }, newParentId: e2.id })
    expect(plan(s.id, row(t), 'below')).toEqual({ kind: 'move', body: { parentId: e2.id, afterId: t.id }, newParentId: e2.id })
    expect(plan(s.id, row(t), 'child')).toEqual({
      kind: 'refused',
      reason: `BRK-${t.number} is on the "Standard level" level. A Story's parent must be on the "Epic level" level.`,
    })
  })

  it('E40: Story dropped on an Epic as child gives parentId; Epic on Epic is refused', () => {
    expect(plan(s.id, row(e2), 'child')).toEqual({ kind: 'move', body: { parentId: e2.id }, newParentId: e2.id })
    expect(plan(e1.id, row(e2), 'child')).toEqual({
      kind: 'refused',
      reason: 'Epic issues are on the top level ("Epic level"), so they can\'t have a parent.',
    })
  })

  it('E41: a Story above or below a root Task gives parentId null (D3)', () => {
    expect(plan(s.id, row(rootTask), 'above')).toEqual({ kind: 'move', body: { parentId: null, beforeId: rootTask.id }, newParentId: null })
    expect(plan(s.id, row(rootTask), 'below')).toEqual({ kind: 'move', body: { parentId: null, afterId: rootTask.id }, newParentId: null })
  })

  it('E42: a parent onto its own descendant is refused; onto itself is none', () => {
    const r = plan(e1.id, row(s), 'child')
    expect(r).toMatchObject({ kind: 'refused', reason: "it can't go under itself or one of its own child issues." })
    expect(plan(s.id, row(sub), 'child')).toMatchObject({
      kind: 'refused', reason: "it can't go under itself or one of its own child issues.",
    })
    expect(plan(s.id, row(s), 'child')).toEqual({ kind: 'none' })
    expect(plan(s.id, row(s), 'above')).toEqual({ kind: 'none' })
  })

  it('E43: dropping on an add row gives parentId in any position; add:root gives null', () => {
    for (const position of ['above', 'child', 'below'] as const) {
      expect(plan(s.id, addRow(e2.id), position)).toEqual({ kind: 'move', body: { parentId: e2.id }, newParentId: e2.id })
      expect(plan(s.id, addRow(null), position)).toEqual({ kind: 'move', body: { parentId: null }, newParentId: null })
    }
  })

  it('E44: with the hierarchy null every drop is refused', () => {
    for (const position of ['above', 'child', 'below'] as const) {
      expect(plan(s.id, row(t), position, null as never)).toEqual({ kind: 'refused', reason: "issue types couldn't be loaded." })
    }
  })

  it('a Sub-task dropped under an Epic is refused with the level message', () => {
    expect(plan(sub.id, row(e1), 'child')).toEqual({
      kind: 'refused',
      reason: `BRK-${e1.number} is on the "Epic level" level. A Sub-task's parent must be on the "Standard level" level.`,
    })
  })

  it('moveTargetCheck: unknown types are refused', () => {
    const odd = makeIssue({ title: 'odd', typeId: 'mystery' })
    expect(moveTargetCheck([...issues, odd], hierarchy, odd.id, e1.id)).toBe('its issue type is unknown.')
    expect(moveTargetCheck(issues, hierarchy, s.id, null)).toBeNull()
  })
})

describe('E45: planMoveStep', () => {
  const nb = new Map([
    ['a', { previousId: null, nextId: 'b' }],
    ['b', { previousId: 'a', nextId: 'c' }],
    ['c', { previousId: 'b', nextId: null }],
  ])
  it('first sibling up is null, down gives afterId next', () => {
    expect(planMoveStep(nb, 'a', 'up')).toBeNull()
    expect(planMoveStep(nb, 'a', 'down')).toEqual({ afterId: 'b' })
  })
  it('middle row up gives beforeId previous', () => {
    expect(planMoveStep(nb, 'b', 'up')).toEqual({ beforeId: 'a' })
    expect(planMoveStep(nb, 'b', 'down')).toEqual({ afterId: 'c' })
  })
  it('last sibling down is null, unknown id is null', () => {
    expect(planMoveStep(nb, 'c', 'down')).toBeNull()
    expect(planMoveStep(nb, 'zzz', 'up')).toBeNull()
  })
})

describe('moveTargetCheck: other projects', () => {
  it('E39: a parent with another projectId is refused with the project message', () => {
    const foreignEpic = makeIssue({ title: 'F', typeId: 't-epic', projectId: 'p-ops', key: 'OPS-9' })
    const story = makeIssue({ title: 'St', typeId: 't-story' })
    expect(moveTargetCheck([foreignEpic, story], hierarchy, story.id, foreignEpic.id)).toBe(
      'OPS-9 is in another project. A parent must be in the same project.',
    )
  })

  it('E24: an item that is also in other projects is refused', () => {
    const epic = makeIssue({ title: 'E', typeId: 't-epic' })
    const multi = makeIssue({
      title: 'M',
      typeId: 't-story',
      extraProjects: [{ projectId: 'p-ops', sectionId: 's-ops-1', rank: 'z' }],
    })
    expect(moveTargetCheck([epic, multi], hierarchy, multi.id, epic.id)).toBe(
      "it's also in other projects. Remove it from them first.",
    )
  })

  it('moving to the top level is still always allowed', () => {
    const multi = makeIssue({
      typeId: 't-story',
      extraProjects: [{ projectId: 'p-ops', sectionId: 's-ops-1', rank: 'z' }],
    })
    expect(moveTargetCheck([multi], hierarchy, multi.id, null)).toBeNull()
  })
})
