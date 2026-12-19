// E27 to E32 and E35, E36: the conversion dialog in its three kinds.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../lib/api'
import { hierarchy, makeIssue } from '../../test/fixtures'
import ConvertIssueModal, { type ConvertChange, type ConvertKind } from './ConvertIssueModal'

vi.mock('./fields', async () => await import('../../test/fakeFields'))

// Epics BRK-1, BRK-2. Under BRK-1: Story BRK-3 (no children), Story BRK-4 holding Sub-task BRK-5. Task BRK-6 at the top.
const e1 = makeIssue({ id: 'e1', number: 1, title: 'Epic one', typeId: 't-epic' })
const e2 = makeIssue({ id: 'e2', number: 2, title: 'Epic two', typeId: 't-epic' })
const bare = makeIssue({ id: 'bare', number: 3, title: 'Bare story', typeId: 't-story', parentId: 'e1' })
const held = makeIssue({ id: 'held', number: 4, title: 'Held story', typeId: 't-story', parentId: 'e1' })
const sub = makeIssue({ id: 'sub', number: 5, title: 'The sub', typeId: 't-sub', parentId: 'held' })
const task = makeIssue({ id: 'task', number: 6, title: 'Loose task', typeId: 't-task' })
const issues = [e1, e2, bare, held, sub, task]

function setup(kind: ConvertKind, issue = bare, onSubmit: (change: ConvertChange) => Promise<void> = vi.fn(async () => {}), all = issues) {
  const onClose = vi.fn()
  render(<ConvertIssueModal open kind={kind} issue={issue} issues={all} hierarchy={hierarchy} onClose={onClose} onSubmit={onSubmit} />)
  return { onSubmit, onClose }
}
const parentSelect = () => screen.getByLabelText('Parent') as HTMLSelectElement
const typeSelect = () => screen.getByLabelText('Type') as HTMLSelectElement
const parentLabels = () => Array.from(parentSelect().options).map((o) => o.textContent)
const typeLabels = () => Array.from(typeSelect().options).map((o) => o.textContent)
const notice = () => screen.getByRole('status')

describe('E27: make subtask, parent choices', () => {
  it('a childless Story is offered the Epics and the Standard issues, never itself', () => {
    setup('subtask')
    expect(parentLabels().slice(1).sort()).toEqual(['BRK-1 Epic one', 'BRK-2 Epic two', 'BRK-4 Held story', 'BRK-6 Loose task'])
    expect(parentLabels()).not.toContain('BRK-3 Bare story')
  })

  it('a Story with Sub-tasks is offered only the Epics, never its own descendants', () => {
    setup('subtask', held)
    expect(parentLabels().slice(1).sort()).toEqual(['BRK-1 Epic one', 'BRK-2 Epic two'])
  })
})

describe('E28: choosing a parent updates the type choices and the notice', () => {
  it('under an Epic the Story stays a Story, with the Type list limited to the types that fit; no notice, Move disabled', () => {
    setup('subtask')
    expect(typeLabels()).toEqual(['Story', 'Task'])
    expect(typeSelect().value).toBe('t-story')
    expect(notice()).toHaveTextContent('')
    expect(screen.getByRole('button', { name: 'Move' })).toBeDisabled()
    expect(screen.getByText('Only types that fit its parent and child issues are listed.')).toBeInTheDocument()
  })

  it('under a Standard issue the Type list is Sub-task only, the notice names it, and Move sends parentId and typeId', async () => {
    const { onSubmit } = setup('subtask')
    await userEvent.selectOptions(parentSelect(), 'BRK-6 Loose task')
    expect(typeLabels()).toEqual(['Sub-task'])
    expect(typeSelect().value).toBe('t-sub')
    expect(notice()).toHaveTextContent('BRK-3 will become a different type: Sub-task.')
    await userEvent.click(screen.getByRole('button', { name: 'Move' }))
    expect(onSubmit).toHaveBeenCalledWith({ parentId: 'task', typeId: 't-sub' })
  })

  it('going back to the current parent restores the current type, clears the notice and disables Move', async () => {
    setup('subtask')
    await userEvent.selectOptions(parentSelect(), 'BRK-6 Loose task')
    expect(screen.getByRole('button', { name: 'Move' })).toBeEnabled()
    await userEvent.selectOptions(parentSelect(), 'BRK-1 Epic one')
    expect(typeSelect().value).toBe('t-story')
    expect(typeLabels()).toEqual(['Story', 'Task'])
    expect(notice()).toHaveTextContent('')
    expect(screen.getByRole('button', { name: 'Move' })).toBeDisabled()
  })

  it('moving to another Epic keeps the type, so only parentId is sent', async () => {
    const { onSubmit } = setup('subtask')
    await userEvent.selectOptions(parentSelect(), 'BRK-2 Epic two')
    expect(notice()).toHaveTextContent('')
    await userEvent.click(screen.getByRole('button', { name: 'Move' }))
    expect(onSubmit).toHaveBeenCalledWith({ parentId: 'e2' })
  })

  it('choosing a type other than the preferred one sends it too', async () => {
    const { onSubmit } = setup('subtask')
    await userEvent.selectOptions(parentSelect(), 'BRK-2 Epic two')
    await userEvent.selectOptions(typeSelect(), 'Task')
    expect(notice()).toHaveTextContent('BRK-3 will become a different type: Task.')
    await userEvent.click(screen.getByRole('button', { name: 'Move' }))
    expect(onSubmit).toHaveBeenCalledWith({ parentId: 'e2', typeId: 't-task' })
  })
})

describe('E29: None as the parent', () => {
  it('a Story to the top level keeps its type: { parentId: null } without typeId', async () => {
    const { onSubmit } = setup('subtask')
    await userEvent.selectOptions(parentSelect(), 'None')
    expect(typeLabels()).toEqual(['Epic', 'Story', 'Task', 'Sub-task'])
    expect(typeSelect().value).toBe('t-story')
    await userEvent.click(screen.getByRole('button', { name: 'Move' }))
    expect(onSubmit).toHaveBeenCalledWith({ parentId: null })
  })

  it('a Story holding Sub-tasks at the top level can only be a Story or Task', async () => {
    setup('subtask', held)
    await userEvent.selectOptions(parentSelect(), 'None')
    expect(typeLabels()).toEqual(['Story', 'Task'])
  })
})

describe('E30: promote and change type kinds', () => {
  it('promote: titled "Promote BRK-5", only the Type field, says where it goes and preselects the preferred type', async () => {
    const { onSubmit } = setup('promote', sub)
    expect(screen.getByRole('dialog', { name: 'Promote BRK-5' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Parent')).toBeNull()
    expect(screen.getByText('BRK-5 moves under BRK-1, right after BRK-4.')).toBeInTheDocument()
    expect(typeLabels()).toEqual(['Story', 'Task'])
    expect(typeSelect().value).toBe('t-story')
    expect(notice()).toHaveTextContent('BRK-5 will become a different type: Story.')
    await userEvent.click(screen.getByRole('button', { name: 'Promote' }))
    expect(onSubmit).toHaveBeenCalledWith({ typeId: 't-story' })
  })

  it('promote to the top level says so', () => {
    const story = makeIssue({ id: 'ts', number: 8, title: 'Tiny', typeId: 't-sub', parentId: 'bare' })
    setup('promote', story, undefined, [...issues, story])
    // BRK-8 is under BRK-3, which is under BRK-1: the target is BRK-1.
    expect(screen.getByText('BRK-8 moves under BRK-1, right after BRK-3.')).toBeInTheDocument()
    const topLevel = makeIssue({ id: 'tt', number: 9, title: 'Child of top', typeId: 't-story', parentId: 'task' })
    setup('promote', topLevel, undefined, [...issues, topLevel])
    expect(screen.getByText('BRK-9 moves to the top level, right after BRK-6.')).toBeInTheDocument()
  })

  it('type: titled "Change the type of BRK-3", lists only the fitting types, and sends only typeId', async () => {
    const { onSubmit } = setup('type')
    expect(screen.getByRole('dialog', { name: 'Change the type of BRK-3' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Parent')).toBeNull()
    expect(typeLabels()).toEqual(['Story', 'Task'])
    expect(screen.getByRole('button', { name: 'Change type' })).toBeDisabled()
    await userEvent.selectOptions(typeSelect(), 'Task')
    expect(notice()).toHaveTextContent('BRK-3 will become a different type: Task.')
    await userEvent.click(screen.getByRole('button', { name: 'Change type' }))
    expect(onSubmit).toHaveBeenCalledWith({ typeId: 't-task' })
  })

  it('type: an issue whose children limit the choice (Story with a Sub-task) only lists Story and Task', () => {
    setup('type', held)
    expect(typeLabels()).toEqual(['Story', 'Task'])
  })

  it('subtask with no possible parent says so (a Sub-task in a project of only a Sub-task)', () => {
    const lonely = makeIssue({ id: 'l', number: 1, title: 'Only', typeId: 't-sub' })
    setup('subtask', lonely, undefined, [lonely])
    expect(screen.getByText('No issue in this project can be the parent of BRK-1.')).toBeInTheDocument()
  })
})

describe('E31: double submit', () => {
  it('two clicks on Move in a row send one request; the buttons are disabled and the label reads "Saving…"', async () => {
    let resolve!: () => void
    const onSubmit = vi.fn(() => new Promise<void>((r) => (resolve = r)))
    setup('subtask', bare, onSubmit)
    await userEvent.selectOptions(parentSelect(), 'BRK-2 Epic two')
    const move = screen.getByRole('button', { name: 'Move' })
    await userEvent.dblClick(move)
    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    expect(parentSelect()).toBeDisabled()
    expect(typeSelect()).toBeDisabled()
    resolve()
    expect(await screen.findByRole('button', { name: 'Move' })).toBeInTheDocument()
  })

  it('Promote: a double click sends one request', async () => {
    const onSubmit = vi.fn(() => new Promise<void>(() => {}))
    setup('promote', sub, onSubmit)
    await userEvent.dblClick(screen.getByRole('button', { name: 'Promote' }))
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it('pressing Enter in the form while saving does not send a second request', async () => {
    const onSubmit = vi.fn(() => new Promise<void>(() => {}))
    setup('type', bare, onSubmit)
    await userEvent.selectOptions(typeSelect(), 'Task')
    await userEvent.click(screen.getByRole('button', { name: 'Change type' }))
    await userEvent.type(typeSelect(), '{Enter}')
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })
})

describe('E32: a refusal shows in the dialog and the dialog stays open', () => {
  it('subtask: a server error without a field shows under Parent', async () => {
    const onSubmit = vi.fn(async () => { throw new ApiError('That parent is full', 400, { field: 'parentId' }) })
    const { onClose } = setup('subtask', bare, onSubmit)
    await userEvent.selectOptions(parentSelect(), 'BRK-2 Epic two')
    await userEvent.click(screen.getByRole('button', { name: 'Move' }))
    const message = await screen.findByText('That parent is full')
    expect(parentSelect().closest('div')).toContainElement(message)
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Move' })).toBeEnabled()
  })

  it('subtask: an error for typeId shows under Type', async () => {
    const onSubmit = vi.fn(async () => { throw new ApiError('Children no longer fit', 400, { field: 'typeId' }) })
    setup('subtask', bare, onSubmit)
    await userEvent.selectOptions(parentSelect(), 'BRK-2 Epic two')
    await userEvent.click(screen.getByRole('button', { name: 'Move' }))
    const message = await screen.findByText('Children no longer fit')
    expect(typeSelect().closest('div')).toContainElement(message)
    expect(parentSelect().closest('div')).not.toContainElement(message)
  })

  it('promote and type: every error shows under Type, since there is no Parent field', async () => {
    const onSubmit = vi.fn(async () => { throw new ApiError('Not possible', 400, { field: 'parentId' }) })
    setup('promote', sub, onSubmit)
    await userEvent.click(screen.getByRole('button', { name: 'Promote' }))
    const message = await screen.findByText('Not possible')
    expect(typeSelect().closest('div')).toContainElement(message)
  })

  it('a plain Error (no field) is shown as its message', async () => {
    setup('type', bare, vi.fn(async () => { throw new Error('Network down') }))
    await userEvent.selectOptions(typeSelect(), 'Task')
    await userEvent.click(screen.getByRole('button', { name: 'Change type' }))
    expect(await screen.findByText('Network down')).toBeInTheDocument()
  })
})

describe('E35: labels, roles and reopening', () => {
  it('every field has an accessible label and the notice is a status region', () => {
    setup('subtask')
    expect(screen.getByLabelText('Parent')).toBeInTheDocument()
    expect(screen.getByLabelText('Type')).toBeInTheDocument()
    expect(notice()).toBeInTheDocument()
  })

  it('Cancel closes without sending', async () => {
    const { onClose, onSubmit } = setup('subtask')
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalled()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('reopened, the dialog starts again from the current parent and type', async () => {
    const onSubmit = vi.fn(async () => {})
    const props = { kind: 'subtask' as const, issue: bare, issues, hierarchy, onClose: vi.fn(), onSubmit }
    const { rerender } = render(<ConvertIssueModal open {...props} />)
    await userEvent.selectOptions(parentSelect(), 'BRK-6 Loose task')
    rerender(<ConvertIssueModal open={false} {...props} />)
    rerender(<ConvertIssueModal open {...props} />)
    expect(parentSelect().value).toBe('e1')
    expect(typeSelect().value).toBe('t-story')
  })
})

describe('E36: a very long title', () => {
  it('a 200-character title is rendered in the parent choices without breaking the dialog (layout itself is a manual check)', () => {
    const long = makeIssue({ id: 'long', number: 7, title: 'W'.repeat(200), typeId: 't-epic' })
    setup('subtask', bare, undefined, [...issues, long])
    const dialog = screen.getByRole('dialog', { name: 'Make BRK-3 a subtask' })
    expect(within(dialog).getByRole('option', { name: `BRK-7 ${'W'.repeat(200)}` })).toBeInTheDocument()
  })
})
