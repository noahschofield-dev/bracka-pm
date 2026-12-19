import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '../features/workflows/api'
import { otherWorkflow, workflow } from '../test/fixtures'
import WorkflowsPage from './WorkflowsPage'

vi.mock('../features/workflows/api')

function renderPage() {
  return render(
    <MemoryRouter>
      <WorkflowsPage />
    </MemoryRouter>,
  )
}
const row = (name: string) => screen.getByRole('row', { name: new RegExp(name) })
const announced = () => screen.getAllByRole('status').map((el) => el.textContent).join('|')

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(api.listWorkflows).mockResolvedValue([workflow, otherWorkflow])
})

describe('WorkflowsPage', () => {
  it('shows the title, a Default badge, links to each editor, the statuses in order and the project counts', async () => {
    renderPage()
    expect(screen.getByText('Loading…')).toBeInTheDocument()
    expect(await screen.findByRole('heading', { level: 1, name: 'Workflows' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Default' })).toHaveAttribute('href', '/settings/workflows/wf-1')
    expect(screen.getByRole('link', { name: 'Publishing' })).toHaveAttribute('href', '/settings/workflows/wf-2')
    const badge = within(row('Default')).getAllByText('Default')
    expect(badge.length).toBeGreaterThan(0)
    const statuses = within(screen.getByRole('list', { name: 'Statuses of Publishing' })).getAllByRole('listitem')
    expect(statuses.map((li) => li.textContent)).toEqual(['Draft', 'In review', 'Published'])
    expect(within(row('Default')).getByText('2 projects')).toBeInTheDocument()
    expect(within(row('Publishing')).getByText('0 projects')).toBeInTheDocument()
  })

  it('the default has no Delete button, others do; every button is named after its workflow', async () => {
    renderPage()
    await screen.findByRole('heading', { name: 'Workflows' })
    expect(screen.getByRole('button', { name: 'Rename Default' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete Default' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Rename Publishing' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete Publishing' })).toBeInTheDocument()
  })

  it('E47: creating a workflow focuses the name, saves, announces it and reloads the list', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('heading', { name: 'Workflows' })
    const created = { ...otherWorkflow, id: 'wf-3', name: 'Support' }
    vi.mocked(api.createWorkflow).mockResolvedValue(created)
    vi.mocked(api.listWorkflows).mockResolvedValue([workflow, otherWorkflow, created])
    await user.click(screen.getByRole('button', { name: 'Create workflow' }))
    const dialog = await screen.findByRole('dialog', { name: 'Create workflow' })
    await waitFor(() => expect(within(dialog).getByLabelText('Name')).toHaveFocus())
    await user.type(within(dialog).getByLabelText('Name'), 'Support')
    await user.click(within(dialog).getByRole('button', { name: 'Create workflow' }))
    expect(api.createWorkflow).toHaveBeenCalledWith({ name: 'Support', copyFromId: 'wf-1' })
    expect(await screen.findByRole('link', { name: 'Support' })).toBeInTheDocument()
    expect(announced()).toContain('Support created.')
  })

  it('E47: renaming announces it', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('heading', { name: 'Workflows' })
    vi.mocked(api.renameWorkflow).mockResolvedValue({ ...otherWorkflow, name: 'Press' })
    vi.mocked(api.listWorkflows).mockResolvedValue([workflow, { ...otherWorkflow, name: 'Press' }])
    await user.click(screen.getByRole('button', { name: 'Rename Publishing' }))
    const dialog = await screen.findByRole('dialog', { name: 'Rename workflow' })
    await user.clear(within(dialog).getByLabelText('Name'))
    await user.type(within(dialog).getByLabelText('Name'), 'Press')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(api.renameWorkflow).toHaveBeenCalledWith('wf-2', 'Press')
    expect(await screen.findByRole('link', { name: 'Press' })).toBeInTheDocument()
    expect(announced()).toContain('Press renamed.')
  })

  it('E47: deleting asks first, removes the row and announces it', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('heading', { name: 'Workflows' })
    vi.mocked(api.deleteWorkflow).mockResolvedValue()
    await user.click(screen.getByRole('button', { name: 'Delete Publishing' }))
    const dialog = await screen.findByRole('dialog', { name: 'Delete "Publishing"?' })
    expect(api.deleteWorkflow).not.toHaveBeenCalled()
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(api.deleteWorkflow).toHaveBeenCalledWith('wf-2')
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Publishing' })).not.toBeInTheDocument())
    expect(announced()).toContain('Publishing deleted.')
  })

  it('S1: the delete dialog of a workflow in use says so instead of claiming no project uses it', async () => {
    const user = userEvent.setup()
    vi.mocked(api.listWorkflows).mockResolvedValue([workflow, { ...otherWorkflow, projectCount: 1 }])
    renderPage()
    await screen.findByRole('heading', { name: 'Workflows' })
    await user.click(screen.getByRole('button', { name: 'Delete Publishing' }))
    const dialog = await screen.findByRole('dialog', { name: 'Delete "Publishing"?' })
    expect(within(dialog).getByText(/It is used by 1 project, so it can't be deleted yet/)).toBeInTheDocument()
    expect(within(dialog).queryByText(/because no project uses this workflow/)).not.toBeInTheDocument()
  })

  it('E7: a refused delete shows the server message and keeps the row', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('heading', { name: 'Workflows' })
    vi.mocked(api.deleteWorkflow).mockRejectedValue(new Error(`Can't delete "Publishing": it's used by Operations. Switch them to another workflow first.`))
    await user.click(screen.getByRole('button', { name: 'Delete Publishing' }))
    const dialog = await screen.findByRole('dialog', { name: 'Delete "Publishing"?' })
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(`Can't delete "Publishing": it's used by Operations.`)
    expect(screen.getByRole('link', { name: 'Publishing' })).toBeInTheDocument()
  })

  it('E40: HTML in a workflow or status name is shown as text', async () => {
    const evil = { ...otherWorkflow, name: '<b>x</b>', statuses: [{ ...otherWorkflow.statuses[0], name: '<img src=x onerror=alert(1)>' }] }
    vi.mocked(api.listWorkflows).mockResolvedValue([workflow, evil])
    const { container } = renderPage()
    expect(await screen.findByRole('link', { name: '<b>x</b>' })).toBeInTheDocument()
    expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument()
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('b')).toBeNull()
  })

  it('E41: a load failure shows the reason and Try again recovers; Create stays disabled meanwhile', async () => {
    const user = userEvent.setup()
    vi.mocked(api.listWorkflows).mockRejectedValueOnce(new Error('Server is down'))
    renderPage()
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the workflows: Server is down')
    expect(screen.getByRole('button', { name: 'Create workflow' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('link', { name: 'Default' })).toBeInTheDocument()
  })
})
