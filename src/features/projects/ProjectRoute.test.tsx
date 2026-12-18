import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Project } from '../../../shared/project.ts'
import { otherProject, project } from '../../test/fixtures'
import * as api from './api'
import ProjectRoute from './ProjectRoute'
import { ProjectsContext, useCurrentProject, type ProjectsState } from './projectsContext'

vi.mock('./api')

const SESSION = vi.hoisted(() => ({ data: { user: { id: 'u-ada' } } }))
vi.mock('../../lib/auth-client', () => ({ useSession: () => SESSION }))

function Where() {
  const loc = useLocation()
  return <div data-testid="where">{`${loc.pathname}${loc.search}${loc.hash}`}</div>
}
function Page({ label }: { label: string }) {
  const p = useCurrentProject()
  return <p>{`${label} of ${p.name} (${p.key})`}</p>
}

function renderAt(url: string, state: Partial<ProjectsState> = {}) {
  const value: ProjectsState = {
    projects: [project, otherProject],
    loading: false,
    error: null,
    reload: vi.fn(async () => {}),
    upsertProject: vi.fn(),
    ...state,
  }
  render(
    <ProjectsContext.Provider value={value}>
      <MemoryRouter initialEntries={[url]}>
        <Where />
        <Routes>
          <Route path="/p/:projectKey" element={<ProjectRoute />}>
            <Route path="board" element={<Page label="Board" />} />
            <Route path="list" element={<Page label="List" />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </ProjectsContext.Provider>,
  )
  return value
}

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
})

describe('ProjectRoute', () => {
  it('shows the page inside the current project and remembers it as last used', async () => {
    renderAt('/p/OPS/board')
    expect(screen.getByText('Board of Operations (OPS)')).toBeInTheDocument()
    await waitFor(() => expect(localStorage.getItem('bracka.project.last.u-ada')).toBe('p-ops'))
  })

  it('shows a loading status while the projects load', () => {
    renderAt('/p/BRK/board', { loading: true, projects: [] })
    expect(screen.getByRole('status')).toHaveTextContent('Loading…')
  })

  it('E50: shows an alert with Try again, which reloads', async () => {
    const value = renderAt('/p/BRK/board', { error: 'boom', projects: [] })
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load projects: boom')
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(value.reload).toHaveBeenCalledTimes(1)
  })

  it('E37: a lower-case key is replaced with the current key, keeping query and hash', () => {
    renderAt('/p/brk/list?status=todo#top')
    expect(screen.getByTestId('where')).toHaveTextContent('/p/BRK/list?status=todo#top')
    expect(screen.getByText('List of Bracka (BRK)')).toBeInTheDocument()
  })

  it('E37: a former key is replaced with the current key', () => {
    renderAt('/p/BRK/board?q=1', { projects: [{ ...project, key: 'NEW', previousKeys: ['BRK'] }] })
    expect(screen.getByTestId('where')).toHaveTextContent('/p/NEW/board?q=1')
    expect(screen.getByText('Board of Bracka (NEW)')).toBeInTheDocument()
  })

  it('E37: an unknown key shows the not-found message and a link to Projects', () => {
    renderAt('/p/xyz/board')
    expect(screen.getByText("There's no project with the key XYZ.")).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Go to Projects' })).toHaveAttribute('href', '/projects')
  })

  describe('E45: an archived project', () => {
    const archived: Project = { ...otherProject, archivedAt: '2026-12-10T10:00:00.000Z' }

    it('shows the banner with Restore, and does not remember it as last used', () => {
      renderAt('/p/OPS/board', { projects: [project, archived] })
      expect(screen.getByText("Operations is archived, so it's read-only.")).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Restore Operations' })).toBeInTheDocument()
      expect(screen.getByText('Board of Operations (OPS)')).toBeInTheDocument()
      expect(localStorage.getItem('bracka.project.last.u-ada')).toBeNull()
    })

    it('Restore calls the API once, even when clicked twice, and hands the project to the context', async () => {
      let resolve!: (p: Project) => void
      vi.mocked(api.restoreProject).mockReturnValue(new Promise((r) => (resolve = r)))
      const value = renderAt('/p/OPS/board', { projects: [project, archived] })
      const button = screen.getByRole('button', { name: 'Restore Operations' })
      await userEvent.dblClick(button)
      expect(api.restoreProject).toHaveBeenCalledTimes(1)
      expect(api.restoreProject).toHaveBeenCalledWith('p-ops')
      resolve(otherProject)
      await waitFor(() => expect(value.upsertProject).toHaveBeenCalledWith(otherProject))
    })

    it('a failed restore shows the error and the button works again', async () => {
      vi.mocked(api.restoreProject).mockRejectedValue(new Error('nope'))
      renderAt('/p/OPS/board', { projects: [project, archived] })
      await userEvent.click(screen.getByRole('button', { name: 'Restore Operations' }))
      expect(await screen.findByText('nope')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Restore Operations' })).toBeEnabled()
    })

    it('no banner for an active project', () => {
      renderAt('/p/OPS/board')
      expect(screen.queryByText(/is archived/)).not.toBeInTheDocument()
    })
  })
})
