import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { otherProject, project } from '../../test/fixtures'
import LegacyProjectRedirect from './LegacyProjectRedirect'
import { ProjectsContext, type ProjectsState } from './projectsContext'

const SESSION = vi.hoisted(() => ({ data: { user: { id: 'u-ada' } } }))
vi.mock('../../lib/auth-client', () => ({ useSession: () => SESSION }))

function Where() {
  const loc = useLocation()
  return <div data-testid="where">{`${loc.pathname}${loc.search}`}</div>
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
          <Route path="/boards" element={<LegacyProjectRedirect page="board" />} />
          <Route path="/list" element={<LegacyProjectRedirect page="list" />} />
          <Route path="*" element={<p>elsewhere</p>} />
        </Routes>
      </MemoryRouter>
    </ProjectsContext.Provider>,
  )
  return value
}

beforeEach(() => localStorage.clear())

describe('LegacyProjectRedirect', () => {
  it('E36: /boards goes to the last-used project\'s board', () => {
    localStorage.setItem('bracka.project.last.u-ada', 'p-ops')
    renderAt('/boards')
    expect(screen.getByTestId('where')).toHaveTextContent('/p/OPS/board')
  })

  it('E36: /list?status=todo keeps the query', () => {
    localStorage.setItem('bracka.project.last.u-ada', 'p-ops')
    renderAt('/list?status=todo')
    expect(screen.getByTestId('where')).toHaveTextContent('/p/OPS/list?status=todo')
  })

  it('E36: with nothing remembered it opens the first active project', () => {
    renderAt('/boards')
    expect(screen.getByTestId('where')).toHaveTextContent('/p/BRK/board')
  })

  it('E36: an archived last-used project falls back to the first active one', () => {
    localStorage.setItem('bracka.project.last.u-ada', 'p-ops')
    renderAt('/boards', { projects: [project, { ...otherProject, archivedAt: '2026-12-10T10:00:00.000Z' }] })
    expect(screen.getByTestId('where')).toHaveTextContent('/p/BRK/board')
  })

  it('E36: a last-used project that is gone falls back to the first active one', () => {
    localStorage.setItem('bracka.project.last.u-ada', 'p-deleted')
    renderAt('/list')
    expect(screen.getByTestId('where')).toHaveTextContent('/p/BRK/list')
  })

  it('E36: no active project goes to /projects', () => {
    renderAt('/boards', { projects: [{ ...project, archivedAt: '2026-12-10T10:00:00.000Z' }] })
    expect(screen.getByTestId('where')).toHaveTextContent('/projects')
  })

  it('waits while loading', () => {
    renderAt('/boards', { loading: true, projects: [] })
    expect(screen.getByRole('status')).toHaveTextContent('Loading…')
    expect(screen.getByTestId('where')).toHaveTextContent('/boards')
  })

  it('E50: shows an alert with Try again when the projects fail to load', async () => {
    const value = renderAt('/boards', { error: 'boom', projects: [] })
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load projects: boom')
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(value.reload).toHaveBeenCalled()
  })
})
