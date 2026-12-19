import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Project } from '../../shared/project.ts'
import * as hierarchyApi from '../features/hierarchy/api'
import * as workflowsApi from '../features/workflows/api'
import * as api from '../features/projects/api'
import { ProjectsContext, type ProjectsState } from '../features/projects/projectsContext'
import { otherProject, otherScheme, otherWorkflow, project, scheme, workflow } from '../test/fixtures'
import ProjectsPage from './ProjectsPage'

vi.mock('../features/projects/api')
vi.mock('../features/hierarchy/api')
vi.mock('../features/workflows/api')

const archived: Project = { ...otherProject, id: 'p-old', key: 'OLD', name: 'Old stuff', archivedAt: '2026-12-10T10:00:00.000Z' }

function renderPage() {
  const value: ProjectsState = {
    projects: [project, otherProject, archived],
    loading: false,
    error: null,
    reload: vi.fn(async () => {}),
    upsertProject: vi.fn(),
  }
  render(
    <ProjectsContext.Provider value={value}>
      <MemoryRouter>
        <ProjectsPage />
      </MemoryRouter>
    </ProjectsContext.Provider>,
  )
  return value
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(hierarchyApi.listSchemes).mockResolvedValue([scheme, otherScheme])
  vi.mocked(workflowsApi.listWorkflows).mockResolvedValue([workflow, otherWorkflow])
  vi.mocked(api.getStatusUsage).mockResolvedValue([{ statusId: 'st-todo', name: 'To do', category: 'todo', count: 2 }])
})

describe('ProjectsPage: workflow', () => {
  it('active rows have a "Workflow" button named after the project; archived ones do not', async () => {
    const user = userEvent.setup()
    renderPage()
    expect(screen.getByRole('button', { name: 'Change the workflow of Bracka' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Change the workflow of Operations' })).toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: 'Show archived' }))
    expect(within(screen.getByRole('row', { name: /Old stuff/ })).queryByRole('button', { name: /workflow/ })).not.toBeInTheDocument()
  })

  it('loads the workflows once and offers them, with the default preselected, when creating a project', async () => {
    const user = userEvent.setup()
    renderPage()
    await waitFor(() => expect(workflowsApi.listWorkflows).toHaveBeenCalledTimes(1))
    await user.click(screen.getByRole('button', { name: 'Create project' }))
    const field = (await screen.findByLabelText('Workflow')) as HTMLSelectElement
    expect(field.value).toBe('wf-1')
    expect(Array.from(field.options).map((o) => o.textContent)).toEqual(['Default', 'Publishing'])
  })

  it('E41: a workflow load failure does not block the page or the schemes; creating shows the hint', async () => {
    const user = userEvent.setup()
    vi.mocked(workflowsApi.listWorkflows).mockRejectedValue(new Error('down'))
    renderPage()
    expect(screen.getByRole('link', { name: 'Bracka' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Create project' }))
    expect(await screen.findByText("Workflows couldn't be loaded. The default will be used.")).toBeInTheDocument()
    expect(await screen.findByLabelText('Hierarchy scheme')).toBeInTheDocument()
  })

  it('E41: Change workflow after a failed load shows the real error and Try again, then the select', async () => {
    const user = userEvent.setup()
    vi.mocked(workflowsApi.listWorkflows).mockRejectedValueOnce(new Error('Server unreachable')).mockResolvedValue([workflow, otherWorkflow])
    renderPage()
    await waitFor(() => expect(workflowsApi.listWorkflows).toHaveBeenCalledTimes(1))
    await user.click(screen.getByRole('button', { name: 'Change the workflow of Operations' }))
    const dialog = await screen.findByRole('dialog', { name: 'Workflow of Operations' })
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Server unreachable')
    await user.click(within(dialog).getByRole('button', { name: 'Try again' }))
    expect(await within(dialog).findByLabelText('Workflow')).toBeInTheDocument()
  })

  it('E45 and E47: switching saves, announces "<project> now uses <workflow>." and stores the project', async () => {
    const user = userEvent.setup()
    const value = renderPage()
    const switched = { ...otherProject, workflowId: 'wf-2' }
    vi.mocked(api.switchWorkflow).mockResolvedValue(switched)
    await waitFor(() => expect(workflowsApi.listWorkflows).toHaveBeenCalled())
    await user.click(screen.getByRole('button', { name: 'Change the workflow of Operations' }))
    const dialog = await screen.findByRole('dialog', { name: 'Workflow of Operations' })
    await waitFor(() => expect(api.getStatusUsage).toHaveBeenCalledWith('p-ops'))
    await user.selectOptions(within(dialog).getByLabelText('Workflow'), 'wf-2')
    expect(await within(dialog).findByLabelText('To do (2 issues)')).toHaveValue('st2-draft')
    await user.click(within(dialog).getByRole('button', { name: 'Change workflow' }))
    expect(api.switchWorkflow).toHaveBeenCalledWith('p-ops', { workflowId: 'wf-2', statusMap: { 'st-todo': 'st2-draft' } })
    await waitFor(() => expect(value.upsertProject).toHaveBeenCalledWith(switched))
    expect(screen.getAllByRole('status').map((el) => el.textContent).join('|')).toContain('Operations now uses Publishing.')
  })

  it('creating a project sends the chosen workflow', async () => {
    const user = userEvent.setup()
    renderPage()
    vi.mocked(api.createProject).mockResolvedValue({ ...otherProject, id: 'p-new', key: 'NEW', name: 'Newbie', workflowId: 'wf-2' })
    await waitFor(() => expect(workflowsApi.listWorkflows).toHaveBeenCalled())
    await user.click(screen.getByRole('button', { name: 'Create project' }))
    const dialog = await screen.findByRole('dialog', { name: /Create project/ })
    await user.type(within(dialog).getByLabelText('Name'), 'Newbie')
    await user.clear(within(dialog).getByLabelText('Key'))
    await user.type(within(dialog).getByLabelText('Key'), 'NEW')
    await user.selectOptions(await within(dialog).findByLabelText('Workflow'), 'wf-2')
    await user.click(within(dialog).getByRole('button', { name: 'Create project' }))
    await waitFor(() => expect(api.createProject).toHaveBeenCalled())
    expect(vi.mocked(api.createProject).mock.calls[0][0]).toMatchObject({ name: 'Newbie', workflowId: 'wf-2' })
  })
})
