import { describe, expect, it } from 'vitest'
import { otherWorkflow, workflow } from '../../test/fixtures'
import { columnFor, dropStatus, listedWorkflows, statusView, workflowById, workflowOfStatus } from './workflows'

const all = [workflow, otherWorkflow]
const own = { statusId: 'st-progress', statusCategory: 'in_progress' as const }
const foreignProgress = { statusId: 'st2-review', statusCategory: 'in_progress' as const }
const foreignDone = { statusId: 'st2-published', statusCategory: 'done' as const }

describe('lookups', () => {
  it('workflowById and workflowOfStatus accept null and unknown ids', () => {
    expect(workflowById(all, 'wf-2')).toBe(otherWorkflow)
    expect(workflowById(null, 'wf-2')).toBeNull()
    expect(workflowById(all, undefined)).toBeNull()
    expect(workflowOfStatus(all, 'st2-draft')).toBe(otherWorkflow)
    expect(workflowOfStatus(all, 'nope')).toBeNull()
    expect(workflowOfStatus(null, 'st-todo')).toBeNull()
  })
})

describe('listedWorkflows', () => {
  it('lists the project\'s workflow first, then the others the issues use, once each', () => {
    const issues = [{ statusId: 'st2-draft' }, { statusId: 'st2-done' }, { statusId: 'st-todo' }, { statusId: 'st2-review' }]
    expect(listedWorkflows(all, issues, 'wf-1')?.map((w) => w.id)).toEqual(['wf-1', 'wf-2'])
    expect(listedWorkflows(all, issues, 'wf-2')?.map((w) => w.id)).toEqual(['wf-2', 'wf-1'])
  })

  it('is null while the workflows are not loaded, and only the project\'s own when no issue is foreign', () => {
    expect(listedWorkflows(null, [], 'wf-1')).toBeNull()
    expect(listedWorkflows(all, [{ statusId: 'st-done' }], 'wf-1')?.map((w) => w.id)).toEqual(['wf-1'])
  })
})

describe('statusView', () => {
  it('returns the status\'s name, colour and position', () => {
    expect(statusView(all, foreignProgress)).toEqual({ name: 'In review', color: '#d97706', category: 'in_progress', position: 1 })
  })

  it('an unknown status, or no workflows, falls back on the category label without a colour', () => {
    expect(statusView(all, { statusId: 'gone', statusCategory: 'done' })).toEqual({ name: 'Done', color: null, category: 'done', position: 0 })
    expect(statusView(null, own)).toEqual({ name: 'In progress', color: null, category: 'in_progress', position: 0 })
  })
})

describe('E37: columnFor', () => {
  it('an item of the board\'s own workflow stays in its own status', () => {
    expect(columnFor(own, all, workflow)).toBe('st-progress')
  })

  it('a foreign item goes to the column with the same name and category, else the first of its category', () => {
    expect(columnFor(foreignProgress, all, workflow)).toBe('st-progress')
    expect(columnFor(foreignDone, all, workflow)).toBe('st-done')
    // "Same name" wins over position.
    const board = {
      ...workflow,
      statuses: [
        ...workflow.statuses,
        { id: 'st-review', name: 'In review', category: 'in_progress' as const, color: '#000000', position: 3, issueCount: 0 },
      ],
    }
    expect(columnFor(foreignProgress, [board, otherWorkflow], board)).toBe('st-review')
  })

  it('with no status of its category on the board, the first To do column; an unknown status uses its category label', () => {
    const noProgress = { ...workflow, statuses: workflow.statuses.filter((s) => s.category !== 'in_progress') }
    expect(columnFor(foreignProgress, all, noProgress)).toBe('st-todo')
    expect(columnFor({ statusId: 'gone', statusCategory: 'done' }, all, workflow)).toBe('st-done')
    expect(columnFor({ statusId: 'gone', statusCategory: 'done' }, null, workflow)).toBe('st-done')
  })
})

describe('E38: dropStatus', () => {
  it('on the board\'s own workflow the column is the status', () => {
    expect(dropStatus(own, 'st-done', all, workflow)).toBe('st-done')
  })

  it('a foreign item dropped in a column gets the matching status of its home workflow', () => {
    expect(dropStatus(foreignProgress, 'st-done', all, workflow)).toBe('st2-published')
    expect(dropStatus(foreignDone, 'st-todo', all, workflow)).toBe('st2-draft')
  })

  it('null when its workflow has no match for the column', () => {
    const noProgress = { ...otherWorkflow, statuses: otherWorkflow.statuses.filter((s) => s.category !== 'in_progress') }
    expect(dropStatus(foreignDone, 'st-progress', [workflow, noProgress], workflow)).toBeNull()
  })

  it('null when the matching status would be drawn in another column', () => {
    // The board has a second To do column, "Triage". The foreign item's first To do status is "Draft",
    // which is drawn in the first To do column, not in "Triage".
    const board = {
      ...workflow,
      statuses: [
        workflow.statuses[0],
        { id: 'st-triage', name: 'Triage', category: 'todo' as const, color: '#000000', position: 1, issueCount: 0 },
        { ...workflow.statuses[1], position: 2 },
        { ...workflow.statuses[2], position: 3 },
      ],
    }
    const item = { statusId: 'st2-published', statusCategory: 'done' as const }
    expect(dropStatus(item, 'st-triage', [board, otherWorkflow], board)).toBeNull()
    expect(dropStatus(item, 'st-todo', [board, otherWorkflow], board)).toBe('st2-draft')
  })

  it('null for an unknown column, or when workflows are not loaded', () => {
    expect(dropStatus(foreignProgress, 'nope', all, workflow)).toBeNull()
    expect(dropStatus(foreignProgress, 'st-done', null, workflow)).toBeNull()
  })
})
