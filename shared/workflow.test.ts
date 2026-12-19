import { describe, expect, it } from 'vitest'
import {
  defaultStatus,
  findStatus,
  matchStatus,
  suggestStatusMap,
  STATUS_CATEGORY_LABELS,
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
const wf = (statuses: WorkflowStatus[]): Workflow => ({ id: 'w', name: 'W', isDefault: false, projectCount: 0, statuses })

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
