import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { makeIssue, otherWorkflow, strictWorkflow, users, workflow } from '../../test/fixtures'
import type { BulkIssueUpdate } from '../../../shared/issue.ts'
import BulkEditModal from './BulkEditModal'

vi.mock('../issues/fields', async () => await import('../../test/fakeFields'))

const home = makeIssue({ id: 'a' })
const foreign = makeIssue({ id: 'b', statusId: 'st2-review', statusCategory: 'in_progress' })
const foreign2 = makeIssue({ id: 'c', statusId: 'st2-published', statusCategory: 'done' })

function setup(props: Partial<React.ComponentProps<typeof BulkEditModal>> = {}) {
  const onApply = vi.fn<(input: BulkIssueUpdate) => Promise<void>>(async () => {})
  render(
    <BulkEditModal
      open
      ids={['a', 'b']}
      issues={[home, foreign, foreign2]}
      workflows={[workflow, otherWorkflow]}
      users={users}
      labels={[]}
      onClose={vi.fn()}
      onApply={onApply}
      {...props}
    />,
  )
  return { onApply }
}

describe('BulkEditModal with several workflows', () => {
  it('E43: items on different workflows -> "Change status" is disabled with the hint, and the other fields still work', async () => {
    const user = userEvent.setup()
    const { onApply } = setup()
    expect(screen.getByRole('checkbox', { name: 'Change status' })).toBeDisabled()
    expect(screen.getByText("The selected items use different workflows, so their status can't be changed together.")).toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: 'Change priority' }))
    await user.selectOptions(screen.getByLabelText('Priority'), 'Highest')
    await user.click(screen.getByRole('button', { name: /^Apply/ }))
    expect(onApply).toHaveBeenCalledWith({ ids: ['a', 'b'], priority: 'highest' })
    expect(onApply.mock.calls[0][0]).not.toHaveProperty('statusId')
  })

  it('E43: items sharing a foreign workflow get that workflow\'s statuses, starting at its first To do status', async () => {
    const user = userEvent.setup()
    const { onApply } = setup({ ids: ['b', 'c'] })
    const checkbox = screen.getByRole('checkbox', { name: 'Change status' })
    expect(checkbox).toBeEnabled()
    await user.click(checkbox)
    const select = screen.getByLabelText('Status') as HTMLSelectElement
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Draft', 'In review', 'Published'])
    expect(select.value).toBe('st2-draft')
    await user.selectOptions(select, 'Published')
    await user.click(screen.getByRole('button', { name: /^Apply/ }))
    expect(onApply).toHaveBeenCalledWith({ ids: ['b', 'c'], statusId: 'st2-published' })
  })

  it('E41: workflows not loaded -> Change status is disabled with "Statuses couldn\'t be loaded."', () => {
    setup({ workflows: null })
    expect(screen.getByRole('checkbox', { name: 'Change status' })).toBeDisabled()
    expect(screen.getByText("Statuses couldn't be loaded.")).toBeInTheDocument()
  })

  it('S2: workflows still loading -> "Loading statuses…" instead of the failure message', () => {
    setup({ workflows: null, workflowsLoading: true })
    expect(screen.getByRole('checkbox', { name: 'Change status' })).toBeDisabled()
    expect(screen.getByText('Loading statuses…')).toBeInTheDocument()
    expect(screen.queryByText("Statuses couldn't be loaded.")).not.toBeInTheDocument()
  })
})

describe('BulkEditModal with transitions (E27)', () => {
  const todo = makeIssue({ id: 't1' })
  const todo2 = makeIssue({ id: 't2' })
  const progress = makeIssue({ id: 'p1', statusId: 'st-progress', statusCategory: 'in_progress' })
  const done = makeIssue({ id: 'd1', statusId: 'st-done', statusCategory: 'done' })
  const hint = 'Only statuses that every selected item can move to are listed.'
  const none = 'The workflow has no status that every selected item can move to.'
  const statusSelect = () => screen.getByLabelText('Status') as HTMLSelectElement
  const optionNames = () => within(statusSelect()).getAllByRole('option').map((o) => o.textContent)

  function strict(props: Partial<React.ComponentProps<typeof BulkEditModal>> = {}) {
    return setup({ issues: [todo, todo2, progress, done], workflows: [strictWorkflow], ...props })
  }

  it('E27: only the targets every selected item can move to are listed, with the hint', async () => {
    const user = userEvent.setup()
    const { onApply } = strict({ ids: ['t1', 't2'] })
    expect(screen.getByText(hint)).toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: 'Change status' }))
    // To do -> In progress is listed, and staying in To do is allowed.
    expect(optionNames()).toEqual(['To do', 'In progress'])
    expect(statusSelect().value).toBe('st-todo')
    await user.selectOptions(statusSelect(), 'In progress')
    await user.click(screen.getByRole('button', { name: /^Apply/ }))
    expect(onApply).toHaveBeenCalledWith({ ids: ['t1', 't2'], statusId: 'st-progress' })
  })

  it('E27: items in different statuses -> the intersection of their targets', async () => {
    const user = userEvent.setup()
    strict({ ids: ['t1', 'p1'] })
    await user.click(screen.getByRole('checkbox', { name: 'Change status' }))
    // To do can reach To do and In progress; In progress can reach all three. Both reach To do and In progress.
    expect(optionNames()).toEqual(['To do', 'In progress'])
    expect(screen.getByText(hint)).toBeInTheDocument()
  })

  it('E27: the default is the first To do status among the options, else the first option', async () => {
    const user = userEvent.setup()
    strict({ ids: ['p1'] })
    await user.click(screen.getByRole('checkbox', { name: 'Change status' }))
    expect(statusSelect().value).toBe('st-todo')
    cleanup()
    // From Done in a list that only allows Done -> In progress, there is no To do option.
    const w = { ...strictWorkflow, transitions: [{ fromId: 'st-done', toId: 'st-progress' }] }
    setup({ issues: [done], ids: ['d1'], workflows: [w] })
    await user.click(screen.getByRole('checkbox', { name: 'Change status' }))
    expect(optionNames()).toEqual(['In progress', 'Done'])
    expect(statusSelect().value).toBe('st-progress')
  })

  it('E27: no common target -> "Change status" is disabled with the message, and the other fields still work', async () => {
    const user = userEvent.setup()
    // Done has no way out except staying; To do cannot reach Done, so only an empty intersection remains.
    const { onApply } = strict({ ids: ['t1', 'd1'] })
    expect(screen.getByRole('checkbox', { name: 'Change status' })).toBeDisabled()
    expect(screen.getByText(none)).toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: 'Change priority' }))
    await user.selectOptions(screen.getByLabelText('Priority'), 'Highest')
    await user.click(screen.getByRole('button', { name: /^Apply/ }))
    expect(onApply).toHaveBeenCalledWith({ ids: ['t1', 'd1'], priority: 'highest' })
    expect(onApply.mock.calls[0][0]).not.toHaveProperty('statusId')
  })

  it('E27: with the rule off every status is listed and no hint shows', async () => {
    const user = userEvent.setup()
    setup({ issues: [todo, progress], ids: ['t1', 'p1'], workflows: [workflow] })
    await user.click(screen.getByRole('checkbox', { name: 'Change status' }))
    expect(optionNames()).toEqual(['To do', 'In progress', 'Done'])
    expect(screen.queryByText(hint)).not.toBeInTheDocument()
    expect(screen.queryByText(none)).not.toBeInTheDocument()
  })

  it('E28: the server refuses -> the dialog stays open with the message', async () => {
    const user = userEvent.setup()
    const message = 'The workflow "Default" doesn\'t allow moving BRK-2 (To do) to "In progress".'
    const onApply = vi.fn(async () => {
      throw Object.assign(new Error(message), { name: 'ApiError', status: 400, field: 'statusId' })
    })
    strict({ ids: ['t1'], onApply })
    await user.click(screen.getByRole('checkbox', { name: 'Change status' }))
    await user.selectOptions(statusSelect(), 'In progress')
    await user.click(screen.getByRole('button', { name: /^Apply/ }))
    expect(await screen.findByText(message)).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })
})
