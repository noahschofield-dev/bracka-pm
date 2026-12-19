import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useMemo } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { Issue } from '../../../shared/issue.ts'
import type { Workflow } from '../../../shared/workflow.ts'
import { SidePanelSlotContext } from '../../components/Layout/SidePanelSlot'
import { ada, hierarchy, makeIssue, otherWorkflow, strictWorkflow, users, workflow } from '../../test/fixtures'
import IssueDetailsPanel from './IssueDetailsPanel'

vi.mock('./fields', async () => await import('../../test/fakeFields'))

function Harness({
  issue,
  workflows,
  issues = [issue],
  onUpdate,
  readOnly,
}: {
  issue: Issue
  workflows: Workflow[] | null
  issues?: Issue[]
  onUpdate?: (id: string, changes: object) => Promise<Issue>
  readOnly?: boolean
}) {
  const slot = useMemo(() => document.body.appendChild(document.createElement('div')), [])
  return (
    <SidePanelSlotContext.Provider value={slot}>
      <IssueDetailsPanel
        open
        issue={issue}
        issues={issues}
        workflows={workflows}
        hierarchy={hierarchy}
        users={users}
        labels={[]}
        currentUser={ada}
        rollups={new Map()}
        onClose={vi.fn()}
        onUpdate={onUpdate ?? vi.fn(async (_id: string, c: object) => ({ ...issue, ...c }) as Issue)}
        readOnly={readOnly}
        onOpenIssue={vi.fn()}
        onAddChild={vi.fn()}
      />
    </SidePanelSlotContext.Provider>
  )
}
const statusSelect = () => document.getElementById('issue-details-status') as HTMLSelectElement
const options = (el: HTMLSelectElement) => Array.from(el.options).map((o) => o.textContent)

describe('IssueDetailsPanel with several workflows', () => {
  it('E44: a foreign item offers only its home workflow\'s statuses, with its own status selected', async () => {
    const issue = makeIssue({ id: 'f', key: 'HR-1', statusId: 'st2-review', statusCategory: 'in_progress' })
    render(<Harness issue={issue} workflows={[workflow, otherWorkflow]} />)
    await screen.findByText('Status')
    expect(options(statusSelect())).toEqual(['Draft', 'In review', 'Published'])
    expect(statusSelect().value).toBe('st2-review')
  })

  it('E44: an item of the default workflow offers the default statuses', async () => {
    render(<Harness issue={makeIssue({ id: 'o' })} workflows={[workflow, otherWorkflow]} />)
    await screen.findByText('Status')
    expect(options(statusSelect())).toEqual(['To do', 'In progress', 'Done'])
  })

  it('E44: "Completed" appears only when the item has a completed date', async () => {
    const open = makeIssue({ id: 'o' })
    const { rerender } = render(<Harness issue={open} workflows={[workflow]} />)
    await screen.findByText('Status')
    expect(screen.queryByText('Completed')).not.toBeInTheDocument()
    const done = makeIssue({ id: 'o', statusId: 'st-done', statusCategory: 'done', completedAt: '2026-12-15T10:00:00.000Z' })
    rerender(<Harness issue={done} workflows={[workflow]} />)
    expect(await screen.findByText('Completed')).toBeInTheDocument()
    rerender(<Harness issue={open} workflows={[workflow]} />)
    expect(screen.queryByText('Completed')).not.toBeInTheDocument()
  })

  it('E41: workflows not loaded -> the category name as text and "Statuses couldn\'t be loaded."', async () => {
    const issue = makeIssue({ id: 'o', statusId: 'st-progress', statusCategory: 'in_progress' })
    render(<Harness issue={issue} workflows={null} />)
    await screen.findByText('Status')
    expect(screen.getByText("Statuses couldn't be loaded.")).toBeInTheDocument()
    expect(document.getElementById('issue-details-status')?.tagName).toBe('SPAN')
    expect(document.getElementById('issue-details-status')?.textContent).toBe('In progress')
  })

  it('E48: the status field has a label', async () => {
    render(<Harness issue={makeIssue({ id: 'o' })} workflows={[workflow]} />)
    await screen.findByText('Status')
    expect(screen.getByText('Status')).toBeInTheDocument()
    const user = userEvent.setup()
    await user.selectOptions(statusSelect(), 'Done')
  })
})

describe('IssueDetailsPanel with transitions (E25, E26, E28)', () => {
  const hint = "This workflow doesn't allow moving on from this status."

  it('E25: only the current status and its allowed targets are listed, and a change selects the new status and its options', async () => {
    const user = userEvent.setup()
    const onUpdate = vi.fn(async (_id: string, c: object) => ({ ...makeIssue({ id: 'o' }), ...c }) as Issue)
    const open = makeIssue({ id: 'o' })
    const { rerender } = render(<Harness issue={open} workflows={[strictWorkflow]} onUpdate={onUpdate} />)
    await screen.findByText('Status')
    expect(options(statusSelect())).toEqual(['To do', 'In progress'])
    expect(screen.queryByText(hint)).not.toBeInTheDocument()
    await user.selectOptions(statusSelect(), 'In progress')
    expect(onUpdate).toHaveBeenCalledWith('o', { statusId: 'st-progress' })
    // After the change the item has the new status: its options follow it.
    rerender(<Harness issue={makeIssue({ id: 'o', statusId: 'st-progress', statusCategory: 'in_progress' })} workflows={[strictWorkflow]} onUpdate={onUpdate} />)
    expect(options(statusSelect())).toEqual(['To do', 'In progress', 'Done'])
    expect(statusSelect().value).toBe('st-progress')
  })

  it('E25: with the rule off every status is listed, even with a saved list', async () => {
    const saved: Workflow = { ...strictWorkflow, enforceTransitions: false }
    render(<Harness issue={makeIssue({ id: 'o' })} workflows={[saved]} />)
    await screen.findByText('Status')
    expect(options(statusSelect())).toEqual(['To do', 'In progress', 'Done'])
  })

  it('E25: an item of another workflow follows its own workflow\'s rule, not the open project\'s', async () => {
    const strictOther: Workflow = { ...otherWorkflow, enforceTransitions: true, transitions: [{ fromId: 'st2-draft', toId: 'st2-published' }] }
    const issue = makeIssue({ id: 'f', key: 'HR-1', statusId: 'st2-draft', statusCategory: 'todo' })
    render(<Harness issue={issue} workflows={[workflow, strictOther]} />)
    await screen.findByText('Status')
    expect(options(statusSelect())).toEqual(['Draft', 'Published'])
  })

  it('E26: no allowed target -> only the current status, with the hint', async () => {
    const done = makeIssue({ id: 'o', statusId: 'st-done', statusCategory: 'done', completedAt: '2026-12-15T10:00:00.000Z' })
    render(<Harness issue={done} workflows={[strictWorkflow]} />)
    await screen.findByText('Status')
    expect(options(statusSelect())).toEqual(['Done'])
    expect(screen.getByText(hint)).toBeInTheDocument()
  })

  it('E26: a read-only panel does not show the hint', async () => {
    const done = makeIssue({ id: 'o', statusId: 'st-done', statusCategory: 'done', completedAt: '2026-12-15T10:00:00.000Z' })
    render(<Harness issue={done} workflows={[strictWorkflow]} readOnly />)
    await screen.findByText('Status')
    expect(screen.queryByText(hint)).not.toBeInTheDocument()
    expect(statusSelect()).toBeDisabled()
  })

  it('E28: the server refuses the change -> the message shows under the field and the old status stays selected', async () => {
    const user = userEvent.setup()
    const message = 'The workflow "Default" doesn\'t allow moving BRK-1 (To do) to "In progress".'
    const onUpdate = vi.fn(async () => {
      throw new Error(message)
    })
    render(<Harness issue={makeIssue({ id: 'o' })} workflows={[strictWorkflow]} onUpdate={onUpdate} />)
    await screen.findByText('Status')
    await user.selectOptions(statusSelect(), 'In progress')
    expect(await screen.findByText(message)).toBeInTheDocument()
    expect(statusSelect().value).toBe('st-todo')
  })
})
