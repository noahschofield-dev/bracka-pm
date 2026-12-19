import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { StatusUsage } from '../../../shared/workflow.ts'
import { ApiError } from '../../lib/api'
import { otherWorkflow, project, workflow } from '../../test/fixtures'
import * as api from './api'
import ChangeWorkflowModal from './ChangeWorkflowModal'

vi.mock('./api')

const usage: StatusUsage[] = [
  { statusId: 'st-todo', name: 'To do', category: 'todo', count: 3 },
  { statusId: 'st-progress', name: 'In progress', category: 'in_progress', count: 2 },
  { statusId: 'st-done', name: 'Done', category: 'done', count: 1 },
]
const switched = { ...project, workflowId: 'wf-2' }

function setup(props: Partial<React.ComponentProps<typeof ChangeWorkflowModal>> = {}) {
  const onSaved = vi.fn()
  const onClose = vi.fn()
  render(<ChangeWorkflowModal open project={project} workflows={[workflow, otherWorkflow]} onClose={onClose} onSaved={onSaved} {...props} />)
  return { onSaved, onClose }
}
const button = () => screen.getByRole('button', { name: /^Chang(e workflow|ing)/ })
const picker = () => screen.getByLabelText('Workflow') as HTMLSelectElement
const field = (name: string) => screen.getByLabelText(name) as HTMLSelectElement

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(api.getStatusUsage).mockResolvedValue(usage)
})

describe('ChangeWorkflowModal', () => {
  it('has the project in the title, focuses the select and marks the current workflow', async () => {
    setup()
    expect(screen.getByRole('dialog', { name: 'Workflow of Bracka' })).toBeInTheDocument()
    await waitFor(() => expect(picker()).toHaveFocus())
    expect(Array.from(picker().options).map((o) => o.textContent)).toEqual(['Default (current)', 'Publishing'])
    expect(api.getStatusUsage).toHaveBeenCalledWith('p-brk')
  })

  it('E45: nothing changed -> no mapping and the button is disabled', async () => {
    setup()
    await waitFor(() => expect(api.getStatusUsage).toHaveBeenCalled())
    expect(button()).toBeDisabled()
    expect(screen.queryByLabelText('To do (3 issues)')).not.toBeInTheDocument()
  })

  it('E45: another workflow preselects matches, leaves the rest blank and enables the button once all are chosen', async () => {
    const user = userEvent.setup()
    setup()
    await waitFor(() => expect(api.getStatusUsage).toHaveBeenCalled())
    await user.selectOptions(picker(), 'wf-2')
    // No same-named status in the other workflow: the first status of the category is suggested.
    expect(await screen.findByLabelText('To do (3 issues)')).toHaveValue('st2-draft')
    expect(field('In progress (2 issues)')).toHaveValue('st2-review')
    expect(field('Done (1 issue)')).toHaveValue('st2-published')
    expect(screen.getByText(/Choose a status in Publishing for each status this project uses/)).toBeInTheDocument()
    expect(button()).toBeEnabled()
    await user.selectOptions(field('Done (1 issue)'), '')
    expect(button()).toBeDisabled()
  })

  it('E45: submits the full mapping and reports the project', async () => {
    const user = userEvent.setup()
    const { onSaved } = setup()
    vi.mocked(api.switchWorkflow).mockResolvedValue(switched)
    await user.selectOptions(picker(), 'wf-2')
    await screen.findByLabelText('To do (3 issues)')
    await user.selectOptions(field('Done (1 issue)'), 'st2-review')
    await user.click(button())
    expect(api.switchWorkflow).toHaveBeenCalledWith('p-brk', {
      workflowId: 'wf-2',
      statusMap: { 'st-todo': 'st2-draft', 'st-progress': 'st2-review', 'st-done': 'st2-review' },
    })
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(switched))
  })

  it('E45: a project without items shows no mapping and sends only the workflow', async () => {
    vi.mocked(api.getStatusUsage).mockResolvedValue([])
    const user = userEvent.setup()
    setup()
    await waitFor(() => expect(api.getStatusUsage).toHaveBeenCalled())
    await user.selectOptions(picker(), 'wf-2')
    expect(screen.queryByText(/for each status this project uses/)).not.toBeInTheDocument()
    vi.mocked(api.switchWorkflow).mockResolvedValue(switched)
    await user.click(button())
    expect(api.switchWorkflow).toHaveBeenCalledWith('p-brk', { workflowId: 'wf-2' })
  })

  it('E45: a refusal keeps the choices and shows the message', async () => {
    const user = userEvent.setup()
    const { onSaved } = setup()
    vi.mocked(api.switchWorkflow).mockRejectedValue(new ApiError('Something went wrong in the workflow.', 400))
    await user.selectOptions(picker(), 'wf-2')
    await screen.findByLabelText('To do (3 issues)')
    await user.selectOptions(field('To do (3 issues)'), 'st2-published')
    await user.click(button())
    expect(await screen.findByText('Something went wrong in the workflow.')).toBeInTheDocument()
    expect(field('To do (3 issues)')).toHaveValue('st2-published')
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('E45: a refusal with conflicts shows them in the alert', async () => {
    const user = userEvent.setup()
    setup()
    vi.mocked(api.switchWorkflow).mockRejectedValue(
      new ApiError('Some items block it.', 400, { conflicts: { count: 1, issues: [{ id: 'i', key: 'BRK-9', number: 9, title: 'Blocker' }] } }),
    )
    await user.selectOptions(picker(), 'wf-2')
    await screen.findByLabelText('To do (3 issues)')
    await user.click(button())
    expect(await screen.findByText('Some items block it.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Show me \(1\)/ }))
    expect(screen.getByText(/BRK-9/)).toBeInTheDocument()
  })

  it('E45: a refusal on statusMap reloads the usage so the new status can be mapped', async () => {
    const user = userEvent.setup()
    setup()
    vi.mocked(api.switchWorkflow).mockRejectedValue(new ApiError('Choose a status in "Publishing" for Blocked (1 issue).', 400, { field: 'statusMap' }))
    await user.selectOptions(picker(), 'wf-2')
    await screen.findByLabelText('To do (3 issues)')
    vi.mocked(api.getStatusUsage).mockResolvedValue([...usage, { statusId: 'st-blocked', name: 'Blocked', category: 'in_progress', count: 1 }])
    await user.click(button())
    expect(await screen.findByLabelText('Blocked (1 issue)')).toBeInTheDocument()
    expect(screen.getByText('Choose a status in "Publishing" for Blocked (1 issue).')).toBeInTheDocument()
  })

  it('E45: a double click sends one request', async () => {
    const user = userEvent.setup()
    setup()
    let resolve: (p: typeof switched) => void = () => {}
    vi.mocked(api.switchWorkflow).mockReturnValue(new Promise((r) => (resolve = r)))
    await user.selectOptions(picker(), 'wf-2')
    await screen.findByLabelText('To do (3 issues)')
    const btn = button()
    await user.dblClick(btn)
    expect(api.switchWorkflow).toHaveBeenCalledTimes(1)
    resolve(switched)
  })

  it('E41: workflows not loaded -> the message and a Try again', async () => {
    const onRetryWorkflows = vi.fn()
    const user = userEvent.setup()
    setup({ workflows: null, workflowsError: 'Network down', onRetryWorkflows })
    expect(screen.getByRole('alert')).toHaveTextContent('Network down')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(onRetryWorkflows).toHaveBeenCalled()
    expect(button()).toBeDisabled()
  })

  it('E41: workflows still loading -> a loading message', () => {
    setup({ workflows: null, workflowsLoading: true })
    expect(screen.getByText('Loading the workflows…')).toBeInTheDocument()
  })

  it('E41: the usage failing shows the error with Try again', async () => {
    vi.mocked(api.getStatusUsage).mockRejectedValueOnce(new Error('Usage unavailable')).mockResolvedValue(usage)
    const user = userEvent.setup()
    setup()
    expect(await screen.findByRole('alert')).toHaveTextContent('Usage unavailable')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(api.getStatusUsage).toHaveBeenCalledTimes(2))
  })
})
