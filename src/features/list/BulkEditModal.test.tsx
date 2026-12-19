import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fireEvent } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../lib/api'
import { ada, makeIssue, users, workflow } from '../../test/fixtures'
import BulkEditModal from './BulkEditModal'

vi.mock('../issues/fields', async () => await import('../../test/fakeFields'))

const a = makeIssue({ id: 'a', labels: ['Front'] })
const b = makeIssue({ id: 'b', labels: ['Back'] })

function setup(props: Partial<React.ComponentProps<typeof BulkEditModal>> = {}) {
  const onApply = vi.fn(async () => {})
  const onClose = vi.fn()
  render(
    <BulkEditModal open ids={['a', 'b']} issues={[a, b]} workflows={[workflow]} users={users} labels={['Back', 'Front']} onClose={onClose} onApply={onApply} {...props} />,
  )
  return { onApply, onClose }
}
const apply = () => screen.getByRole('button', { name: /^Appl(y|ying)/ })

describe('BulkEditModal', () => {
  it('E71: titled with the count; Apply is disabled with nothing chosen', () => {
    setup()
    expect(screen.getByRole('dialog', { name: 'Edit 2 issues' })).toBeInTheDocument()
    expect(apply()).toHaveTextContent('Apply to 2 issues')
    expect(apply()).toBeDisabled()
  })

  it('uses the singular for one issue', () => {
    setup({ ids: ['a'] })
    expect(screen.getByRole('dialog', { name: 'Edit 1 issue' })).toBeInTheDocument()
    expect(apply()).toHaveTextContent('Apply to 1 issue')
  })

  it('E71: controls stay disabled until their checkbox is ticked', () => {
    setup()
    expect(screen.getByLabelText('Status')).toBeDisabled()
    expect(screen.getByLabelText('Assignee')).toBeDisabled()
    expect(screen.getByLabelText('Priority')).toBeDisabled()
  })

  it('E71: ticking Change status and choosing Done sends { ids, status } only', async () => {
    const { onApply } = setup()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Change status' }))
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'Done')
    await userEvent.click(apply())
    expect(onApply).toHaveBeenCalledWith({ ids: ['a', 'b'], statusId: 'st-done' })
  })

  it('E71: ticking Change assignee and leaving it empty sends assigneeId null', async () => {
    const { onApply } = setup()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Change assignee' }))
    await userEvent.click(apply())
    expect(onApply).toHaveBeenCalledWith({ ids: ['a', 'b'], assigneeId: null })
  })

  it('choosing an assignee and a priority sends both, nothing else', async () => {
    const { onApply } = setup()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Change assignee' }))
    await userEvent.selectOptions(screen.getByLabelText('Assignee'), ada.name)
    await userEvent.click(screen.getByRole('checkbox', { name: 'Change priority' }))
    await userEvent.selectOptions(screen.getByLabelText('Priority'), 'Highest')
    await userEvent.click(apply())
    expect(onApply).toHaveBeenCalledWith({ ids: ['a', 'b'], assigneeId: ada.id, priority: 'highest' })
  })

  it('adds and removes labels', async () => {
    const { onApply } = setup()
    fireEvent.change(screen.getByLabelText('Add labels'), { target: { value: 'New, Other' } })
    fireEvent.change(screen.getByLabelText('Remove labels'), { target: { value: 'Back' } })
    await userEvent.click(apply())
    expect(onApply).toHaveBeenCalledWith({ ids: ['a', 'b'], addLabels: ['New', 'Other'], removeLabels: ['Back'] })
  })

  it('E71: the same label added and removed shows the error under Remove labels and sends nothing', async () => {
    const { onApply } = setup()
    fireEvent.change(screen.getByLabelText('Add labels'), { target: { value: 'Bug' } })
    fireEvent.change(screen.getByLabelText('Remove labels'), { target: { value: 'bug' } })
    await userEvent.click(apply())
    expect(onApply).not.toHaveBeenCalled()
    expect(screen.getByText("A label can't be added and removed at once")).toBeInTheDocument()
  })

  it('E72: a server 400 with field addLabels shows under Add labels; the dialog stays open', async () => {
    const onApply = vi.fn(async () => { throw new ApiError('BRK-1 would have more than 20 labels.', 400, { field: 'addLabels' }) })
    const { onClose } = setup({ onApply })
    fireEvent.change(screen.getByLabelText('Add labels'), { target: { value: 'x' } })
    await userEvent.click(apply())
    expect(await screen.findByText('BRK-1 would have more than 20 labels.')).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
    expect(apply()).toBeEnabled()
  })

  it('E72: a server 400 with field ids shows in the form alert', async () => {
    const onApply = vi.fn(async () => { throw new ApiError('Some of the selected issues no longer exist. Reload the list and try again.', 400, { field: 'ids' }) })
    setup({ onApply })
    await userEvent.click(screen.getByRole('checkbox', { name: 'Change status' }))
    await userEvent.click(apply())
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Some of the selected issues no longer exist. Reload the list and try again.')
  })

  it('a server error without a field goes to the form alert too', async () => {
    const onApply = vi.fn(async () => { throw new Error('Network down') })
    setup({ onApply })
    await userEvent.click(screen.getByRole('checkbox', { name: 'Change priority' }))
    await userEvent.click(apply())
    expect(await screen.findByRole('alert')).toHaveTextContent('Network down')
  })

  it('shows "Applying…" and disables while saving', async () => {
    let resolve!: () => void
    setup({ onApply: vi.fn(() => new Promise<void>((r) => (resolve = r))) })
    await userEvent.click(screen.getByRole('checkbox', { name: 'Change status' }))
    await userEvent.click(apply())
    expect(screen.getByRole('button', { name: 'Applying…' })).toBeDisabled()
    resolve()
    expect(await screen.findByRole('button', { name: /Apply to 2/ })).toBeInTheDocument()
  })

  it('with users null, Change assignee is disabled and says why', () => {
    setup({ users: null })
    expect(screen.getByRole('checkbox', { name: 'Change assignee' })).toBeDisabled()
    expect(screen.getByText("People couldn't be loaded")).toBeInTheDocument()
  })

  it('Cancel closes without applying', async () => {
    const { onApply, onClose } = setup()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalled()
    expect(onApply).not.toHaveBeenCalled()
  })
})
