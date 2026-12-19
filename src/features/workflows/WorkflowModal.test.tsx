import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { otherWorkflow, workflow } from '../../test/fixtures'
import * as api from './api'
import WorkflowModal from './WorkflowModal'

vi.mock('./api')

beforeEach(() => vi.resetAllMocks())

function create(props: Partial<React.ComponentProps<typeof WorkflowModal>> = {}) {
  const onSaved = vi.fn()
  const onClose = vi.fn()
  render(<WorkflowModal open mode={{ kind: 'create', workflows: [workflow, otherWorkflow] }} onClose={onClose} onSaved={onSaved} {...props} />)
  return { onSaved, onClose }
}

describe('WorkflowModal', () => {
  it('create: focuses the name and offers a copy of each workflow plus the basic statuses, with the default preselected', async () => {
    create()
    expect(screen.getByRole('dialog', { name: 'Create workflow' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveFocus())
    const source = screen.getByLabelText('Start from') as HTMLSelectElement
    expect(Array.from(source.options).map((o) => o.textContent)).toEqual(['Copy of Default', 'Copy of Publishing', 'Basic (To do, In progress, Done)'])
    expect(source.value).toBe('wf-1')
  })

  it('create from a copy sends copyFromId', async () => {
    const user = userEvent.setup()
    const { onSaved } = create()
    vi.mocked(api.createWorkflow).mockResolvedValue(otherWorkflow)
    await user.type(screen.getByLabelText('Name'), 'Support')
    await user.click(screen.getByRole('button', { name: 'Create workflow' }))
    expect(api.createWorkflow).toHaveBeenCalledWith({ name: 'Support', copyFromId: 'wf-1' })
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(otherWorkflow))
  })

  it('create from the basic statuses sends no copyFromId', async () => {
    const user = userEvent.setup()
    create()
    vi.mocked(api.createWorkflow).mockResolvedValue(otherWorkflow)
    await user.type(screen.getByLabelText('Name'), 'Support')
    await user.selectOptions(screen.getByLabelText('Start from'), 'basic')
    await user.click(screen.getByRole('button', { name: 'Create workflow' }))
    expect(api.createWorkflow).toHaveBeenCalledWith({ name: 'Support' })
  })

  it('a refusal shows its message and keeps the dialog', async () => {
    const user = userEvent.setup()
    const { onSaved } = create()
    vi.mocked(api.createWorkflow).mockRejectedValue(new Error('A workflow named "Support" already exists.'))
    await user.type(screen.getByLabelText('Name'), 'Support')
    await user.click(screen.getByRole('button', { name: 'Create workflow' }))
    expect(await screen.findByText('A workflow named "Support" already exists.')).toBeInTheDocument()
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('rename: prefilled, no "Start from", sends the new name', async () => {
    const user = userEvent.setup()
    const { onSaved } = create({ mode: { kind: 'rename', workflow: otherWorkflow } })
    expect(screen.getByRole('dialog', { name: 'Rename workflow' })).toBeInTheDocument()
    expect(screen.getByLabelText('Name')).toHaveValue('Publishing')
    expect(screen.queryByLabelText('Start from')).not.toBeInTheDocument()
    vi.mocked(api.renameWorkflow).mockResolvedValue({ ...otherWorkflow, name: 'Press' })
    await user.clear(screen.getByLabelText('Name'))
    await user.type(screen.getByLabelText('Name'), 'Press')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(api.renameWorkflow).toHaveBeenCalledWith('wf-2', 'Press')
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
  })

  it('limits the name to 50 characters', () => {
    create()
    expect(screen.getByLabelText('Name')).toHaveAttribute('maxlength', '50')
  })
})
