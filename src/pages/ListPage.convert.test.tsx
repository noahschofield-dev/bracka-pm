// Make subtask of..., Promote and Change type from the list: E30 to E35 (Phase 3 of "Flexible hierarchy").
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { HierarchyScheme } from '../../shared/hierarchy.ts'
import type { Issue } from '../../shared/issue.ts'
import * as hierarchyApi from '../features/hierarchy/api'
import * as workflowsApi from '../features/workflows/api'
import * as api from '../features/issues/api'
import * as usersApi from '../features/users/api'
import { ApiError } from '../lib/api'
import { CurrentProjectContext, ProjectsContext } from '../features/projects/projectsContext'
import type { Project } from '../../shared/project.ts'
import { makeIssue, project, scheme, users, workflow } from '../test/fixtures'
import { fakeTree } from '../test/fakeListTreeControls'
import ListPage from './ListPage'

vi.mock('../features/list/ListTree', async () => await import('../test/fakeListTree'))
vi.mock('../features/issues/fields', async () => await import('../test/fakeFields'))
vi.mock('../features/issues/api')
vi.mock('../features/hierarchy/api')
vi.mock('../features/workflows/api')
vi.mock('../features/users/api')

const SESSION = vi.hoisted(() => ({ data: { user: { id: 'u-ada', name: 'Ada Lovelace', email: 'ada@example.com' } } }))
vi.mock('../lib/auth-client', () => ({ useSession: () => SESSION }))

const mk = (id: string, number: number, o: Partial<Issue>) => makeIssue({ id, number, title: `Issue ${number}`, rank: `a${number}`, ...o })
const e1 = mk('e1', 1, { title: 'Epic one', typeId: 't-epic' })
const e2 = mk('e2', 2, { title: 'Epic two', typeId: 't-epic' })
const s1 = mk('s1', 3, { title: 'Story one', typeId: 't-story', parentId: 'e1' })
const s2 = mk('s2', 4, { title: 'Story two', typeId: 't-story', parentId: 'e1' })
const sub1 = mk('sub1', 5, { title: 'Login sub', typeId: 't-sub', parentId: 's1', statusId: 'st-done', statusCategory: 'done' })
const t1 = mk('t1', 6, { title: 'Root task', typeId: 't-task' })
const ALL = [e1, e2, s1, s2, sub1, t1]

function WithProject({ children, current = project }: { children: ReactNode; current?: Project }) {
  return (
    <ProjectsContext.Provider value={{ projects: [current], loading: false, error: null, reload: async () => {}, upsertProject: () => {} }}>
      <CurrentProjectContext.Provider value={current}>{children}</CurrentProjectContext.Provider>
    </ProjectsContext.Provider>
  )
}

const expandedKey = 'bracka.list.expanded.u-ada.p-brk'
const row = (id: string) => screen.getByTestId(`row-${id}`)
const queryRow = (id: string) => screen.queryByTestId(`row-${id}`)
const storedExpanded = () => JSON.parse(localStorage.getItem(expandedKey) ?? '[]') as string[]
const status = () => screen.getAllByRole('status').map((el) => el.textContent ?? '').join('|')
const alertText = () => screen.queryAllByRole('alert').map((el) => el.textContent).join('|')
const actionsOf = (id: string, code: string) => within(row(id)).getByRole('button', { name: `Actions for ${code}` })
const chooseAction = async (id: string, code: string, name: string) => {
  await userEvent.click(actionsOf(id, code))
  await userEvent.click(screen.getByRole('menuitem', { name }))
}

async function renderPage(issues: Issue[] = ALL, expanded: string[] = ['e1', 's1'], current: Project = project) {
  vi.mocked(api.listIssues).mockResolvedValue(issues)
  localStorage.setItem(expandedKey, JSON.stringify(expanded))
  render(
    <MemoryRouter>
      <WithProject current={current}>
        <ListPage />
      </WithProject>
    </MemoryRouter>,
  )
  await waitFor(() => expect(screen.queryByText('Loading…')).toBeNull())
  await waitFor(() => expect(usersApi.listUsers).toHaveBeenCalled())
  await act(async () => {})
}

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  fakeTree.reset()
  vi.mocked(hierarchyApi.listSchemes).mockResolvedValue([scheme])
  vi.mocked(workflowsApi.listWorkflows).mockResolvedValue([workflow])
  vi.mocked(usersApi.listUsers).mockResolvedValue(users)
  vi.mocked(api.listLabels).mockResolvedValue([])
  vi.mocked(api.updateIssue).mockImplementation(async (id, changes) => ({ ...ALL.find((i) => i.id === id)!, ...(changes as Partial<Issue>) }))
})

describe('E30: Promote', () => {
  it('where the type fits: one request with an empty body and no dialog; the issue moves to the top level and the row gets focus', async () => {
    await renderPage()
    vi.mocked(api.promoteIssue).mockResolvedValue({ ...s2, parentId: null, sectionId: 's-brk-1', rank: 'a5' })
    await chooseAction('s2', 'BRK-4', 'Promote')
    expect(api.promoteIssue).toHaveBeenCalledTimes(1)
    expect(api.promoteIssue).toHaveBeenCalledWith('s2', {})
    expect(screen.queryByRole('dialog', { name: /Promote/ })).toBeNull()
    await waitFor(() => expect(status()).toContain('Moved BRK-4 to the top level.'))
    await waitFor(() => expect(actionsOf('s2', 'BRK-4')).toHaveFocus())
    expect(alertText()).toBe('')
  })

  it('where the type must change: the dialog with the preferred type; confirming sends typeId, expands the new parent and announces the type', async () => {
    await renderPage()
    await chooseAction('sub1', 'BRK-5', 'Promote')
    const dialog = screen.getByRole('dialog', { name: 'Promote BRK-5' })
    expect(api.promoteIssue).not.toHaveBeenCalled()
    expect(within(dialog).getByText('BRK-5 moves under BRK-1, right after BRK-3.')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Type')).toHaveValue('t-story')
    vi.mocked(api.promoteIssue).mockResolvedValue({ ...sub1, parentId: 'e1', typeId: 't-story', rank: 'a3b' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Promote' }))
    expect(api.promoteIssue).toHaveBeenCalledWith('sub1', { typeId: 't-story' })
    await waitFor(() => expect(status()).toContain('Moved BRK-5 under BRK-1. Its type is now Story.'))
    expect(storedExpanded()).toContain('e1')
    await waitFor(() => expect(dialog).toHaveAttribute('aria-hidden', 'true'))
    await waitFor(() => expect(actionsOf('sub1', 'BRK-5')).toHaveFocus())
  })

  it('where no type fits: the message appears in the alert and nothing is sent', async () => {
    const deep: HierarchyScheme = {
      ...scheme,
      levels: ['A', 'B', 'C', 'D'].map((name, i) => ({
        id: `L${name}`,
        name,
        position: i,
        types: [{ ...scheme.levels[0].types[0], id: `t-${name}`, name, levelId: `L${name}`, position: 0 }],
      })),
    }
    vi.mocked(hierarchyApi.listSchemes).mockResolvedValue([deep])
    const a = mk('a', 1, { typeId: 't-A' })
    const b = mk('b', 2, { typeId: 't-B', parentId: 'a' })
    const c = mk('c', 3, { typeId: 't-C', parentId: 'b' })
    const d = mk('d', 4, { typeId: 't-D', parentId: 'c' })
    await renderPage([a, b, c, d], ['a', 'b', 'c'])
    await chooseAction('c', 'BRK-3', 'Promote')
    expect(alertText()).toContain("Can't promote BRK-3: no issue type fits both the level above and its child issues.")
    expect(api.promoteIssue).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog', { name: /Promote/ })).toBeNull()
  })
})

describe('E31: one request at a time', () => {
  it('while a promote runs, Promote and Make subtask of… are disabled for every row, so a second click sends nothing', async () => {
    await renderPage()
    let resolve!: (issue: Issue) => void
    vi.mocked(api.promoteIssue).mockReturnValue(new Promise<Issue>((r) => (resolve = r)))
    await chooseAction('s2', 'BRK-4', 'Promote')
    await userEvent.click(actionsOf('s1', 'BRK-3'))
    expect(screen.getByRole('menuitem', { name: 'Promote' })).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(screen.getByRole('menuitem', { name: 'Promote' }))
    expect(api.promoteIssue).toHaveBeenCalledTimes(1)
    await userEvent.keyboard('{Escape}')
    await act(async () => resolve({ ...s2, parentId: null, sectionId: 's-brk-1' }))
    await waitFor(() => expect(status()).toContain('Moved BRK-4 to the top level.'))
  })
})

describe('E32: refusals', () => {
  it('a refused promote without a dialog: the page alert says so, and the row stays where it was', async () => {
    await renderPage()
    vi.mocked(api.promoteIssue).mockRejectedValue(new ApiError('Nope', 400))
    const before = screen.getAllByTestId(/^row-/).map((el) => el.getAttribute('data-row'))
    await chooseAction('s2', 'BRK-4', 'Promote')
    expect(await screen.findByText("Couldn't promote BRK-4: Nope")).toBeInTheDocument()
    expect(screen.getAllByTestId(/^row-/).map((el) => el.getAttribute('data-row'))).toEqual(before)
  })

  it('a refused move from the dialog: the message is under the field, the dialog stays open and the page has no alert', async () => {
    await renderPage()
    await chooseAction('s2', 'BRK-4', 'Make subtask of…')
    const dialog = screen.getByRole('dialog', { name: 'Make BRK-4 a subtask' })
    vi.mocked(api.moveIssue).mockRejectedValue(new ApiError('Not allowed there', 400, { field: 'parentId' }))
    await userEvent.selectOptions(within(dialog).getByLabelText('Parent'), 'BRK-2 Epic two')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move' }))
    expect(await within(dialog).findByText('Not allowed there')).toBeInTheDocument()
    expect(dialog).toHaveAttribute('aria-hidden', 'false')
    expect(alertText()).not.toContain("Couldn't")
    expect(row('s2')).toBeInTheDocument()
  })

  it('a refused type change from the dialog: the message is under Type and the row keeps its old type', async () => {
    await renderPage()
    await chooseAction('s2', 'BRK-4', 'Change type…')
    const dialog = screen.getByRole('dialog', { name: 'Change the type of BRK-4' })
    vi.mocked(api.updateIssue).mockRejectedValue(new ApiError('Can not change', 400, { field: 'typeId' }))
    await userEvent.selectOptions(within(dialog).getByLabelText('Type'), 'Task')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Change type' }))
    expect(await within(dialog).findByText('Can not change')).toBeInTheDocument()
    expect(dialog).toHaveAttribute('aria-hidden', 'false')
    expect(alertText()).not.toContain("Couldn't")
    expect(within(dialog).getByLabelText('Type')).toBeEnabled()
  })
})

describe('E30/E34: Make subtask of… with a type change, and Change type…', () => {
  it('Make subtask of… under a Story: the Story becomes a Sub-task in one request, the new parent is expanded, the announcement names the type', async () => {
    await renderPage()
    await chooseAction('s2', 'BRK-4', 'Make subtask of…')
    const dialog = screen.getByRole('dialog', { name: 'Make BRK-4 a subtask' })
    vi.mocked(api.moveIssue).mockResolvedValue({ ...s2, parentId: 's1', typeId: 't-sub', rank: 'a9' })
    await userEvent.selectOptions(within(dialog).getByLabelText('Parent'), 'BRK-3 Story one')
    expect(within(dialog).getByRole('status')).toHaveTextContent('BRK-4 will become a different type: Sub-task.')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move' }))
    expect(api.moveIssue).toHaveBeenCalledWith('s2', { parentId: 's1', typeId: 't-sub' })
    await waitFor(() => expect(status()).toContain('Moved BRK-4 under BRK-3. Its type is now Sub-task.'))
    expect(storedExpanded()).toContain('s1')
    await waitFor(() => expect(actionsOf('s2', 'BRK-4')).toHaveFocus())
  })

  it('Change type… sends a PATCH with only typeId, closes, announces the new type and focuses the Actions button', async () => {
    await renderPage()
    await chooseAction('s2', 'BRK-4', 'Change type…')
    const dialog = screen.getByRole('dialog', { name: 'Change the type of BRK-4' })
    expect(within(dialog).getByRole('button', { name: 'Change type' })).toBeDisabled()
    await userEvent.selectOptions(within(dialog).getByLabelText('Type'), 'Task')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Change type' }))
    expect(api.updateIssue).toHaveBeenCalledWith('s2', { typeId: 't-task' })
    expect(api.moveIssue).not.toHaveBeenCalled()
    await waitFor(() => expect(status()).toContain('Changed BRK-4. Its type is now Task.'))
    await waitFor(() => expect(dialog).toHaveAttribute('aria-hidden', 'true'))
    await waitFor(() => expect(actionsOf('s2', 'BRK-4')).toHaveFocus())
  })

  it('under an active search, the converted row stays visible (pinned) after Promote', async () => {
    await renderPage()
    const search = within(screen.getByRole('search', { name: 'Search and filter issues' })).getByLabelText('Search')
    await userEvent.type(search, 'Login')
    await waitFor(() => expect(queryRow('s2')).toBeNull())
    expect(queryRow('sub1')).not.toBeNull()
    vi.mocked(api.promoteIssue).mockResolvedValue({ ...sub1, parentId: 'e1', typeId: 't-story', rank: 'a3b' })
    await chooseAction('sub1', 'BRK-5', 'Promote')
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Promote BRK-5' })).getByRole('button', { name: 'Promote' }))
    await waitFor(() => expect(status()).toContain('Moved BRK-5 under BRK-1.'))
    expect(queryRow('sub1')).not.toBeNull()
  })
})

describe('E33: disabled states on the page', () => {
  it('an archived project disables the Actions buttons (so no conversion can start)', async () => {
    await renderPage(ALL, ['e1'], { ...project, archivedAt: '2026-12-10T10:00:00.000Z' })
    expect(actionsOf('s1', 'BRK-3')).toBeDisabled()
  })

  it('types that could not be loaded: Make subtask of…, Promote and Change type… are disabled with the hint', async () => {
    vi.mocked(hierarchyApi.listSchemes).mockRejectedValue(new Error('down'))
    await renderPage(ALL, ['e1'])
    await userEvent.click(actionsOf('s1', 'BRK-3'))
    for (const name of ['Make subtask of…', 'Promote', 'Change type…']) {
      expect(screen.getByRole('menuitem', { name })).toHaveAttribute('aria-disabled', 'true')
    }
  })

  it('a top-level issue has Promote disabled with "Already at the top level"', async () => {
    await renderPage()
    await userEvent.click(actionsOf('t1', 'BRK-6'))
    const item = screen.getByRole('menuitem', { name: 'Promote' })
    expect(item).toHaveAttribute('aria-disabled', 'true')
    expect(item).toHaveAttribute('title', 'Already at the top level')
  })
})

describe('E35: keyboard', () => {
  it('Promote can be chosen with the keyboard from the Actions menu', async () => {
    await renderPage()
    vi.mocked(api.promoteIssue).mockResolvedValue({ ...s2, parentId: null, sectionId: 's-brk-1', rank: 'a5' })
    actionsOf('s2', 'BRK-4').focus()
    await userEvent.keyboard('{Enter}')
    const promote = screen.getByRole('menuitem', { name: 'Promote' })
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}')
    expect(promote).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    expect(api.promoteIssue).toHaveBeenCalledWith('s2', {})
  })
})
