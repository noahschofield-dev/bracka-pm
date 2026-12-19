import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Issue } from '../../shared/issue.ts'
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

// The OPS list: two own tasks and BRK-5, a BRK epic added to OPS (with a story below it).
const own1 = makeIssue({ id: 'own1', projectId: 'p-ops', number: 1, key: 'OPS-1', title: 'Own one', rank: 'a1', sectionId: 's-ops-1' })
const shared = makeIssue({
  id: 'shared',
  number: 5,
  key: 'BRK-5',
  title: 'Shared epic',
  typeId: 't-epic',
  rank: 'a9',
  extraProjects: [{ projectId: 'p-ops', sectionId: 's-ops-1', rank: 'a2' }],
})
const sharedKid = makeIssue({ id: 'kid', number: 6, key: 'BRK-6', title: 'Shared kid', typeId: 't-story', parentId: 'shared', rank: 'a10' })
const own2 = makeIssue({ id: 'own2', projectId: 'p-ops', number: 2, key: 'OPS-2', title: 'Own two', rank: 'a3', sectionId: 's-ops-1' })
const OPS = [own1, shared, sharedKid, own2]

function renderList(issues: Issue[] = OPS) {
  vi.mocked(api.listIssues).mockResolvedValue(issues)
  return render(
    <MemoryRouter>
      <ProjectsContext.Provider
        value={{ projects: [project, otherProject], loading: false, error: null, reload: async () => {}, upsertProject: () => {} }}
      >
        <CurrentProjectContext.Provider value={otherProject}>
          <ListPage />
        </CurrentProjectContext.Provider>
      </ProjectsContext.Provider>
    </MemoryRouter>,
  )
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

describe('ListPage: a project that lists items from another project', () => {
  it('E25: root rows are in this project\'s order, so the extra item sits between the two own tasks', async () => {
    renderList()
    await ready()
    expect(rowIds().filter((id) => !id?.startsWith('add:'))).toEqual(['own1', 'shared', 'own2'])
  })

  it('E25: moving the extra item down sends projectId (the open project) with the sibling', async () => {
    renderList()
    await ready()
    vi.mocked(api.moveIssue).mockResolvedValue(shared)
    await userEvent.click(within(row('shared')).getByRole('button', { name: 'Actions for BRK-5' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Move down' }))
    await waitFor(() => expect(api.moveIssue).toHaveBeenCalledWith('shared', { afterId: 'own2', projectId: 'p-ops' }))
  })

  it('E25: moving a home item sends no projectId', async () => {
    renderList()
    await ready()
    vi.mocked(api.moveIssue).mockResolvedValue(own1)
    await userEvent.click(within(row('own1')).getByRole('button', { name: 'Actions for OPS-1' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Move down' }))
    await waitFor(() => expect(api.moveIssue).toHaveBeenCalledWith('own1', { afterId: 'shared' }))
  })

  it('E39: Make subtask of… is disabled for the foreign item with the reason', async () => {
    localStorage.setItem('bracka.list.expanded.u-ada.p-ops', JSON.stringify(['shared']))
    renderList()
    await ready()
    await userEvent.click(within(row('kid')).getByRole('button', { name: 'Actions for BRK-6' }))
    const item = screen.getByRole('menuitem', { name: 'Make subtask of…' })
    expect(item).toHaveAttribute('aria-disabled', 'true')
    expect(item).toHaveAttribute('title', 'Open it in its own project to change its parent')
  })

  it('E39: dragging an own story under a foreign parent is refused', async () => {
    const ownStory = makeIssue({ id: 'ownstory', projectId: 'p-ops', number: 3, key: 'OPS-3', title: 'Own story', typeId: 't-story', rank: 'a4', sectionId: null, parentId: 'own-epic' })
    const ownEpic = makeIssue({ id: 'own-epic', projectId: 'p-ops', number: 4, key: 'OPS-4', title: 'Own epic', typeId: 't-epic', rank: 'a5', sectionId: 's-ops-1' })
    renderList([...OPS, ownEpic, ownStory])
    await ready()
    expect(fakeTree.dragCheck('ownstory', 'shared', 'child')).toBe(false)
    expect(fakeTree.dragCheck('ownstory', 'own-epic', 'child')).toBe(true)
  })

  it('E38: quick add under a foreign parent creates in the parent\'s home project', async () => {
    renderList()
    await ready()
    vi.mocked(api.createIssue).mockResolvedValue(
      makeIssue({ id: 'new', number: 7, key: 'BRK-7', title: 'New kid', typeId: 't-story', parentId: 'shared' }),
    )
    await userEvent.click(within(row('shared')).getByRole('button', { name: 'Actions for BRK-5' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Add child issue' }))
    await screen.findByTestId('row-add:shared')
    await userEvent.keyboard('New kid{Enter}')
    await waitFor(() =>
      expect(api.createIssue).toHaveBeenCalledWith({ projectId: 'p-brk', title: 'New kid', parentId: 'shared' }),
    )
    await waitFor(() => expect(rowIds()).toContain('new'))
    expect(status()).toContain('BRK-7 created.')
  })

  it('E40: moving the extra item to another project keeps it here (reloaded) and it becomes its home (Q3)', async () => {
    renderList()
    await ready()
    // The dialog starts on the open project (OPS), which the item is already in: that becomes its home (Q3).
    const moved = { ...shared, projectId: 'p-ops', key: 'OPS-3', sectionId: 's-ops-1', extraProjects: [] }
    vi.mocked(api.moveIssueToProject).mockResolvedValue({ issue: moved, movedIds: ['shared', 'kid'] })
    await userEvent.click(within(row('shared')).getByRole('button', { name: 'Actions for BRK-5' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Move to another project…' }))
    const dialog = screen.getByRole('dialog', { name: 'Move BRK-5 to another project' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move' }))
    await waitFor(() => expect(api.moveIssueToProject).toHaveBeenCalledWith('shared', { projectId: 'p-ops' }))
    await waitFor(() => expect(api.listIssues).toHaveBeenCalledTimes(2))
    expect(rowIds()).toContain('shared')
    expect(rowIds()).toContain('own1')
  })
})
