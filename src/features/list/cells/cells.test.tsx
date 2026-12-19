import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ada, bob, makeIssue } from '../../../test/fixtures'
import { issueRow, makeStore } from '../../../test/listHelpers'
import AssigneeCell from './AssigneeCell'
import DateCell from './DateCell'
import EstimateCell from './EstimateCell'
import LabelsCell from './LabelsCell'
import PriorityCell from './PriorityCell'
import { KeyCell, ProgressCell, TimestampCell, TypeCell } from './ReadOnlyCells'
import { SelectAllHeader, SelectCell } from './SelectCell'
import StatusCell from './StatusCell'
import SummaryCell from './SummaryCell'

vi.mock('../../issues/fields', async () => await import('../../../test/fakeFields'))

function setup(overrides: Partial<Parameters<typeof makeIssue>[0]> = {}, extra: Record<string, unknown> = {}) {
  const issue = makeIssue({ id: 'i1', number: 12, title: 'Write the docs', ...overrides })
  const ctx = makeStore([issue], extra)
  return { issue, ...ctx, row: issueRow(ctx.rows, issue.id) }
}
const user = () => userEvent.setup()

describe('SummaryCell (E51)', () => {
  it('E51: activating the display opens the input with the current title; Enter saves { title } once', async () => {
    const { store, actions, row } = setup()
    render(<SummaryCell row={row} store={store} />)
    await user().click(screen.getByRole('button', { name: 'Edit summary for BRK-12, currently Write the docs' }))
    const input = await screen.findByRole('textbox', { name: 'Summary of BRK-12' })
    expect(input).toHaveValue('Write the docs')
    expect(input).toHaveFocus()
    await user().clear(input)
    await user().type(input, 'New title{Enter}')
    expect(actions.updateIssue).toHaveBeenCalledTimes(1)
    expect(actions.updateIssue).toHaveBeenCalledWith('i1', { title: 'New title' }, 'summary')
    expect(actions.stopEdit).toHaveBeenCalled()
  })

  it('E51: Escape cancels with no request, and an ancestor listener never receives the key', async () => {
    const { store, actions, row } = setup()
    const { container } = render(<SummaryCell row={row} store={store} />)
    const seen: string[] = []
    container.addEventListener('keydown', (e) => seen.push(e.key))
    document.addEventListener('keydown', (e) => seen.push(`doc:${e.key}`))
    await user().click(screen.getByRole('button', { name: /Edit summary/ }))
    const input = await screen.findByRole('textbox', { name: 'Summary of BRK-12' })
    await user().type(input, 'x')
    fireEvent.keyDown(input, { key: 'Escape' })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(actions.updateIssue).not.toHaveBeenCalledWith('i1', expect.anything(), 'summary')
    expect(actions.stopEdit).toHaveBeenCalled()
    expect(seen).not.toContain('Escape')
    expect(seen).not.toContain('Enter')
    expect(seen).not.toContain('doc:Escape')
    expect(seen).not.toContain('doc:Enter')
  })

  it('E51: a blank value shows the error, marks the input invalid, stays open, sends nothing', async () => {
    const { store, actions, row } = setup()
    render(<SummaryCell row={row} store={store} />)
    await user().click(screen.getByRole('button', { name: /Edit summary/ }))
    const input = await screen.findByRole('textbox', { name: 'Summary of BRK-12' })
    await user().clear(input)
    await user().type(input, '   {Enter}')
    expect(actions.showError).toHaveBeenCalledWith('Summary is required')
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('textbox', { name: 'Summary of BRK-12' })).toBeInTheDocument()
    expect(actions.updateIssue).not.toHaveBeenCalled()
  })

  it('E51: an unchanged value sends nothing and closes', async () => {
    const { store, actions, row } = setup()
    render(<SummaryCell row={row} store={store} />)
    await user().click(screen.getByRole('button', { name: /Edit summary/ }))
    await user().type(await screen.findByRole('textbox', { name: 'Summary of BRK-12' }), '{Enter}')
    expect(actions.updateIssue).not.toHaveBeenCalled()
    expect(actions.stopEdit).toHaveBeenCalled()
  })

  it('a context row says so for screen readers, and a long title carries its full text in title', () => {
    const long = 'x'.repeat(200)
    const { store, row } = setup({ title: long })
    const { rerender } = render(<SummaryCell row={{ ...row, isContext: true }} store={store} />)
    expect(screen.getByText('(shown for context)')).toBeInTheDocument()
    expect(screen.getByRole('button')).toHaveAttribute('title', long)
    rerender(<SummaryCell row={row} store={store} />)
    expect(screen.queryByText('(shown for context)')).toBeNull()
  })

  it('E57: the display button is disabled while that cell is saving', () => {
    const { store, row } = setup({}, { savingCells: new Set(['i1:summary']) })
    render(<SummaryCell row={row} store={store} />)
    expect(screen.getByRole('button', { name: /Edit summary/ })).toBeDisabled()
  })
})

describe('Status, Priority and Assignee cells (E52, E58)', () => {
  it('E52: choosing a status sends exactly { status }', async () => {
    const { store, actions, row } = setup()
    render(<StatusCell row={row} store={store} />)
    await user().click(screen.getByRole('button', { name: 'Edit status for BRK-12, currently To do' }))
    await user().selectOptions(await screen.findByLabelText('Status of BRK-12'), 'Done')
    expect(actions.updateIssue).toHaveBeenCalledWith('i1', { statusId: 'st-done' }, 'status')
    expect(actions.updateIssue).toHaveBeenCalledTimes(1)
  })

  it('E52: choosing the same status sends nothing; Escape cancels', async () => {
    const { store, actions, row } = setup()
    render(<StatusCell row={row} store={store} />)
    await user().click(screen.getByRole('button', { name: /Edit status/ }))
    const select = await screen.findByLabelText('Status of BRK-12')
    await user().selectOptions(select, 'To do')
    expect(actions.updateIssue).not.toHaveBeenCalled()
    fireEvent.keyDown(select, { key: 'Escape' })
    expect(actions.stopEdit).toHaveBeenCalled()
  })

  it('E52: choosing a priority sends exactly { priority }', async () => {
    const { store, actions, row } = setup()
    render(<PriorityCell row={row} store={store} />)
    expect(screen.getByRole('button', { name: 'Edit priority for BRK-12, currently Medium' })).toBeInTheDocument()
    await user().click(screen.getByRole('button', { name: /Edit priority/ }))
    await user().selectOptions(await screen.findByLabelText('Priority of BRK-12'), 'Highest')
    expect(actions.updateIssue).toHaveBeenCalledWith('i1', { priority: 'highest' }, 'priority')
  })

  it('E52: choosing an assignee sends { assigneeId }, and clearing sends null', async () => {
    const { store, actions, row } = setup({ assigneeId: bob.id })
    render(<AssigneeCell row={row} store={store} />)
    expect(screen.getByRole('button', { name: 'Edit assignee for BRK-12, currently Bob Byron' })).toBeInTheDocument()
    await user().click(screen.getByRole('button', { name: /Edit assignee/ }))
    await user().selectOptions(await screen.findByLabelText('Assignee of BRK-12'), 'Ada Lovelace')
    expect(actions.updateIssue).toHaveBeenCalledWith('i1', { assigneeId: ada.id }, 'assignee')
  })

  it('E52: clearing the assignee sends { assigneeId: null }', async () => {
    const { store, actions, row } = setup({ assigneeId: bob.id })
    render(<AssigneeCell row={row} store={store} />)
    await user().click(screen.getByRole('button', { name: /Edit assignee/ }))
    await user().selectOptions(await screen.findByLabelText('Assignee of BRK-12'), 'Unassigned')
    expect(actions.updateIssue).toHaveBeenCalledWith('i1', { assigneeId: null }, 'assignee')
  })

  it('E58: with users null the Assignee display is disabled with a title', () => {
    const { store, row } = setup({}, { users: null })
    render(<AssigneeCell row={row} store={store} />)
    const button = screen.getByRole('button', { name: /Edit assignee/ })
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('title', "People couldn't be loaded")
  })
})

describe('DateCell (E53)', () => {
  it('E53: a due date before the start date shows the error and sends nothing', () => {
    const { store, actions, row } = setup({ startDate: '2026-12-10' })
    render(<DateCell row={row} store={store} column="dueDate" />)
    fireEvent.click(screen.getByRole('button', { name: /Edit due for BRK-12/ }))
    fireEvent.change(screen.getByLabelText('Due date of BRK-12'), { target: { value: '2026-12-01' } })
    expect(actions.showError).toHaveBeenCalledWith("Due date can't be before the start date.")
    expect(actions.updateIssue).not.toHaveBeenCalled()
    expect(actions.stopEdit).toHaveBeenCalled()
  })

  it('E53: a valid due date sends { dueDate }; clearing it sends null', () => {
    const { store, actions, row } = setup({ startDate: '2026-12-10', dueDate: '2026-12-20' })
    render(<DateCell row={row} store={store} column="dueDate" />)
    fireEvent.click(screen.getByRole('button', { name: /Edit due for BRK-12/ }))
    fireEvent.change(screen.getByLabelText('Due date of BRK-12'), { target: { value: '2026-12-25' } })
    expect(actions.updateIssue).toHaveBeenCalledWith('i1', { dueDate: '2026-12-25' }, 'dueDate')
    act(() => store.set({ editing: null }))
    fireEvent.click(screen.getByRole('button', { name: /Edit due for BRK-12/ }))
    fireEvent.change(screen.getByLabelText('Due date of BRK-12'), { target: { value: '' } })
    expect(actions.updateIssue).toHaveBeenLastCalledWith('i1', { dueDate: null }, 'dueDate')
  })

  it('E53: the start date sends { startDate } and checks against the due date', () => {
    const { store, actions, row } = setup({ dueDate: '2026-12-05' })
    render(<DateCell row={row} store={store} column="startDate" />)
    fireEvent.click(screen.getByRole('button', { name: /Edit start for BRK-12/ }))
    fireEvent.change(screen.getByLabelText('Start date of BRK-12'), { target: { value: '2026-12-09' } })
    expect(actions.showError).toHaveBeenCalledWith("Due date can't be before the start date.")
    expect(actions.updateIssue).not.toHaveBeenCalled()
  })

  it('E59: an overdue due date has is-overdue and the hidden text ", overdue"', () => {
    const { store, row } = setup({ dueDate: '2026-12-01' })
    render(<DateCell row={row} store={store} column="dueDate" />)
    const button = screen.getByRole('button', { name: /Edit due/ })
    expect(button).toHaveClass('is-overdue')
    expect(screen.getByText(', overdue')).toHaveClass('visually-hidden')
  })

  it('E59: a non-overdue or empty date has no overdue text; empty reads "none"', () => {
    const { store, row } = setup()
    render(<DateCell row={row} store={store} column="dueDate" />)
    expect(screen.getByRole('button', { name: 'Edit due for BRK-12, currently none' })).not.toHaveClass('is-overdue')
    expect(screen.queryByText(', overdue')).toBeNull()
  })
})

describe('EstimateCell (E54)', () => {
  it.each(['2.5', '-1', '10000'])('E54: %s shows the error, keeps the editor open, sends nothing', async (value) => {
    const { store, actions, row } = setup({ estimate: 3 })
    render(<EstimateCell row={row} store={store} />)
    await user().click(screen.getByRole('button', { name: /Edit estimate/ }))
    const input = await screen.findByLabelText('Estimate of BRK-12')
    await user().clear(input)
    await user().type(input, `${value}{Enter}`)
    expect(actions.showError).toHaveBeenCalledWith('Estimate must be a whole number from 0 to 9999')
    expect(actions.updateIssue).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Estimate of BRK-12')).toBeInTheDocument()
  })

  it('E54: empty sends { estimate: null } and 5 sends { estimate: 5 }', async () => {
    const { store, actions, row } = setup({ estimate: 3 })
    render(<EstimateCell row={row} store={store} />)
    await user().click(screen.getByRole('button', { name: /Edit estimate/ }))
    const input = await screen.findByLabelText('Estimate of BRK-12')
    await user().clear(input)
    await user().type(input, '{Enter}')
    expect(actions.updateIssue).toHaveBeenCalledWith('i1', { estimate: null }, 'estimate')
    act(() => store.set({ editing: null }))
    await user().click(screen.getByRole('button', { name: /Edit estimate/ }))
    const again = await screen.findByLabelText('Estimate of BRK-12')
    await user().clear(again)
    await user().type(again, '5{Enter}')
    expect(actions.updateIssue).toHaveBeenLastCalledWith('i1', { estimate: 5 }, 'estimate')
  })

  it('E54: an unchanged estimate sends nothing', async () => {
    const { store, actions, row } = setup({ estimate: 3 })
    render(<EstimateCell row={row} store={store} />)
    await user().click(screen.getByRole('button', { name: /Edit estimate/ }))
    await user().type(await screen.findByLabelText('Estimate of BRK-12'), '{Enter}')
    expect(actions.updateIssue).not.toHaveBeenCalled()
  })

  it('E59: a parent with an estimate sum shows "Σ n" outside the button', () => {
    const parent = makeIssue({ id: 'p', number: 1, typeId: 't-story', estimate: 2 })
    const kid1 = makeIssue({ id: 'k1', number: 2, typeId: 't-sub', parentId: 'p', estimate: 3 })
    const kid2 = makeIssue({ id: 'k2', number: 3, typeId: 't-sub', parentId: 'p', estimate: 4 })
    const { store, rows } = makeStore([parent, kid1, kid2])
    render(<EstimateCell row={issueRow(rows, 'p')} store={store} />)
    const rollup = screen.getByText(/Σ/)
    expect(rollup).toHaveTextContent('Σ child issues total 7')
    expect(rollup.closest('button')).toBeNull()
    expect(screen.getByRole('button', { name: /Edit estimate for BRK-1, currently 2/ })).toBeInTheDocument()
  })
})

describe('LabelsCell (E55)', () => {
  it('E55: a changed list sends { labels }; an unchanged one sends nothing', async () => {
    const { store, actions, row } = setup({ labels: ['a'] })
    render(<LabelsCell row={row} store={store} />)
    await user().click(screen.getByRole('button', { name: 'Edit labels for BRK-12, currently a' }))
    fireEvent.change(screen.getByLabelText('Labels of BRK-12'), { target: { value: 'a, B' } })
    expect(actions.updateIssue).toHaveBeenCalledWith('i1', { labels: ['a', 'B'] }, 'labels')
    act(() => store.set({ editing: null }))
    await user().click(screen.getByRole('button', { name: /Edit labels/ }))
    actions.updateIssue.mockClear()
    fireEvent.change(screen.getByLabelText('Labels of BRK-12'), { target: { value: 'A' } })
    expect(actions.updateIssue).not.toHaveBeenCalled()
  })

  it('shows the labels joined with a comma, full text in title, and a dash when empty', () => {
    const { store, row } = setup({ labels: ['x', 'y'] })
    const { unmount } = render(<LabelsCell row={row} store={store} />)
    expect(screen.getByRole('button')).toHaveAttribute('title', 'x, y')
    expect(screen.getByText('x, y')).toBeInTheDocument()
    unmount()
    const empty = setup()
    render(<LabelsCell row={empty.row} store={empty.store} />)
    expect(screen.getByRole('button', { name: /currently none/ })).toBeInTheDocument()
  })
})

describe('read-only cells (E59)', () => {
  it('KeyCell and TypeCell', () => {
    const { store, row } = setup({ typeId: 'nope' })
    render(
      <>
        <KeyCell row={row} store={store} />
        <TypeCell row={row} store={store} />
      </>,
    )
    expect(screen.getByText('BRK-12')).toBeInTheDocument()
    expect(screen.getByText('Unknown type')).toBeInTheDocument()
  })

  it('E59: progress shows "3/8" with aria-valuetext; a leaf has no progressbar', () => {
    const parent = makeIssue({ id: 'p', number: 1, typeId: 't-story' })
    const kids = Array.from({ length: 8 }, (_, i) =>
      makeIssue({ id: `k${i}`, number: 10 + i, typeId: 't-sub', parentId: 'p', ...(i < 3 ? { statusId: 'st-done', statusCategory: 'done' } : { statusId: 'st-todo', statusCategory: 'todo' }) }),
    )
    const { store, rows } = makeStore([parent, ...kids])
    const { unmount } = render(<ProgressCell row={issueRow(rows, 'p')} store={store} />)
    expect(screen.getByText('3/8')).toBeInTheDocument()
    const bar = screen.getByRole('progressbar', { name: 'Progress of BRK-1' })
    expect(bar).toHaveAttribute('aria-valuetext', '3 of 8 done')
    expect(bar).toHaveAttribute('aria-valuenow', '3')
    expect(bar).toHaveAttribute('aria-valuemax', '8')
    expect(bar).toHaveAttribute('aria-valuemin', '0')
    unmount()
    render(<ProgressCell row={issueRow(rows, 'k0')} store={store} />)
    expect(screen.queryByRole('progressbar')).toBeNull()
  })

  it('TimestampCell shows a date', () => {
    const { store, row } = setup()
    render(<TimestampCell row={row} store={store} column="createdAt" />)
    expect(screen.getByText(/2026/)).toBeInTheDocument()
  })
})

describe('SelectCell and SelectAllHeader', () => {
  it('toggles selection and reflects the store', async () => {
    const { store, actions, row } = setup()
    render(<SelectCell row={row} store={store} />)
    const box = screen.getByRole('checkbox', { name: 'Select BRK-12' })
    expect(box).not.toBeChecked()
    await user().click(box)
    expect(actions.toggleSelected).toHaveBeenCalledWith('i1')
    act(() => store.set({ selectedIds: new Set(['i1']) }))
    expect(box).toBeChecked()
  })

  it('select-all header: checked for all, indeterminate for some, and toggles', async () => {
    const { store, actions } = setup()
    render(<SelectAllHeader store={store} />)
    const box = screen.getByRole('checkbox', { name: 'Select all shown issues' }) as HTMLInputElement
    act(() => store.set({ selectAll: 'some' }))
    expect(box.indeterminate).toBe(true)
    expect(box).not.toBeChecked()
    act(() => store.set({ selectAll: 'all' }))
    expect(box).toBeChecked()
    expect(box.indeterminate).toBe(false)
    await user().click(box)
    expect(actions.toggleSelectAll).toHaveBeenCalled()
  })
})
