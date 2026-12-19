import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ProjectsContext } from '../../features/projects/projectsContext'
import { otherProject, project } from '../../test/fixtures'
import type { Project } from '../../../shared/project.ts'
import SideNav from './SideNav'
import { sideNavItems } from './SideNavData'

const SESSION = vi.hoisted(() => ({ data: { user: { id: 'u-ada' } } }))
vi.mock('../../lib/auth-client', () => ({ useSession: () => SESSION }))

function renderNav(url: string, projects: Project[]) {
  render(
    <ProjectsContext.Provider
      value={{ projects, loading: false, error: null, reload: async () => {}, upsertProject: () => {} }}
    >
      <MemoryRouter initialEntries={[url]}>
        <SideNav open />
      </MemoryRouter>
    </ProjectsContext.Provider>,
  )
}

beforeEach(() => localStorage.clear())

describe('sideNavItems', () => {
  it('lists HOME, BOARD, LIST, PROJECTS, HIERARCHY, WORKFLOWS for a project key', () => {
    expect(sideNavItems('OPS').map((i) => [i.title, i.link])).toEqual([
      ['HOME', '/'],
      ['BOARD', '/p/OPS/board'],
      ['LIST', '/p/OPS/list'],
      ['PROJECTS', '/projects'],
      ['HIERARCHY', '/settings/hierarchy-schemes'],
      ['WORKFLOWS', '/settings/workflows'],
    ])
  })

  it('E36: leaves out BOARD and LIST when there is no project', () => {
    expect(sideNavItems(null).map((i) => i.title)).toEqual(['HOME', 'PROJECTS', 'HIERARCHY', 'WORKFLOWS'])
  })
})

describe('SideNav', () => {
  it('points BOARD and LIST at the project in the URL', () => {
    renderNav('/p/OPS/list', [project, otherProject])
    expect(screen.getByRole('link', { name: 'BOARD' })).toHaveAttribute('href', '/p/OPS/board')
    expect(screen.getByRole('link', { name: 'LIST' })).toHaveAttribute('href', '/p/OPS/list')
  })

  it('points at the last-used project away from a project page', () => {
    localStorage.setItem('bracka.project.last.u-ada', 'p-ops')
    renderNav('/', [project, otherProject])
    expect(screen.getByRole('link', { name: 'BOARD' })).toHaveAttribute('href', '/p/OPS/board')
  })

  it('E36: with no active project there is no BOARD or LIST, but Projects is there', () => {
    renderNav('/', [{ ...project, archivedAt: '2026-12-10T10:00:00.000Z' }])
    expect(screen.queryByRole('link', { name: 'BOARD' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'LIST' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'PROJECTS' })).toHaveAttribute('href', '/projects')
  })

  it('an archived project in the URL still drives BOARD and LIST (read-only view)', () => {
    renderNav('/p/OPS/board', [project, { ...otherProject, archivedAt: '2026-12-10T10:00:00.000Z' }])
    expect(screen.getByRole('link', { name: 'LIST' })).toHaveAttribute('href', '/p/OPS/list')
  })
})
