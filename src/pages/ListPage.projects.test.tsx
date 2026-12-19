import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Issue } from '../../shared/issue.ts'
import type { Project } from '../../shared/project.ts'
import * as hierarchyApi from '../features/hierarchy/api'
import * as workflowsApi from '../features/workflows/api'
import * as api from '../features/issues/api'
import { CurrentProjectContext, ProjectsContext } from '../features/projects/projectsContext'
import * as usersApi from '../features/users/api'
import { fakeTree } from '../test/fakeListTreeControls'
import { makeIssue, otherProject, project, scheme, users, workflow } from '../test/fixtures'
import ListPage from './ListPage'

vi.mock('../features/list/ListTree', async () => await import('../test/fakeListTree'))
vi.mock('../features/issues/fields', async () => await import('../test/fakeFields'))
vi.mock('../features/issues/api')
vi.mock('../features/hierarchy/api')
vi.mock('../features/workflows/api')
vi.mock('../features/users/api')

const SESSION = vi.hoisted(() => ({ data: { user: { id: 'u-ada', name: 'Ada Lovelace', email: 'ada@example.com' } } }))
vi.mock('../lib/auth-client', () => ({ useSession: () => SESSION }))

const mk = (id: string, number: number, o: Partial<Issue>) =>
  makeIssue({ id, number, title: `Issue ${number}`, rank: `a${number}`, ...o })
const e1 = mk('e1', 1, { title: 'Epic one', typeId: 't-epic' })
const s1 = mk('s1', 2, { title: 'Story one', typeId: 't-story', parentId: 'e1' })
const sub1 = mk('sub1', 3, { title: 'Sub one', typeId: 't-sub', parentId: 's1' })
const t1 = mk('t1', 4, { title: 'Root task', typeId: 't-task' })
const ALL = [e1, s1, sub1, t1]

const archivedProject: Project = { ...project, archivedAt: '2026-12-10T10:00:00.000Z' }

function renderList(current: Project = project, issues: Issue[] = ALL) {
  const state = {
    projects: [current, otherProject],
    loading: false,
    error: null,
    reload: async () => {},
    upsertProject: () => {},
  }
  function Wrap({ children }: { children: ReactNode }) {
    return (
      <ProjectsContext.Provider value={state}>
        <CurrentProjectContext.Provider value={current}>{children}</CurrentProjectContext.Provider>
      </ProjectsContext.Provider>
    )
  }
  vi.mocked(api.listIssues).mockResolvedValue(issues)
  const utils = render(
    <MemoryRouter>
      <Wrap>
        <ListPage />
      </Wrap>
    </MemoryRouter>,
  )
  return utils
}

async function ready() {
  await waitFor(() => expect(screen.queryByText('Loading…')).toBeNull())
  await waitFor(() => expect(hierarchyApi.listSchemes).toHaveBeenCalled())
  await act(async () => {})
}

const row = (id: string) => screen.getByTestId(`row-${id}`)
const rowIds = () => screen.queryAllByTestId(/^row-/).map((el) => el.getAttribute('data-row'))
const status = () => screen.getAllByRole('status').map((el) => el.textContent ?? '').join('|')

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  fakeTree.reset()
  vi.mocked(hierarchyApi.listSchemes).mockResolvedValue([scheme])
  vi.mocked(workflowsApi.listWorkflows).mockResolvedValue([workflow])
  vi.mocked(usersApi.listUsers).mockResolvedValue(users)
  vi.mocked(api.listLabels).mockResolvedValue([])
})

describe('ListPage: the current project', () => {
  it('shows the project name in the title and loads that project\'s issues', async () => {
    renderList()
    await ready()
    expect(screen.getByRole('heading', { name: 'Bracka list' })).toBeInTheDocument()
    expect(api.listIssues).toHaveBeenCalledWith('p-brk')
  })

  it('E47: a long name and HTML in a name show as text in the title', async () => {
    renderList({ ...project, name: `<b>${'x'.repeat(100)}</b>` })
    await ready()
    expect(document.querySelector('h1 b, h2 b')).toBeNull()
    expect(screen.getByRole('heading').textContent).toContain('<b>')
  })

  it('E39: expansion is saved per project and does not touch another project\'s key', async () => {
    localStorage.setItem('bracka.list.expanded.u-ada.p-ops', JSON.stringify(['keep-me']))
    renderList(project)
    await ready()
    await userEvent.click(within(row('e1')).getByRole('button', { name: /Actions for/ }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Add child issue' }))
    await waitFor(() => expect(localStorage.getItem('bracka.list.expanded.u-ada.p-brk')).not.toBeNull())
    expect(JSON.parse(localStorage.getItem('bracka.list.expanded.u-ada.p-ops')!)).toEqual(['keep-me'])
  })

  it('E39: the old per-user key is the starting point and stays in place', async () => {
    localStorage.setItem('bracka.list.expanded.u-ada', JSON.stringify(['e1']))
    renderList(project)
    await ready()
    expect(rowIds()).toContain('s1')
    expect(localStorage.getItem('bracka.list.expanded.u-ada')).toBe(JSON.stringify(['e1']))
  })

  it('E39: storage that throws does not break the page', async () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied')
    })
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied')
    })
    renderList(project)
    await ready()
    expect(rowIds()).toContain('e1')
    get.mockRestore()
    set.mockRestore()
  })

  it('E38: a different project loads its own issues with no rows carried over', async () => {
    const { rerender } = renderList(project)
    await ready()
    expect(rowIds()).toContain('e1')
    const opsIssue = makeIssue({ id: 'ops-1', projectId: 'p-ops', number: 1, key: 'OPS-1', title: 'Ops only' })
    vi.mocked(api.listIssues).mockResolvedValue([opsIssue])
    // ProjectRoute keys its outlet by project id, so switching remounts the page.
    rerender(
      <MemoryRouter>
        <ProjectsContext.Provider
          value={{ projects: [project, otherProject], loading: false, error: null, reload: async () => {}, upsertProject: () => {} }}
        >
          <CurrentProjectContext.Provider value={otherProject}>
            <ListPage key="p-ops:active" />
          </CurrentProjectContext.Provider>
        </ProjectsContext.Provider>
      </MemoryRouter>,
    )
    await waitFor(() => expect(rowIds()).toContain('ops-1'))
    expect(rowIds()).not.toContain('e1')
    expect(api.listIssues).toHaveBeenLastCalledWith('p-ops')
  })
})

describe('E45: an archived project is read-only', () => {
  it('has no add rows, disabled checkboxes and Actions buttons, and rows cannot be dragged', async () => {
    renderList(archivedProject)
    await ready()
    expect(rowIds().filter((id) => id?.startsWith('add:'))).toEqual([])
    for (const box of screen.getAllByRole('checkbox')) expect(box).toBeDisabled()
    for (const button of screen.getAllByRole('button', { name: /^Actions for/ })) expect(button).toBeDisabled()
    expect(fakeTree.props().sortActive).toBe(true)
  })

  it('cell buttons are disabled', async () => {
    renderList(archivedProject)
    await ready()
    const edits = within(row('t1')).getAllByRole('button', { name: /^Edit .* for BRK-4/ })
    expect(edits.length).toBeGreaterThan(3)
    for (const button of edits) expect(button).toBeDisabled()
  })

  it('an empty archived project says so, with no "Add issue" hint', async () => {
    renderList(archivedProject, [])
    await ready()
    expect(screen.getByText('No issues in this project.')).toBeInTheDocument()
    expect(screen.queryByText(/Add issue/)).not.toBeInTheDocument()
  })

  it('an active project keeps its add row and its draggable tree', async () => {
    renderList(project)
    await ready()
    expect(rowIds()).toContain('add:root')
    expect(fakeTree.props().sortActive).toBe(false)
  })
})

describe('Move to another project from the list', () => {
  it('the row menu has "Move to another project…" for top-level and child issues', async () => {
    renderList(project)
    await ready()
    await userEvent.click(within(row('t1')).getByRole('button', { name: 'Actions for BRK-4' }))
    expect(screen.getByRole('menuitem', { name: 'Move to another project…' })).not.toHaveAttribute('aria-disabled', 'true')
    await userEvent.keyboard('{Escape}')
    await userEvent.click(within(row('e1')).getByRole('button', { name: 'Actions for BRK-1' }))
    expect(screen.getByRole('menuitem', { name: 'Move to another project…' })).not.toHaveAttribute('aria-disabled', 'true')
  })

  it('E44: moving a top-level epic sends no detach, removes its whole subtree, announces and focuses the tree', async () => {
    renderList(project)
    await ready()
    vi.mocked(api.moveIssueToProject).mockResolvedValue({
      issue: { ...e1, projectId: 'p-ops', number: 1, key: 'OPS-1' },
      movedIds: ['e1', 's1', 'sub1'],
    })
    await userEvent.click(within(row('e1')).getByRole('button', { name: 'Actions for BRK-1' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Move to another project…' }))
    const dialog = screen.getByRole('dialog', { name: 'Move BRK-1 to another project' })
    expect(within(dialog).getByText('BRK-1 and its 2 child issues get new keys. Their old keys keep working.')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move' }))
    expect(api.moveIssueToProject).toHaveBeenCalledWith('e1', { projectId: 'p-ops' })
    await waitFor(() => expect(status()).toContain('BRK-1 is now OPS-1 in Operations.'))
    expect(rowIds()).not.toContain('e1')
    expect(rowIds()).not.toContain('s1')
    expect(rowIds()).toContain('t1')
    await waitFor(() => expect(document.querySelector('.list-page__tree')).toHaveFocus())
  })

  it('E44: moving a child sends detach: true and warns about the parent', async () => {
    localStorage.setItem('bracka.list.expanded.u-ada.p-brk', JSON.stringify(['e1']))
    renderList(project, ALL)
    await ready()
    const sRow = row('s1')
    vi.mocked(api.moveIssueToProject).mockResolvedValue({
      issue: { ...s1, projectId: 'p-ops', number: 1, key: 'OPS-1', parentId: null },
      movedIds: ['s1', 'sub1'],
    })
    await userEvent.click(within(sRow).getByRole('button', { name: 'Actions for BRK-2' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Move to another project…' }))
    const dialog = screen.getByRole('dialog', { name: 'Move BRK-2 to another project' })
    expect(within(dialog).getByText('BRK-2 will be removed from its parent BRK-1.')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move' }))
    expect(api.moveIssueToProject).toHaveBeenCalledWith('s1', { projectId: 'p-ops', detach: true })
  })

  it('E44: a server error keeps the dialog open and the rows in place', async () => {
    renderList(project)
    await ready()
    vi.mocked(api.moveIssueToProject).mockRejectedValue(new Error("Operations is archived, so it can't be changed. Restore it first."))
    await userEvent.click(within(row('t1')).getByRole('button', { name: 'Actions for BRK-4' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Move to another project…' }))
    const dialog = screen.getByRole('dialog', { name: 'Move BRK-4 to another project' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('is archived')
    expect(rowIds()).toContain('t1')
  })
})

describe('quick add sends the current project', () => {
  it('E24: the add row creates in the current project', async () => {
    renderList(project, [])
    await ready()
    vi.mocked(api.createIssue).mockResolvedValue(makeIssue({ id: 'new', number: 1, title: 'Top' }))
    await userEvent.click(within(screen.getByTestId('row-add:root')).getByRole('button'))
    await userEvent.keyboard('Top{Enter}')
    await waitFor(() => expect(api.createIssue).toHaveBeenCalledWith({ projectId: 'p-brk', title: 'Top' }))
  })
})
