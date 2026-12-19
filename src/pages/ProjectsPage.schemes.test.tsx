import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Project } from '../../shared/project.ts'
import * as hierarchyApi from '../features/hierarchy/api'
import * as workflowsApi from '../features/workflows/api'
import * as api from '../features/projects/api'
import { ProjectsContext, type ProjectsState } from '../features/projects/projectsContext'
import { otherProject, otherScheme, project, scheme, workflow } from '../test/fixtures'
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
  vi.mocked(workflowsApi.listWorkflows).mockResolvedValue([workflow])
  vi.mocked(api.getTypeUsage).mockResolvedValue([{ typeId: 't-task', name: 'Task', count: 2 }])
})

describe('ProjectsPage: hierarchy scheme', () => {
  it('E42: active rows have a "Hierarchy" button named after the project; archived ones do not', async () => {
    const user = userEvent.setup()
    renderPage()
    expect(screen.getByRole('button', { name: 'Change the hierarchy scheme of Bracka' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Change the hierarchy scheme of Operations' })).toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: 'Show archived' }))
    expect(within(screen.getByRole('row', { name: /Old stuff/ })).queryByRole('button', { name: /hierarchy scheme/ })).not.toBeInTheDocument()
  })

  it('loads the schemes once and offers them when creating a project', async () => {
    const user = userEvent.setup()
    renderPage()
    await waitFor(() => expect(hierarchyApi.listSchemes).toHaveBeenCalledTimes(1))
    await user.click(screen.getByRole('button', { name: 'Create project' }))
    const field = (await screen.findByLabelText('Hierarchy scheme')) as HTMLSelectElement
    expect(field.value).toBe('sch-1')
    expect(Array.from(field.options).map((o) => o.textContent)).toEqual(['Default scheme', 'Phased scheme'])
  })

  it('a scheme load failure does not block the page; creating shows the hint', async () => {
    const user = userEvent.setup()
    vi.mocked(hierarchyApi.listSchemes).mockRejectedValue(new Error('down'))
    renderPage()
    expect(screen.getByRole('link', { name: 'Bracka' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Create project' }))
    expect(await screen.findByText("Hierarchies couldn't be loaded. The default will be used.")).toBeInTheDocument()
  })

  it('S2: while the schemes load, creating shows "Loading hierarchies…" and then the select', async () => {
    const user = userEvent.setup()
    let resolve!: (s: typeof scheme[]) => void
    vi.mocked(hierarchyApi.listSchemes).mockReturnValue(new Promise((r) => (resolve = r)))
    renderPage()
    await user.click(screen.getByRole('button', { name: 'Create project' }))
    expect(await screen.findByText('Loading hierarchies…')).toBeInTheDocument()
    expect(screen.queryByText(/couldn't be loaded/)).not.toBeInTheDocument()
    resolve([scheme, otherScheme])
    expect(await screen.findByLabelText('Hierarchy scheme')).toBeInTheDocument()
  })

  it('R1: Change scheme with a failed load shows the real error and "Try again", then the select', async () => {
    const user = userEvent.setup()
    vi.mocked(hierarchyApi.listSchemes).mockRejectedValueOnce(new Error('Server unreachable')).mockResolvedValue([scheme, otherScheme])
    renderPage()
    await waitFor(() => expect(hierarchyApi.listSchemes).toHaveBeenCalledTimes(1))
    await user.click(screen.getByRole('button', { name: 'Change the hierarchy scheme of Operations' }))
    const dialog = await screen.findByRole('dialog', { name: 'Hierarchy of Operations' })
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Server unreachable')
    await user.click(within(dialog).getByRole('button', { name: 'Try again' }))
    const select = await within(dialog).findByLabelText('Hierarchy scheme')
    expect(hierarchyApi.listSchemes).toHaveBeenCalledTimes(2)
    expect(within(dialog).queryByText('Server unreachable')).not.toBeInTheDocument()
    await user.selectOptions(select, 'sch-2')
    expect(await within(dialog).findByLabelText('Task (2 issues)')).toHaveValue('t2-task')
  })

  it('R1: Change scheme while the schemes load shows a loading status, not a failure', async () => {
    const user = userEvent.setup()
    vi.mocked(hierarchyApi.listSchemes).mockReturnValue(new Promise(() => {}))
    renderPage()
    await user.click(screen.getByRole('button', { name: 'Change the hierarchy scheme of Operations' }))
    const dialog = await screen.findByRole('dialog', { name: 'Hierarchy of Operations' })
    expect(within(dialog).getByText('Loading the hierarchy schemes…')).toBeInTheDocument()
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument()
  })

  it('R2: after opening and closing Create project, the Hierarchy dialog\'s select is found by its label inside that dialog', async () => {
    const user = userEvent.setup()
    renderPage()
    await waitFor(() => expect(hierarchyApi.listSchemes).toHaveBeenCalled())
    await user.click(screen.getByRole('button', { name: 'Create project' }))
    const create = await screen.findByRole('dialog', { name: /Create project|New project/ })
    const createSelect = within(create).getByLabelText('Hierarchy scheme')
    await user.click(within(create).getByRole('button', { name: 'Cancel' }))
    await user.click(screen.getByRole('button', { name: 'Change the hierarchy scheme of Operations' }))
    const dialog = await screen.findByRole('dialog', { name: 'Hierarchy of Operations' })
    const select = within(dialog).getByLabelText('Hierarchy scheme')
    expect(select).not.toBe(createSelect)
    expect(select.id).not.toBe(createSelect.id)
    await user.click(within(dialog).getByText('Hierarchy scheme'))
    expect(select).toHaveFocus()
  })

  it('R2: the reverse order: Hierarchy first, then Create project keeps its own label', async () => {
    const user = userEvent.setup()
    renderPage()
    await waitFor(() => expect(hierarchyApi.listSchemes).toHaveBeenCalled())
    await user.click(screen.getByRole('button', { name: 'Change the hierarchy scheme of Operations' }))
    const dialog = await screen.findByRole('dialog', { name: 'Hierarchy of Operations' })
    await within(dialog).findByLabelText('Hierarchy scheme')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await user.click(screen.getByRole('button', { name: 'Create project' }))
    const create = await screen.findByRole('dialog', { name: /Create project|New project/ })
    const select = within(create).getByLabelText('Hierarchy scheme')
    await user.click(within(create).getByText('Hierarchy scheme'))
    expect(select).toHaveFocus()
  })

  it('S1: reopening Change scheme on the same row starts clean: no earlier scheme or choices', async () => {
    const user = userEvent.setup()
    renderPage()
    await waitFor(() => expect(hierarchyApi.listSchemes).toHaveBeenCalled())
    const open = () => user.click(screen.getByRole('button', { name: 'Change the hierarchy scheme of Operations' }))
    await open()
    let dialog = await screen.findByRole('dialog', { name: 'Hierarchy of Operations' })
    await waitFor(() => expect(api.getTypeUsage).toHaveBeenCalled())
    await user.selectOptions(within(dialog).getByLabelText('Hierarchy scheme'), 'sch-2')
    await user.selectOptions(await within(dialog).findByLabelText('Task (2 issues)'), 't2-phase')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await open()
    dialog = await screen.findByRole('dialog', { name: 'Hierarchy of Operations' })
    expect(within(dialog).getByLabelText('Hierarchy scheme')).toHaveValue('sch-1')
    expect(within(dialog).queryByLabelText('Task (2 issues)')).not.toBeInTheDocument()
    await user.selectOptions(within(dialog).getByLabelText('Hierarchy scheme'), 'sch-2')
    expect(await within(dialog).findByLabelText('Task (2 issues)')).toHaveValue('t2-task')
  })

  it('changing the scheme opens the dialog, saves, announces "<project> now uses <scheme>." and closes', async () => {
    const user = userEvent.setup()
    const updated = { ...otherProject, schemeId: 'sch-2' }
    vi.mocked(api.switchScheme).mockResolvedValue(updated)
    const state = renderPage()
    await waitFor(() => expect(hierarchyApi.listSchemes).toHaveBeenCalled())
    await user.click(screen.getByRole('button', { name: 'Change the hierarchy scheme of Operations' }))
    const dialog = await screen.findByRole('dialog', { name: 'Hierarchy of Operations' })
    await waitFor(() => expect(api.getTypeUsage).toHaveBeenCalledWith('p-ops'))
    await user.selectOptions(within(dialog).getByLabelText('Hierarchy scheme'), 'sch-2')
    await user.click(within(dialog).getByRole('button', { name: 'Change scheme' }))
    await waitFor(() => expect(state.upsertProject).toHaveBeenCalledWith(updated))
    expect(api.switchScheme).toHaveBeenCalledWith('p-ops', { schemeId: 'sch-2', typeMap: { 't-task': 't2-task' } })
    expect(await screen.findByText('Operations now uses Phased scheme.')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Hierarchy of Operations' })).not.toBeInTheDocument())
    // The used-by counts changed, so the schemes are loaded again.
    await waitFor(() => expect(hierarchyApi.listSchemes).toHaveBeenCalledTimes(2))
  })
})
