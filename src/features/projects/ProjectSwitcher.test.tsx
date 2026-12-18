import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { otherProject, project } from '../../test/fixtures'
import ProjectSwitcher from './ProjectSwitcher'
import { ProjectsContext, type ProjectsState } from './projectsContext'

const SESSION = vi.hoisted(() => ({ data: { user: { id: 'u-ada' } } }))
vi.mock('../../lib/auth-client', () => ({ useSession: () => SESSION }))

const archived = { ...otherProject, id: 'p-old', key: 'OLD', name: 'Old stuff', archivedAt: '2026-12-10T10:00:00.000Z' }

function Where() {
  const loc = useLocation()
  return <div data-testid="where">{`${loc.pathname}${loc.search}`}</div>
}

function renderAt(url: string, projects = [project, otherProject, archived]) {
  const value: ProjectsState = {
    projects,
    loading: false,
    error: null,
    reload: async () => {},
    upsertProject: () => {},
  }
  render(
    <ProjectsContext.Provider value={value}>
      <MemoryRouter initialEntries={[url]}>
        <Where />
        <ProjectSwitcher />
        <Routes>
          <Route path="*" element={null} />
        </Routes>
      </MemoryRouter>
    </ProjectsContext.Provider>,
  )
}

beforeEach(() => localStorage.clear())

describe('ProjectSwitcher', () => {
  it('shows the current project on a disclosure button, closed at first', () => {
    renderAt('/p/OPS/board')
    const button = screen.getByRole('button', { name: /Project: Operations/ })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('link', { name: /Bracka/ })).not.toBeInTheDocument()
  })

  it('lists active projects (not archived) plus All projects, marking the current one', async () => {
    const user = userEvent.setup()
    renderAt('/p/OPS/board')
    await user.click(screen.getByRole('button', { name: /Project: Operations/ }))
    expect(screen.getByRole('button', { name: /Project: Operations/ })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('link', { name: /Bracka/ })).toHaveAttribute('href', '/p/BRK/board')
    expect(screen.getByRole('link', { name: /Operations/ })).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('link', { name: /Bracka/ })).not.toHaveAttribute('aria-current')
    expect(screen.queryByRole('link', { name: /Old stuff/ })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'All projects' })).toHaveAttribute('href', '/projects')
  })

  it('E38: from the list, links keep the list page and drop the query', async () => {
    const user = userEvent.setup()
    renderAt('/p/BRK/list?status=todo')
    await user.click(screen.getByRole('button', { name: /Project: Bracka/ }))
    expect(screen.getByRole('link', { name: /Operations/ })).toHaveAttribute('href', '/p/OPS/list')
    await user.click(screen.getByRole('link', { name: /Operations/ }))
    expect(screen.getByTestId('where')).toHaveTextContent('/p/OPS/list')
    expect(screen.getByTestId('where')).not.toHaveTextContent('status=todo')
    expect(screen.getByRole('button', { name: /Project: Operations/ })).toHaveAttribute('aria-expanded', 'false')
  })

  it('links go to the board when the page is not a project page', async () => {
    const user = userEvent.setup()
    renderAt('/projects')
    await user.click(screen.getByRole('button'))
    expect(screen.getByRole('link', { name: /Operations/ })).toHaveAttribute('href', '/p/OPS/board')
  })

  it('E48: Escape closes the list and returns focus to the button', async () => {
    const user = userEvent.setup()
    renderAt('/p/BRK/board')
    const button = screen.getByRole('button', { name: /Project: Bracka/ })
    await user.click(button)
    await user.tab()
    expect(screen.getByRole('link', { name: /Bracka/ })).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(button).toHaveFocus()
  })

  it('E48: Enter on the button opens the list from the keyboard', async () => {
    const user = userEvent.setup()
    renderAt('/p/BRK/board')
    await user.tab()
    await user.keyboard('{Enter}')
    expect(screen.getByRole('link', { name: 'All projects' })).toBeInTheDocument()
  })

  it('a press outside closes it', async () => {
    const user = userEvent.setup()
    renderAt('/p/BRK/board')
    await user.click(screen.getByRole('button', { name: /Project: Bracka/ }))
    await user.click(document.body)
    expect(screen.getByRole('button', { name: /Project: Bracka/ })).toHaveAttribute('aria-expanded', 'false')
  })

  it('with no active project it still offers All projects', async () => {
    const user = userEvent.setup()
    renderAt('/projects', [archived])
    await user.click(screen.getByRole('button', { name: 'Projects' }))
    expect(screen.getByRole('link', { name: 'All projects' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Old stuff/ })).not.toBeInTheDocument()
  })

  it('E47: a long name and HTML in a name show as text, with the full name in a title', async () => {
    const user = userEvent.setup()
    const long = { ...otherProject, name: `<b>${'x'.repeat(100)}</b>` }
    renderAt('/p/OPS/board', [project, long])
    const button = screen.getByRole('button', { name: /Project: <b>x+<\/b>/ })
    expect(button).toHaveAttribute('title', long.name)
    await user.click(button)
    expect(document.querySelector('b')).toBeNull()
    expect(screen.getByRole('link', { name: new RegExp('<b>x+</b>') })).toHaveAttribute('title', long.name)
  })

  it('the switcher follows a former key in the URL to the current project', () => {
    renderAt('/p/OLDKEY/board', [{ ...project, key: 'NEW', previousKeys: ['OLDKEY'] }])
    expect(screen.getByRole('button', { name: /Project: Bracka/ })).toBeInTheDocument()
  })
})
