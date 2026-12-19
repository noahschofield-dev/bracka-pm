import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { makeIssue, otherWorkflow, users, workflow } from '../../test/fixtures'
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
