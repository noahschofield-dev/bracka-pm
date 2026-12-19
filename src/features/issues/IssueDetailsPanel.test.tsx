import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useMemo } from 'react'
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { Issue, IssueUpdate } from '../../../shared/issue.ts'
import { computeRollups } from '../../../shared/rollup.ts'
import { SidePanelSlotContext } from '../../components/Layout/SidePanelSlot'
import { ApiError } from '../../lib/api'
import { ada, bob, hierarchy, makeIssue, users, workflow } from '../../test/fixtures'
import IssueDetailsPanel from './IssueDetailsPanel'

vi.mock('./fields', async () => await import('../../test/fakeFields'))

const epic = makeIssue({ id: 'epic', number: 1, title: 'The epic', typeId: 't-epic' })
const story = makeIssue({ id: 'story', number: 2, title: 'The story', typeId: 't-story', parentId: 'epic', rank: 'a1' })
const sub1 = makeIssue({ id: 'sub1', number: 3, title: 'Sub one', typeId: 't-sub', parentId: 'story', rank: 'a2', statusId: 'st-done', statusCategory: 'done', estimate: 2 })
const sub2 = makeIssue({ id: 'sub2', number: 4, title: 'Sub two', typeId: 't-sub', parentId: 'story', rank: 'a1', estimate: 3 })
const storyB = makeIssue({ id: 'storyB', number: 5, title: 'Story B', typeId: 't-story', parentId: 'epic', rank: 'a3', statusId: 'st-done', statusCategory: 'done' })
const all = [epic, story, sub1, sub2, storyB]

let onUpdate: Mock<(id: string, c: IssueUpdate) => Promise<Issue>>
let onClose: Mock<() => void>
let onOpenIssue: Mock<(id: string) => void>
let onAddChild: Mock<(parentId: string) => void>

interface HarnessProps {
  issue: Issue | null
  issues?: Issue[]
  hier?: typeof hierarchy | null
  userList?: typeof users | null
}

function Harness({ issue, issues = all, hier = hierarchy, userList = users }: HarnessProps) {
  const slot = useMemo(() => document.body.appendChild(document.createElement('div')), [])
  const rollups = useMemo(() => computeRollups(issues), [issues])
  return (
    <SidePanelSlotContext.Provider value={slot}>
      <IssueDetailsPanel
        open
        issue={issue}
        issues={issues}
        workflows={[workflow]}
        hierarchy={hier}
        users={userList}
        labels={['Existing']}
        currentUser={ada}
        rollups={rollups}
        onClose={onClose}
        onUpdate={onUpdate}
        onOpenIssue={onOpenIssue}
        onAddChild={onAddChild}
      />
    </SidePanelSlotContext.Provider>
  )
}

function renderPanel(issue: Issue | null, extra: Omit<HarnessProps, 'issue'> = {}) {
  return render(<Harness issue={issue} {...extra} />)
}

beforeEach(() => {
  onUpdate = vi.fn().mockImplementation(async (id: string, c: IssueUpdate) => ({ ...all.find((i) => i.id === id)!, ...c }) as Issue)
  onClose = vi.fn()
  onOpenIssue = vi.fn()
  onAddChild = vi.fn()
})

describe('IssueDetailsPanel: summary', () => {
  it('E43: Enter saves a changed summary through onUpdate', async () => {
    const user = userEvent.setup()
    renderPanel(story)
    await user.click(await screen.findByRole('button', { name: 'Edit summary: The story' }))
    const input = screen.getByLabelText('Summary')
    await user.clear(input)
    await user.type(input, '  New name  {Enter}')
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith('story', { title: 'New name' }))
  })

  it('E43: Escape cancels without saving and without closing the panel', async () => {
    const user = userEvent.setup()
    renderPanel(story)
    await user.click(await screen.findByRole('button', { name: 'Edit summary: The story' }))
    await user.type(screen.getByLabelText('Summary'), 'zzz')
    await user.keyboard('{Escape}')
    expect(onUpdate).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Edit summary: The story' })).toBeInTheDocument()
  })

  it('E43: a blank value shows the message, does not save and keeps the input open', async () => {
    const user = userEvent.setup()
    renderPanel(story)
    await user.click(await screen.findByRole('button', { name: 'Edit summary: The story' }))
    await user.clear(screen.getByLabelText('Summary'))
    await user.keyboard('{Enter}')
    expect(await screen.findByText('Summary is required')).toBeInTheDocument()
    expect(onUpdate).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Summary')).toBeInTheDocument()
  })

  it('E43: an unchanged value sends nothing', async () => {
    const user = userEvent.setup()
    renderPanel(story)
    await user.click(await screen.findByRole('button', { name: 'Edit summary: The story' }))
    await user.keyboard('{Enter}')
    expect(onUpdate).not.toHaveBeenCalled()
  })
})

describe('IssueDetailsPanel: field edits', () => {
  it('saves a priority change on selection', async () => {
    const user = userEvent.setup()
    renderPanel(story)
    await user.selectOptions(await screen.findByLabelText('Priority'), 'high')
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith('story', { priority: 'high' }))
  })

  it('Assign to me saves the current user; clearing the parent sends null', async () => {
    const user = userEvent.setup()
    renderPanel(story)
    await user.click(await screen.findByRole('button', { name: 'Assign to me' }))
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith('story', { assigneeId: ada.id }))
    await user.selectOptions(screen.getByLabelText('Parent'), '')
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith('story', { parentId: null }))
  })

  it('E44: a refused type change shows the server message under Type', async () => {
    const user = userEvent.setup()
    onUpdate.mockRejectedValue(new ApiError('Stories under an Epic cannot become Epics', 400, { field: 'typeId' }))
    renderPanel(story)
    await user.selectOptions(await screen.findByLabelText('Type'), 't-task')
    const alert = await screen.findByText('Stories under an Epic cannot become Epics')
    expect(alert).toHaveAttribute('role', 'alert')
    expect(screen.getByLabelText('Type').closest('dd')).toContainElement(alert)
  })

  it('a due date before the start date shows the message and sends nothing', async () => {
    const dated = makeIssue({ id: 'dated', typeId: 't-task', startDate: '2026-02-01' })
    renderPanel(dated, { issues: [dated] })
    const due = await screen.findByLabelText('Due date')
    const { fireEvent } = await import('@testing-library/react')
    fireEvent.change(due, { target: { value: '2026-01-01' } })
    expect(await screen.findByText("Due date can't be before the start date.")).toBeInTheDocument()
    expect(onUpdate).not.toHaveBeenCalled()
  })

  it('estimate: clearing it saves null', async () => {
    const user = userEvent.setup()
    const issue = makeIssue({ id: 'est', typeId: 't-task', estimate: 4 })
    renderPanel(issue, { issues: [issue] })
    await user.click(await screen.findByRole('button', { name: 'Edit estimate: 4' }))
    await user.clear(screen.getByLabelText('Estimate'))
    await user.keyboard('{Enter}')
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith('est', { estimate: null }))
  })

  it('estimate: 2.5 shows the estimate message and sends nothing', async () => {
    const user = userEvent.setup()
    const issue = makeIssue({ id: 'est2', typeId: 't-task', estimate: 4 })
    renderPanel(issue, { issues: [issue] })
    await user.click(await screen.findByRole('button', { name: 'Edit estimate: 4' }))
    await user.clear(screen.getByLabelText('Estimate'))
    await user.type(screen.getByLabelText('Estimate'), '2.5{Enter}')
    expect(await screen.findByText('Estimate must be a whole number from 0 to 9999')).toBeInTheDocument()
    expect(onUpdate).not.toHaveBeenCalled()
  })

  it('the Type row is hidden when the hierarchy failed to load', async () => {
    renderPanel(story, { hier: null })
    await screen.findByRole('button', { name: 'Edit summary: The story' })
    expect(screen.queryByLabelText('Type')).not.toBeInTheDocument()
  })
})

describe('IssueDetailsPanel: breadcrumb and children', () => {
  it('E46: a Sub-task shows Epic then Story; clicking Epic opens it', async () => {
    const user = userEvent.setup()
    renderPanel(sub1)
    const nav = await screen.findByRole('navigation', { name: 'Parent issues' })
    const buttons = within(nav).getAllByRole('button')
    expect(buttons.map((b) => b.textContent)).toEqual(['BRK-1', 'BRK-2'])
    await user.click(buttons[0])
    expect(onOpenIssue).toHaveBeenCalledWith('epic')
  })

  it('E46: a parentless issue has no breadcrumb', async () => {
    renderPanel(epic)
    await screen.findByRole('button', { name: 'Edit summary: The epic' })
    expect(screen.queryByRole('navigation', { name: 'Parent issues' })).not.toBeInTheDocument()
  })

  it('E46: cyclic data does not hang', async () => {
    const a = makeIssue({ id: 'ca', parentId: 'cb' })
    const b = makeIssue({ id: 'cb', parentId: 'ca' })
    renderPanel(a, { issues: [a, b] })
    expect(await screen.findByRole('navigation', { name: 'Parent issues' })).toBeInTheDocument()
  })

  it('E47: children in rank order with progress and estimate', async () => {
    renderPanel(story)
    expect(await screen.findByText('1 of 2 done')).toBeInTheDocument()
    const titles = Array.from(document.querySelectorAll('.issue-children__title')).map((n) => n.textContent)
    expect(titles).toEqual(['Sub two', 'Sub one'])
    const bar = screen.getByRole('progressbar', { name: 'Progress' })
    expect(bar).toHaveAttribute('aria-valuenow', '1')
    expect(bar).toHaveAttribute('aria-valuemax', '2')
    expect(screen.getByText('Estimate: 5')).toBeInTheDocument()
  })

  it('E47: the Epic shows 2 of 4 done across all depths', async () => {
    renderPanel(epic)
    expect(await screen.findByText('2 of 4 done')).toBeInTheDocument()
    const bar = screen.getByRole('progressbar', { name: 'Progress' })
    expect(bar).toHaveAttribute('aria-valuenow', '2')
    expect(bar).toHaveAttribute('aria-valuemax', '4')
  })

  it('E47: a leaf shows the empty text and no progressbar', async () => {
    renderPanel(sub1)
    expect(await screen.findByText('No child issues yet.')).toBeInTheDocument()
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
  })

  it('E41: Add child issue calls onAddChild', async () => {
    const user = userEvent.setup()
    renderPanel(epic)
    await user.click(await screen.findByRole('button', { name: 'Add child issue' }))
    expect(onAddChild).toHaveBeenCalledWith('epic')
  })

  it('E41: Add child issue is absent on the bottom level', async () => {
    renderPanel(sub1)
    await screen.findByText('No child issues yet.')
    expect(screen.queryByRole('button', { name: 'Add child issue' })).not.toBeInTheDocument()
  })

  it('E41: Add child issue is absent when the level below has no types', async () => {
    const emptyBelow = {
      levels: [hierarchy.levels[0], { ...hierarchy.levels[1], types: [] }],
    }
    renderPanel(epic, { hier: emptyBelow })
    await screen.findByText('No child issues yet.').catch(() => undefined)
    expect(screen.queryByRole('button', { name: 'Add child issue' })).not.toBeInTheDocument()
  })

  it('E41: Add child issue is absent when the hierarchy is missing', async () => {
    renderPanel(epic, { hier: null })
    await screen.findByRole('button', { name: 'Edit summary: The epic' })
    expect(screen.queryByRole('button', { name: 'Add child issue' })).not.toBeInTheDocument()
  })
})

describe('IssueDetailsPanel: description', () => {
  it('E48: a text description shows literal markup characters', async () => {
    const issue = makeIssue({ description: '<b>x</b>', descriptionFormat: 'text' })
    renderPanel(issue, { issues: [issue] })
    expect(await screen.findByText('<b>x</b>')).toBeInTheDocument()
    expect(document.querySelector('.issue-details b, .issue-details strong')).toBeNull()
  })

  it('E48: an html description renders bold', async () => {
    const issue = makeIssue({ description: '<p>hi <strong>bold</strong></p>', descriptionFormat: 'html' })
    renderPanel(issue, { issues: [issue] })
    expect((await screen.findByText('bold')).tagName).toBe('STRONG')
  })

  it('no description shows the muted text', async () => {
    const issue = makeIssue()
    renderPanel(issue, { issues: [issue] })
    expect(await screen.findByText('No description')).toBeInTheDocument()
  })

  it('E48: Edit description opens the editor preloaded with textToHtml(text) and saves html', async () => {
    const user = userEvent.setup()
    const issue = makeIssue({ id: 'd1', description: 'a & b\n\nsecond', descriptionFormat: 'text' })
    renderPanel(issue, { issues: [issue] })
    await user.click(await screen.findByRole('button', { name: 'Edit description' }))
    const editor = screen.getByRole('textbox', { name: 'Description' })
    expect(editor).toHaveValue('<p>a &amp; b</p><p>second</p>')
    await user.type(editor, '!')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(onUpdate).toHaveBeenCalledWith('d1', { description: '<p>a &amp; b</p><p>second</p>!', descriptionFormat: 'html' }),
    )
  })

  it('E48: Escape in the editor cancels and does not close the panel', async () => {
    const user = userEvent.setup()
    const issue = makeIssue({ description: 'x' })
    renderPanel(issue, { issues: [issue] })
    await user.click(await screen.findByRole('button', { name: 'Edit description' }))
    await user.type(screen.getByRole('textbox', { name: 'Description' }), 'y')
    await user.keyboard('{Escape}')
    expect(onClose).not.toHaveBeenCalled()
    expect(onUpdate).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Edit description' })).toBeInTheDocument()
  })

  it('E48: clearing the editor saves description null', async () => {
    const user = userEvent.setup()
    const issue = makeIssue({ id: 'd2', description: 'x' })
    renderPanel(issue, { issues: [issue] })
    await user.click(await screen.findByRole('button', { name: 'Edit description' }))
    await user.clear(screen.getByRole('textbox', { name: 'Description' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith('d2', { description: null }))
  })

  it('E48: a failed save keeps the editor open with the error', async () => {
    const user = userEvent.setup()
    onUpdate.mockRejectedValue(new ApiError('Description is too long', 400, { field: 'description' }))
    const issue = makeIssue({ description: 'x' })
    renderPanel(issue, { issues: [issue] })
    await user.click(await screen.findByRole('button', { name: 'Edit description' }))
    await user.type(screen.getByRole('textbox', { name: 'Description' }), 'y')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Description is too long')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Description' })).toBeInTheDocument()
  })
})

describe('IssueDetailsPanel: people', () => {
  it('E50: an assignee not in users shows Unknown user; a null reporter shows No reporter', async () => {
    const issue = makeIssue({ assigneeId: 'ghost', reporterId: null })
    renderPanel(issue, { issues: [issue] })
    const assignee = (await screen.findByLabelText('Assignee')) as HTMLSelectElement
    expect(assignee.selectedOptions[0]).toHaveTextContent('Unknown user')
    const reporter = screen.getByLabelText('Reporter') as HTMLSelectElement
    expect(reporter.selectedOptions[0]).toHaveTextContent('No reporter')
  })

  it('E50: with users null the pickers are disabled', async () => {
    const issue = makeIssue({ assigneeId: bob.id })
    renderPanel(issue, { issues: [issue], userList: null })
    expect(await screen.findByLabelText('Assignee')).toBeDisabled()
    expect(screen.getByLabelText('Reporter')).toBeDisabled()
  })
})
