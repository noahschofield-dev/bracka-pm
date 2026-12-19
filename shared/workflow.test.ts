import { describe, expect, it } from 'vitest'
import {
  allowedStatuses,
  canTransition,
  defaultStatus,
  findStatus,
  matchStatus,
  suggestStatusMap,
  STATUS_CATEGORY_LABELS,
  transitionRefusal,
  type Workflow,
  type WorkflowStatus,
} from './workflow.ts'

const status = (id: string, name: string, category: WorkflowStatus['category'], position: number): WorkflowStatus => ({
  id,
  name,
  category,
  color: '#000000',
  position,
  issueCount: 0,
})
const wf = (statuses: WorkflowStatus[]): Workflow => ({ id: 'w', name: 'W', isDefault: false, projectCount: 0, statuses, enforceTransitions: false, transitions: [] })

const target = wf([
  status('a', 'Draft', 'todo', 0),
  status('b', 'Backlog', 'todo', 1),
  status('c', 'In review', 'in_progress', 2),
  status('d', 'Published', 'done', 3),
  status('e', 'Closed', 'done', 4),
])

describe('STATUS_CATEGORY_LABELS', () => {
  it('has a label for every category', () => {
    expect(STATUS_CATEGORY_LABELS).toEqual({ todo: 'To do', in_progress: 'In progress', done: 'Done' })
  })
})

describe('matchStatus', () => {
  it('same name and category wins, ignoring case', () => {
    expect(matchStatus({ name: 'backlog', category: 'todo' }, target)?.id).toBe('b')
    expect(matchStatus({ name: 'CLOSED', category: 'done' }, target)?.id).toBe('e')
  })

  it('the same name in another category does not match by name', () => {
    expect(matchStatus({ name: 'Closed', category: 'in_progress' }, target)?.id).toBe('c')
  })

  it('else the first of the category by position, even when the list is unsorted', () => {
    const shuffled = wf([...target.statuses].reverse())
    expect(matchStatus({ name: 'Nothing', category: 'todo' }, shuffled)?.id).toBe('a')
    expect(matchStatus({ name: 'Nothing', category: 'done' }, shuffled)?.id).toBe('d')
  })

  it('null when the target has no status of that category', () => {
    const noProgress = wf(target.statuses.filter((s) => s.category !== 'in_progress'))
    expect(matchStatus({ name: 'In progress', category: 'in_progress' }, noProgress)).toBeNull()
  })

  it('does not change the target', () => {
    const copy = JSON.stringify(target)
    matchStatus({ name: 'x', category: 'done' }, target)
    expect(JSON.stringify(target)).toBe(copy)
  })
})

describe('defaultStatus', () => {
  it('is the first To do status by position', () => {
    expect(defaultStatus(target)?.id).toBe('a')
    expect(defaultStatus(wf([...target.statuses].reverse()))?.id).toBe('a')
  })

  it('is undefined without a To do status', () => {
    expect(defaultStatus(wf([status('x', 'Done', 'done', 0)]))).toBeUndefined()
  })
})

describe('findStatus', () => {
  it('finds by id or returns undefined', () => {
    expect(findStatus(target, 'c')?.name).toBe('In review')
    expect(findStatus(target, 'zzz')).toBeUndefined()
  })
})

describe('suggestStatusMap', () => {
  it('maps each status in use to its match and leaves out those without one', () => {
    const noProgress = wf(target.statuses.filter((s) => s.category !== 'in_progress'))
    const used = [
      { statusId: 'u1', name: 'To do', category: 'todo' as const },
      { statusId: 'u2', name: 'In progress', category: 'in_progress' as const },
      { statusId: 'u3', name: 'Closed', category: 'done' as const },
    ]
    expect(suggestStatusMap(used, noProgress)).toEqual({ u1: 'a', u3: 'e' })
    expect(suggestStatusMap(used, target)).toEqual({ u1: 'a', u2: 'c', u3: 'e' })
  })

  it('is empty for nothing in use', () => {
    expect(suggestStatusMap([], target)).toEqual({})
  })
})

describe('transitions (phase 2)', () => {
  const statuses = [status('a', 'Draft', 'todo', 0), status('b', 'Review', 'in_progress', 1), status('c', 'Live', 'done', 2)]
  const strict = (transitions: Workflow['transitions'], enforce = true): Workflow => ({
    ...wf(statuses),
    name: 'Flow',
    enforceTransitions: enforce,
    transitions,
  })
  const pair = (fromId: string, toId: string) => ({ fromId, toId })

  describe('canTransition', () => {
    it('true for every move when the rule is off, even with a saved list', () => {
      const w = strict([pair('a', 'b')], false)
      expect(canTransition(w, 'a', 'c')).toBe(true)
      expect(canTransition(w, 'c', 'a')).toBe(true)
    })

    it('true for the same status, even with an empty list', () => {
      expect(canTransition(strict([]), 'a', 'a')).toBe(true)
    })

    it('true only for a listed pair, and it has a direction', () => {
      const w = strict([pair('a', 'b')])
      expect(canTransition(w, 'a', 'b')).toBe(true)
      expect(canTransition(w, 'b', 'a')).toBe(false)
      expect(canTransition(w, 'a', 'c')).toBe(false)
    })

    it('false for everything else when the list is empty', () => {
      expect(canTransition(strict([]), 'a', 'b')).toBe(false)
    })
  })

  describe('allowedStatuses', () => {
    it('with one id: the status itself and its targets, in position order', () => {
      const w = strict([pair('b', 'c'), pair('b', 'a')])
      expect(allowedStatuses(w, ['b']).map((s) => s.id)).toEqual(['a', 'b', 'c'])
      expect(allowedStatuses(strict([pair('a', 'c')]), ['a']).map((s) => s.id)).toEqual(['a', 'c'])
    })

    it('with an empty list and one id: only the status itself', () => {
      expect(allowedStatuses(strict([]), ['b']).map((s) => s.id)).toEqual(['b'])
    })

    it('with several ids: only the statuses every one can move to', () => {
      const w = strict([pair('a', 'c'), pair('b', 'c'), pair('a', 'b')])
      expect(allowedStatuses(w, ['a', 'b']).map((s) => s.id)).toEqual(['b', 'c'])
      expect(allowedStatuses(strict([pair('a', 'b')]), ['a', 'c']).map((s) => s.id)).toEqual([])
    })

    it('the rule off lists every status, and the list is sorted even when statuses are not', () => {
      const w = { ...strict([], false), statuses: [...statuses].reverse() }
      expect(allowedStatuses(w, ['a']).map((s) => s.id)).toEqual(['a', 'b', 'c'])
    })

    it('does not change the workflow', () => {
      const w = { ...strict([pair('a', 'b')]), statuses: [...statuses].reverse() }
      const copy = JSON.stringify(w)
      allowedStatuses(w, ['a'])
      expect(JSON.stringify(w)).toBe(copy)
    })
  })

  describe('transitionRefusal', () => {
    it('builds the one message used everywhere', () => {
      expect(transitionRefusal('Default', 'BRK-4 (To do)', 'Done')).toBe('The workflow "Default" doesn\'t allow moving BRK-4 (To do) to "Done".')
    })

    it('keeps the ready-made list as it is', () => {
      expect(transitionRefusal('Flow', 'BRK-1 (A), BRK-2 (B), and 3 more', 'C')).toBe(
        'The workflow "Flow" doesn\'t allow moving BRK-1 (A), BRK-2 (B), and 3 more to "C".',
      )
    })
  })
})
