import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Project } from '../../shared/project.ts'
import * as api from '../features/projects/api'
import { ProjectsContext, type ProjectsState } from '../features/projects/projectsContext'
import { otherProject, project } from '../test/fixtures'
import ProjectsPage from './ProjectsPage'

vi.mock('../features/projects/api')

const archived: Project = {
  ...otherProject,
  id: 'p-old',
  key: 'OLD',
  name: 'Old stuff',
  description: 'Retired work',
  archivedAt: '2026-12-10T10:00:00.000Z',
}

function renderPage(state: Partial<ProjectsState> = {}) {
  const value: ProjectsState = {
    projects: [project, otherProject, archived],
    loading: false,
    error: null,
    reload: vi.fn(async () => {}),
    upsertProject: vi.fn(),
    ...state,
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

beforeEach(() => vi.resetAllMocks())

describe('ProjectsPage', () => {
  it('lists active projects with name link, key and actions; archived ones are hidden at first', () => {
    renderPage()
    expect(screen.getByRole('heading', { name: 'Projects' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Bracka' })).toHaveAttribute('href', '/p/BRK/board')
    expect(screen.getByRole('link', { name: 'Operations' })).toHaveAttribute('href', '/p/OPS/board')
    expect(screen.queryByText('Old stuff')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit Bracka' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Archive Bracka' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Key' })).toBeInTheDocument()
  })

  it('E49: "Show archived" reveals archived projects with the text "Archived" and a Restore button naming the project', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(screen.getByRole('checkbox', { name: 'Show archived' }))
    const rowEl = screen.getByRole('row', { name: /Old stuff/ })
    expect(within(rowEl).getByText('Archived')).toBeInTheDocument()
    expect(within(rowEl).getByRole('button', { name: 'Restore Old stuff' })).toBeInTheDocument()
    expect(within(rowEl).queryByRole('button', { name: /^Edit/ })).not.toBeInTheDocument()
    expect(within(rowEl).queryByRole('button', { name: /^Archive/ })).not.toBeInTheDocument()
  })

  it('shows "No projects yet" when there are none', () => {
    renderPage({ projects: [] })
    expect(screen.getByText('No projects yet. Create one to get started.')).toBeInTheDocument()
  })

  it('shows Loading… with role status', () => {
    renderPage({ loading: true, projects: [] })
    expect(screen.getByText('Loading…')).toHaveAttribute('role', 'status')
  })

  it('E50: a load error shows an alert and Try again reloads', async () => {
    const value = renderPage({ error: 'boom', projects: [] })
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load projects: boom')
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(value.reload).toHaveBeenCalled()
  })

  it('E47: a 100-character name and a 2000-character description render as text, with the full text in a title', () => {
    const long: Project = { ...project, name: `<b>${'n'.repeat(94)}</b>`, description: `<i>${'d'.repeat(1990)}</i>` }
    renderPage({ projects: [long] })
    expect(document.querySelector('b')).toBeNull()
    expect(document.querySelector('i')).toBeNull()
    expect(screen.getByRole('link', { name: long.name })).toHaveAttribute('title', long.name)
    expect(screen.getByText(long.description!)).toHaveAttribute('title', long.description!)
  })

  it('Create project opens the dialog and a saved project goes to the context', async () => {
    const user = userEvent.setup()
    const value = renderPage()
    vi.mocked(api.createProject).mockResolvedValue({ ...otherProject, id: 'p-new', key: 'NEW', name: 'Newest' })
    await user.click(screen.getByRole('button', { name: 'Create project' }))
    const dialog = screen.getByRole('dialog', { name: 'Create project' })
    await user.type(within(dialog).getByLabelText('Name'), 'Newest')
    await user.type(within(dialog).getByLabelText('Key'), 'new')
    await user.click(within(dialog).getByRole('button', { name: 'Create project' }))
    await waitFor(() => expect(value.upsertProject).toHaveBeenCalledWith(expect.objectContaining({ key: 'NEW' })))
    expect(await screen.findByText('Newest created.')).toBeInTheDocument()
  })

  it('Edit opens the dialog with the project\'s values', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(screen.getByRole('button', { name: 'Edit Operations' }))
    const dialog = screen.getByRole('dialog', { name: 'Edit project' })
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Operations')
    expect(within(dialog).getByLabelText('Key')).toHaveValue('OPS')
  })

  it('Archive asks first; Cancel does nothing', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(screen.getByRole('button', { name: 'Archive Operations' }))
    const dialog = screen.getByRole('dialog', { name: 'Archive Operations?' })
    expect(within(dialog).getByText(/will leave the side navigation and become read-only/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(api.archiveProject).not.toHaveBeenCalled()
  })

  it('E43: confirming Archive with a double click sends one request, then announces it', async () => {
    const user = userEvent.setup()
    let resolve!: (p: Project) => void
    vi.mocked(api.archiveProject).mockReturnValue(new Promise((r) => (resolve = r)))
    const value = renderPage()
    await user.click(screen.getByRole('button', { name: 'Archive Operations' }))
    const dialog = screen.getByRole('dialog', { name: 'Archive Operations?' })
    await user.dblClick(within(dialog).getByRole('button', { name: 'Archive' }))
    expect(api.archiveProject).toHaveBeenCalledTimes(1)
    expect(api.archiveProject).toHaveBeenCalledWith('p-ops')
    resolve({ ...otherProject, archivedAt: '2026-12-11T10:00:00.000Z' })
    await waitFor(() => expect(value.upsertProject).toHaveBeenCalled())
    expect(await screen.findByText('Operations archived.')).toBeInTheDocument()
  })

  it('E46: an archive error is shown and the dialog stays open', async () => {
    const user = userEvent.setup()
    vi.mocked(api.archiveProject).mockRejectedValue(new Error('Server says no'))
    renderPage()
    await user.click(screen.getByRole('button', { name: 'Archive Operations' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Archive Operations?' })).getByRole('button', { name: 'Archive' }))
    expect(await screen.findByText('Server says no')).toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'Archive Operations?' })).not.toHaveAttribute('aria-hidden', 'true')
  })

  it('E43: Restore sends one request even when double-clicked', async () => {
    const user = userEvent.setup()
    let resolve!: (p: Project) => void
    vi.mocked(api.restoreProject).mockReturnValue(new Promise((r) => (resolve = r)))
    const value = renderPage()
    await user.click(screen.getByRole('checkbox', { name: 'Show archived' }))
    await user.dblClick(screen.getByRole('button', { name: 'Restore Old stuff' }))
    expect(api.restoreProject).toHaveBeenCalledTimes(1)
    resolve({ ...archived, archivedAt: null })
    await waitFor(() => expect(value.upsertProject).toHaveBeenCalled())
    expect(await screen.findByText('Old stuff restored.')).toBeInTheDocument()
  })

  it('E48: Create project is reachable by keyboard and opens the dialog with focus in Name', async () => {
    const user = userEvent.setup()
    renderPage()
    screen.getByRole('button', { name: 'Create project' }).focus()
    await user.keyboard('{Enter}')
    const dialog = screen.getByRole('dialog', { name: 'Create project' })
    await waitFor(() => expect(within(dialog).getByLabelText('Name')).toHaveFocus())
  })
})

describe('ProjectsPage: Sections link', () => {
  it('E41: every row has a "Sections of <name>" link to /p/<KEY>/sections, archived projects included', async () => {
    const user = userEvent.setup()
    renderPage()
    expect(screen.getByRole('link', { name: 'Sections of Bracka' })).toHaveAttribute('href', '/p/BRK/sections')
    expect(screen.getByRole('link', { name: 'Sections of Operations' })).toHaveAttribute('href', '/p/OPS/sections')
    await user.click(screen.getByRole('checkbox', { name: 'Show archived' }))
    expect(screen.getByRole('link', { name: 'Sections of Old stuff' })).toHaveAttribute('href', '/p/OLD/sections')
  })
})
