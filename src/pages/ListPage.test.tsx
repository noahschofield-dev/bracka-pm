import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { MemoryRouter, useLocation, useNavigationType } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Issue } from '../../shared/issue.ts'
import * as hierarchyApi from '../features/hierarchy/api'
import * as workflowsApi from '../features/workflows/api'
import * as api from '../features/issues/api'
import * as usersApi from '../features/users/api'
import { ApiError } from '../lib/api'
import { CurrentProjectContext, ProjectsContext } from '../features/projects/projectsContext'
import { bob, makeIssue, otherWorkflow, project, scheme, users, workflow } from '../test/fixtures'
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

const mk = (id: string, number: number, o: Partial<Issue>) =>
  makeIssue({ id, number, title: `Issue ${number}`, rank: `a${number}`, ...o })
const e1 = mk('e1', 1, { title: 'Epic one', typeId: 't-epic', priority: 'high' })
const e2 = mk('e2', 2, { title: 'Epic two', typeId: 't-epic' })
const s1 = mk('s1', 3, { title: 'Story one', typeId: 't-story', parentId: 'e1' })
const s2 = mk('s2', 4, { title: 'Story two', typeId: 't-story', parentId: 'e1' })
const sub1 = mk('sub1', 5, { title: 'Login sub', typeId: 't-sub', parentId: 's1', statusId: 'st-done', statusCategory: 'done' })
const t1 = mk('t1', 6, { title: 'Root task', typeId: 't-task' })
const ALL = [e1, e2, s1, s2, sub1, t1]

function Location() {
  const loc = useLocation()
  const nav = useNavigationType()
  return (
    <>
      <output data-testid="search">{loc.search}</output>
      <output data-testid="nav">{nav}</output>
    </>
  )
}

// ListPage lives inside a ProjectRoute, so the tests give it the same two contexts.
const projectsState = { projects: [project], loading: false, error: null, reload: async () => {}, upsertProject: () => {} }
function WithProject({ children }: { children: ReactNode }) {
  return (
    <ProjectsContext.Provider value={projectsState}>
      <CurrentProjectContext.Provider value={project}>{children}</CurrentProjectContext.Provider>
    </ProjectsContext.Provider>
  )
}

const expandedKey = 'bracka.list.expanded.u-ada.p-brk'
const columnsKey = 'bracka.list.columns.u-ada'
const tb = (name: string) => within(screen.getByRole('search', { name: 'Search and filter issues' })).getByLabelText(name)
const row = (id: string) => screen.getByTestId(`row-${id}`)
const queryRow = (id: string) => screen.queryByTestId(`row-${id}`)
const rowIds = () => screen.queryAllByTestId(/^row-/).map((el) => el.getAttribute('data-row'))
const storedExpanded = () => JSON.parse(localStorage.getItem(expandedKey) ?? '[]') as string[]
const status = () => screen.getAllByRole('status').map((el) => el.textContent ?? '').join('|')
const alertText = () => screen.queryAllByRole('alert').map((el) => el.textContent).join('|')

async function renderPage(path = '/list', issues: Issue[] = ALL, expanded?: string[]) {
  vi.mocked(api.listIssues).mockResolvedValue(issues)
  if (expanded) localStorage.setItem(expandedKey, JSON.stringify(expanded))
  const utils = render(
    <MemoryRouter initialEntries={[path]}>
      <WithProject><ListPage /></WithProject>
      <Location />
    </MemoryRouter>,
  )
  await waitFor(() => expect(screen.queryByText('Loading…')).toBeNull())
  // The lookups load separately.
  await waitFor(() => expect((tb('Assignee') as HTMLSelectElement).options.length).toBeGreaterThan(2))
  await act(async () => {})
  return utils
}

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  fakeTree.reset()
  vi.mocked(hierarchyApi.listSchemes).mockResolvedValue([scheme])
  vi.mocked(workflowsApi.listWorkflows).mockResolvedValue([workflow])
  vi.mocked(usersApi.listUsers).mockResolvedValue(users)
  vi.mocked(api.listLabels).mockResolvedValue(['Backend'])
  vi.mocked(api.updateIssue).mockImplementation(async (id, changes) => ({
    ...ALL.find((i) => i.id === id)!,
    ...(changes as Partial<Issue>),
  }))
})
afterEach(() => vi.useRealTimers())

describe('ListPage: loading, errors, empty', () => {
  it('E81: shows Loading… while the issues load', async () => {
    vi.mocked(api.listIssues).mockReturnValue(new Promise(() => {}))
    render(<MemoryRouter><WithProject><ListPage /></WithProject></MemoryRouter>)
    expect(screen.getByText('Loading…')).toBeInTheDocument()
    expect(screen.getAllByRole('status').some((el) => el.textContent === 'Loading…')).toBe(true)
  })

  it('E82: a load failure shows the alert, and Try again reloads once', async () => {
    vi.mocked(api.listIssues).mockRejectedValueOnce(new Error('boom')).mockResolvedValue(ALL)
    render(<MemoryRouter><WithProject><ListPage /></WithProject></MemoryRouter>)
    expect(await screen.findByText('Could not load issues: boom')).toBeInTheDocument()
    expect(screen.getByText('Could not load issues: boom').closest('[role="alert"]')).not.toBeNull()
    expect(api.listIssues).toHaveBeenCalledTimes(1)
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(api.listIssues).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(screen.queryByText(/Could not load issues/)).toBeNull())
    expect(queryRow('e1')).not.toBeNull()
  })

  it('E83: no issues shows the empty line and only the top-level add row', async () => {
    await renderPage('/list', [])
    expect(screen.getByText('No issues yet. Use "Add issue" below to create one.')).toBeInTheDocument()
    expect(rowIds()).toEqual(['add:root'])
  })

  it('E84: a filter matching nothing shows the message; Clear filters clears q and filters but keeps the sort', async () => {
    await renderPage('/list?q=zzznothing&status=st-done&sort=key&dir=desc')
    expect(screen.getByText('No issues match your search and filters.')).toBeInTheDocument()
    const clear = screen.getAllByRole('button', { name: 'Clear filters' })
    await userEvent.click(clear[clear.length - 1])
    expect(screen.getByTestId('search').textContent).toBe('?sort=key&dir=desc')
    expect(screen.queryByText('No issues match your search and filters.')).toBeNull()
    expect(queryRow('e1')).not.toBeNull()
  })

  it('E86: when the hierarchy fails, the banner shows, Type is disabled, types are unknown, drops are refused, quick add works at the top level', async () => {
    vi.mocked(hierarchyApi.listSchemes).mockRejectedValue(new Error('no types'))
    await renderPage()
    expect(screen.getByText('Could not load issue types: no types')).toBeInTheDocument()
    expect(tb('Type')).toBeDisabled()
    expect(within(row('t1')).getByText('Unknown type')).toBeInTheDocument()
    act(() => fakeTree.drop('t1', 'e2', 'above'))
    expect(alertText()).toContain("Can't move BRK-6 there: issue types couldn't be loaded.")
    expect(api.moveIssue).not.toHaveBeenCalled()
    vi.mocked(api.createIssue).mockResolvedValue(mk('n1', 20, { title: 'Top level add' }))
    await userEvent.click(screen.getByRole('button', { name: 'Add top-level issue' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Summary of the new top-level issue' }), 'Top level add{Enter}')
    expect(api.createIssue).toHaveBeenCalledWith({ projectId: 'p-brk', title: 'Top level add' })
  })
})

describe('ListPage: tree and expansion', () => {
  it('E24/E35: only roots show when nothing is stored (collapsed), in rank order, then add:root', async () => {
    await renderPage()
    expect(rowIds()).toEqual(['e1', 'e2', 't1', 'add:root'])
  })

  it('AC1: default columns are shown, and the optional ones are not', async () => {
    await renderPage()
    const headers = screen.getAllByRole('columnheader').map((th) => th.textContent)
    expect(headers).toEqual(['', 'Key', 'Type', 'Summary', 'Status', 'Assignee', 'Priority', 'Start', 'Due', 'Estimate', 'Progress', 'Actions'])
  })

  it('expanding a parent shows its children and remembers it in localStorage', async () => {
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Expand BRK-1' }))
    expect(rowIds()).toEqual(['e1', 's1', 's2', 'add:e1', 'e2', 't1', 'add:root'])
    expect(storedExpanded()).toEqual(['e1'])
    await userEvent.click(screen.getByRole('button', { name: 'Collapse BRK-1' }))
    expect(storedExpanded()).toEqual([])
  })

  it('a stored expansion is restored, and ids of issues that no longer exist are dropped when saving', async () => {
    await renderPage('/list', ALL, ['e1', 's1', 'gone'])
    expect(rowIds()).toEqual(['e1', 's1', 'sub1', 'add:s1', 's2', 'add:e1', 'e2', 't1', 'add:root'])
    expect(storedExpanded().sort()).toEqual(['e1', 's1'])
  })

  it('E78: another user\'s stored expansion and columns are not used', async () => {
    localStorage.setItem('bracka.list.expanded.someone-else', JSON.stringify(['e1']))
    localStorage.setItem('bracka.list.columns.someone-else', JSON.stringify({ hidden: ['status'] }))
    await renderPage()
    expect(rowIds()).toEqual(['e1', 'e2', 't1', 'add:root'])
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toContain('Status')
  })

  it('E80: Expand all stores every parent id and Collapse all stores an empty set', async () => {
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Expand all' }))
    expect(storedExpanded().sort()).toEqual(['e1', 's1'])
    expect(fakeTree.expandAllCalls).toBe(1)
    expect(rowIds()).toContain('sub1')
    await userEvent.click(screen.getByRole('button', { name: 'Collapse all' }))
    expect(storedExpanded()).toEqual([])
    expect(fakeTree.collapseAllCalls).toBe(1)
    expect(rowIds()).toEqual(['e1', 'e2', 't1', 'add:root'])
  })

  it('E80/E35: while filtered, Expand/Collapse are disabled, every shown parent is open, and an expand/collapse changes nothing stored', async () => {
    await renderPage('/list?q=login', ALL, ['e2'])
    expect(rowIds()).toEqual(['e1', 's1', 'sub1', 'add:s1', 'add:e1', 'add:root'])
    expect(screen.getByRole('button', { name: 'Expand all' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Collapse all' })).toBeDisabled()
    act(() => fakeTree.props().onExpandedChange('e1', false))
    act(() => fakeTree.props().onExpandedChange('t1', true))
    expect(storedExpanded()).toEqual(['e2'])
    expect(rowIds()).toContain('sub1')
  })

  it('E25: a search shows ancestors as context, not the matching parent\'s other children', async () => {
    await renderPage('/list?q=login')
    expect(rowIds()).not.toContain('s2')
    expect(within(row('e1')).getByText('(shown for context)')).toBeInTheDocument()
    expect(within(row('sub1')).queryByText('(shown for context)')).toBeNull()
  })

  it('E85: opening a URL restores the toolbar and the rows', async () => {
    await renderPage('/list?status=st-done&sort=key&dir=desc')
    expect(Array.from((tb('Status') as HTMLSelectElement).selectedOptions).map((o) => o.value)).toEqual(['st-done'])
    expect((tb('Sort by') as HTMLSelectElement).value).toBe('key')
    expect(screen.getByRole('button', { name: 'Sort direction: descending' })).toBeEnabled()
    // Done issue 5 with its ancestors, expanded.
    expect(rowIds()).toEqual(['e1', 's1', 'sub1', 'add:s1', 'add:e1', 'add:root'])
    expect(fakeTree.props().sortActive).toBe(true)
  })

  it('R3: a status id from a workflow the list does not offer is ignored (no hidden filter)', async () => {
    vi.mocked(workflowsApi.listWorkflows).mockResolvedValue([workflow, otherWorkflow])
    await renderPage('/list?status=st2-published')
    expect(Array.from((tb('Status') as HTMLSelectElement).selectedOptions)).toEqual([])
    expect(rowIds()).toContain('e1')
    expect(rowIds()).toContain('t1')
    expect(screen.queryByText(/No issues match/)).toBeNull()
  })

  it('E85: typing in Search updates q in the URL after 250ms, with replace', async () => {
    await renderPage()
    vi.useFakeTimers({ shouldAdvanceTime: true })
    fireEvent.change(tb('Search'), { target: { value: 'task' } })
    expect(screen.getByTestId('search').textContent).toBe('')
    act(() => void vi.advanceTimersByTime(300))
    expect(screen.getByTestId('search').textContent).toBe('?q=task')
    expect(screen.getByTestId('nav').textContent).toBe('REPLACE')
    expect(rowIds()).toEqual(['t1', 'add:root'])
  })
})

describe('ListPage: inline editing', () => {
  it('E56: shows the new value at once, and on failure puts the old one back with an alert', async () => {
    await renderPage()
    let reject!: (e: Error) => void
    vi.mocked(api.updateIssue).mockReturnValue(new Promise((_, r) => (reject = r)))
    await userEvent.click(within(row('t1')).getByRole('button', { name: /Edit status for BRK-6/ }))
    await userEvent.selectOptions(screen.getByLabelText('Status of BRK-6'), 'Done')
    expect(api.updateIssue).toHaveBeenCalledWith('t1', { statusId: 'st-done' })
    expect(within(row('t1')).getByRole('button', { name: 'Edit status for BRK-6, currently Done' })).toBeInTheDocument()
    await act(async () => reject(new ApiError('Nope, not allowed', 400)))
    expect(within(row('t1')).getByRole('button', { name: 'Edit status for BRK-6, currently To do' })).toBeInTheDocument()
    expect(alertText()).toContain("Couldn't save BRK-6: Nope, not allowed")
  })

  it('E57: while a cell saves its button is disabled, another field of the row can be edited, both succeed', async () => {
    await renderPage()
    const resolvers: (() => void)[] = []
    // Like the server: each response holds everything saved so far.
    let server: Issue = t1
    vi.mocked(api.updateIssue).mockImplementation((_id, changes) => {
      server = { ...server, ...(changes as Partial<Issue>) }
      const saved = server
      return new Promise((resolve) => {
        resolvers.push(() => resolve(saved))
      })
    })
    await userEvent.click(within(row('t1')).getByRole('button', { name: /Edit status/ }))
    await userEvent.selectOptions(screen.getByLabelText('Status of BRK-6'), 'In progress')
    expect(within(row('t1')).getByRole('button', { name: /Edit status for BRK-6/ })).toBeDisabled()
    await userEvent.click(within(row('t1')).getByRole('button', { name: /Edit priority/ }))
    await userEvent.selectOptions(screen.getByLabelText('Priority of BRK-6'), 'Highest')
    expect(api.updateIssue).toHaveBeenCalledTimes(2)
    await act(async () => resolvers.forEach((r) => r()))
    expect(within(row('t1')).getByRole('button', { name: 'Edit status for BRK-6, currently In progress' })).toBeEnabled()
    expect(within(row('t1')).getByRole('button', { name: /Edit priority for BRK-6, currently Highest/ })).toBeInTheDocument()
    expect(alertText()).toBe('')
  })

  it('E55: a new label from an inline edit joins the Label filter suggestions', async () => {
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Columns' }))
    await userEvent.click(screen.getByRole('checkbox', { name: 'Labels' }))
    expect(JSON.parse(localStorage.getItem(columnsKey)!).hidden).not.toContain('labels')
    await userEvent.click(within(row('t1')).getByRole('button', { name: /Edit labels/ }))
    fireEvent.change(screen.getByLabelText('Labels of BRK-6'), { target: { value: 'Zebra' } })
    expect(api.updateIssue).toHaveBeenCalledWith('t1', { labels: ['Zebra'] })
    await waitFor(() => {
      const options = Array.from((tb('Label') as HTMLSelectElement).options).map((o) => o.textContent)
      expect(options).toEqual(['Backend', 'Zebra'])
    })
  })

  it('E60: an edited row that no longer matches the filters stays until the query changes', async () => {
    await renderPage('/list?status=st-todo')
    expect(queryRow('t1')).not.toBeNull()
    await userEvent.click(within(row('t1')).getByRole('button', { name: /Edit status/ }))
    await userEvent.selectOptions(screen.getByLabelText('Status of BRK-6'), 'Done')
    expect(queryRow('t1')).not.toBeNull()
    expect(within(row('t1')).getByRole('button', { name: /currently Done/ })).toBeInTheDocument()
    // Changing the filter drops it.
    await userEvent.selectOptions(tb('Priority'), 'Medium')
    await waitFor(() => expect(queryRow('t1')).toBeNull())
  })

  it('a column hidden in the Columns menu is saved per user and removed', async () => {
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Columns' }))
    await userEvent.click(screen.getByRole('checkbox', { name: 'Due' }))
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).not.toContain('Due')
    expect(JSON.parse(localStorage.getItem(columnsKey)!).hidden).toContain('dueDate')
  })

  it('the tree gets Summary always, and column resize and reorder go to the saved state', async () => {
    await renderPage()
    act(() => fakeTree.props().onColumnResize('summary', 5000))
    expect(JSON.parse(localStorage.getItem(columnsKey)!).widths.summary).toBe(800)
    act(() => fakeTree.props().onColumnOrderChange(['summary', 'key', 'type', 'status', 'assignee', 'priority', 'startDate', 'dueDate', 'estimate', 'progress']))
    expect(JSON.parse(localStorage.getItem(columnsKey)!).order.slice(0, 2)).toEqual(['summary', 'key'])
    expect(screen.getAllByRole('columnheader')[1].textContent).toBe('Summary')
  })
})

describe('ListPage: moves', () => {
  const moved = (issue: Issue, o: Partial<Issue>): Issue => ({ ...issue, ...o })

  it('E46: a refused drop shows the alert and sends no request', async () => {
    await renderPage('/list', ALL, ['e1'])
    expect(fakeTree.dragCheck('s1', 's2', 'child')).toBe(false)
    act(() => fakeTree.drop('s1', 's2', 'child'))
    expect(alertText()).toContain(
      `Can't move BRK-3 there: BRK-4 is on the "Standard level" level. A Story's parent must be on the "Epic level" level.`,
    )
    expect(api.moveIssue).not.toHaveBeenCalled()
  })

  it('E46: a valid drop calls moveIssue once, and the row lands under the new parent', async () => {
    await renderPage('/list', ALL, ['e1'])
    expect(fakeTree.dragCheck('s1', 'e2', 'child')).toBe(true)
    vi.mocked(api.moveIssue).mockResolvedValue(moved(s1, { parentId: 'e2', rank: 'a9' }))
    act(() => fakeTree.drop('s1', 'e2', 'child'))
    await waitFor(() => expect(api.moveIssue).toHaveBeenCalledTimes(1))
    expect(api.moveIssue).toHaveBeenCalledWith('s1', { parentId: 'e2' })
    await waitFor(() => expect(rowIds()).toContain('add:e2'))
    expect(rowIds().indexOf('s1')).toBeGreaterThan(rowIds().indexOf('e2'))
    expect(status()).toContain('Moved BRK-3 under BRK-2.')
    expect(storedExpanded()).toContain('e2')
  })

  it('E46: a server 400 shows "Couldn\'t move" and leaves the issues unchanged', async () => {
    await renderPage('/list', ALL, ['e1'])
    vi.mocked(api.moveIssue).mockRejectedValue(new ApiError('Server says no', 400))
    act(() => fakeTree.drop('s1', 'e2', 'child'))
    await waitFor(() => expect(alertText()).toContain("Couldn't move BRK-3: Server says no"))
    expect(rowIds().indexOf('s1')).toBeLessThan(rowIds().indexOf('e2'))
    expect(rowIds().slice(0, 2)).toEqual(['e1', 's1'])
  })

  it('E47: while a move is in flight a second drop is ignored', async () => {
    await renderPage('/list', ALL, ['e1'])
    let resolve!: (i: Issue) => void
    vi.mocked(api.moveIssue).mockReturnValue(new Promise((r) => (resolve = r)))
    act(() => fakeTree.drop('s1', 'e2', 'child'))
    act(() => fakeTree.drop('s2', 'e2', 'child'))
    expect(api.moveIssue).toHaveBeenCalledTimes(1)
    await act(async () => resolve(moved(s1, { parentId: 'e2' })))
    // After it finishes, moves work again.
    vi.mocked(api.moveIssue).mockResolvedValue(moved(s2, { parentId: 'e2' }))
    act(() => fakeTree.drop('s2', 'e2', 'child'))
    await waitFor(() => expect(api.moveIssue).toHaveBeenCalledTimes(2))
  })

  it('E47: a menu move is ignored while a move is in flight', async () => {
    await renderPage('/list', ALL, ['e1'])
    vi.mocked(api.moveIssue).mockReturnValue(new Promise(() => {}))
    act(() => fakeTree.drop('s1', 'e2', 'child'))
    await userEvent.click(within(row('s2')).getByRole('button', { name: 'Actions for BRK-4' }))
    expect(screen.getByRole('menuitem', { name: 'Move up' })).toHaveAttribute('aria-disabled', 'true')
  })

  it('E48: while sorted, drops do nothing, Move up/down are disabled with the hint, and Make subtask of… works', async () => {
    await renderPage('/list?sort=key', ALL, ['e1'])
    expect(fakeTree.props().sortActive).toBe(true)
    act(() => fakeTree.drop('s1', 'e2', 'child'))
    expect(api.moveIssue).not.toHaveBeenCalled()
    expect(alertText()).toBe('')
    await userEvent.click(within(row('s2')).getByRole('button', { name: 'Actions for BRK-4' }))
    expect(screen.getByRole('menuitem', { name: 'Move up' })).toHaveAttribute('title', 'Clear the sort to reorder')
    expect(screen.getByRole('menuitem', { name: 'Move down' })).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(screen.getByRole('menuitem', { name: 'Make subtask of…' }))
    expect(screen.getByRole('dialog', { name: 'Make BRK-4 a subtask' })).toBeInTheDocument()
  })

  it('E45: Move up from the menu sends { beforeId: previous } and announces', async () => {
    await renderPage('/list', ALL, ['e1'])
    vi.mocked(api.moveIssue).mockResolvedValue(moved(s2, { rank: 'a2b' }))
    await userEvent.click(within(row('s2')).getByRole('button', { name: 'Actions for BRK-4' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Move up' }))
    expect(api.moveIssue).toHaveBeenCalledWith('s2', { beforeId: 's1' })
    await waitFor(() => expect(status()).toContain('Moved BRK-4 up.'))
    await waitFor(() => expect(rowIds().indexOf('s2')).toBeLessThan(rowIds().indexOf('s1')))
  })

  it('E45: Move down sends { afterId: next }, and the last sibling has no Move down', async () => {
    await renderPage('/list', ALL, ['e1'])
    vi.mocked(api.moveIssue).mockResolvedValue(moved(s1, { rank: 'a5' }))
    await userEvent.click(within(row('s1')).getByRole('button', { name: 'Actions for BRK-3' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Move down' }))
    expect(api.moveIssue).toHaveBeenCalledWith('s1', { afterId: 's2' })
    await waitFor(() => expect(status()).toContain('Moved BRK-3 down.'))
  })

  it('E49: Make subtask of… lists parents, moves, closes, expands the parent, announces and focuses the Actions button', async () => {
    await renderPage('/list', ALL, ['e1'])
    await userEvent.click(within(row('s1')).getByRole('button', { name: 'Actions for BRK-3' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Make subtask of…' }))
    const dialog = screen.getByRole('dialog', { name: 'Make BRK-3 a subtask' })
    const parent = within(dialog).getByLabelText('Parent') as HTMLSelectElement
    expect(Array.from(parent.options).map((o) => o.textContent).sort()).toEqual(['BRK-1 Epic one', 'BRK-2 Epic two', 'None'])
    expect(within(dialog).getByRole('button', { name: 'Move' })).toBeDisabled()
    vi.mocked(api.moveIssue).mockResolvedValue(moved(s1, { parentId: 'e2', rank: 'a9' }))
    await userEvent.selectOptions(parent, 'BRK-2 Epic two')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move' }))
    expect(api.moveIssue).toHaveBeenCalledWith('s1', { parentId: 'e2' })
    await waitFor(() => expect(status()).toContain('Moved BRK-3 under BRK-2.'))
    expect(storedExpanded()).toContain('e2')
    await waitFor(() => expect(dialog).toHaveAttribute('aria-hidden', 'true'))
    await waitFor(() => expect(within(row('s1')).getByRole('button', { name: 'Actions for BRK-3' })).toHaveFocus())
  })

  it('E49: choosing None sends parentId null and announces the top level', async () => {
    await renderPage('/list', ALL, ['e1'])
    await userEvent.click(within(row('s1')).getByRole('button', { name: 'Actions for BRK-3' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Make subtask of…' }))
    const dialog = screen.getByRole('dialog', { name: 'Make BRK-3 a subtask' })
    vi.mocked(api.moveIssue).mockResolvedValue(moved(s1, { parentId: null, rank: 'a9' }))
    await userEvent.selectOptions(within(dialog).getByLabelText('Parent'), 'None')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move' }))
    expect(api.moveIssue).toHaveBeenCalledWith('s1', { parentId: null })
    await waitFor(() => expect(status()).toContain('Moved BRK-3 to the top level.'))
  })

  it('E49: a server error shows under Parent and the dialog stays open, with no page alert', async () => {
    await renderPage('/list', ALL, ['e1'])
    await userEvent.click(within(row('s1')).getByRole('button', { name: 'Actions for BRK-3' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Make subtask of…' }))
    const dialog = screen.getByRole('dialog', { name: 'Make BRK-3 a subtask' })
    vi.mocked(api.moveIssue).mockRejectedValue(new ApiError('Cannot go there', 400))
    await userEvent.selectOptions(within(dialog).getByLabelText('Parent'), 'BRK-2 Epic two')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move' }))
    expect(await within(dialog).findByText('Cannot go there')).toBeInTheDocument()
    expect(dialog).toHaveAttribute('aria-hidden', 'false')
    expect(alertText()).not.toContain("Couldn't move")
  })
})

describe('ListPage: quick add', () => {
  const created = (o: Partial<Issue> = {}) => mk('new1', 20, { title: 'Write docs', typeId: 't-sub', parentId: 's1', ...o })

  it('E61: Enter creates the issue under that parent once, leaves an empty focused input, and announces', async () => {
    await renderPage('/list', ALL, ['e1', 's1'])
    vi.mocked(api.createIssue).mockResolvedValue(created())
    await userEvent.click(screen.getByRole('button', { name: 'Add issue under BRK-3' }))
    const input = screen.getByRole('textbox', { name: 'Summary of the new issue under BRK-3' })
    expect(input).toHaveFocus()
    await userEvent.type(input, 'Write docs{Enter}')
    expect(api.createIssue).toHaveBeenCalledTimes(1)
    expect(api.createIssue).toHaveBeenCalledWith({ projectId: 'p-brk', title: 'Write docs', parentId: 's1' })
    await waitFor(() => expect(status()).toContain('BRK-20 created.'))
    expect(queryRow('new1')).not.toBeNull()
    const again = screen.getByRole('textbox', { name: 'Summary of the new issue under BRK-3' })
    expect(again).toHaveValue('')
    await waitFor(() => expect(again).toHaveFocus())
  })

  it('E62: the top-level add row sends only { title }', async () => {
    await renderPage()
    vi.mocked(api.createIssue).mockResolvedValue(created({ parentId: null, typeId: 't-task', title: 'Top' }))
    await userEvent.click(screen.getByRole('button', { name: 'Add top-level issue' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Summary of the new top-level issue' }), 'Top{Enter}')
    expect(api.createIssue).toHaveBeenCalledWith({ projectId: 'p-brk', title: 'Top' })
  })

  it('E63: Enter on blank or whitespace sends nothing; a double Enter sends one request', async () => {
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Add top-level issue' }))
    const input = screen.getByRole('textbox', { name: 'Summary of the new top-level issue' })
    await userEvent.type(input, '{Enter}')
    await userEvent.type(input, '   {Enter}')
    expect(api.createIssue).not.toHaveBeenCalled()
    let resolve!: (i: Issue) => void
    vi.mocked(api.createIssue).mockReturnValue(new Promise((r) => (resolve = r)))
    await userEvent.clear(input)
    await userEvent.type(input, 'One')
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(api.createIssue).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('textbox', { name: 'Summary of the new top-level issue' })).toBeDisabled()
    await act(async () => resolve(created({ parentId: null, title: 'One' })))
  })

  it('E64: a server error shows the alert, keeps the text and re-enables the input', async () => {
    await renderPage()
    vi.mocked(api.createIssue).mockRejectedValue(new ApiError('Title too long', 400))
    await userEvent.click(screen.getByRole('button', { name: 'Add top-level issue' }))
    const input = screen.getByRole('textbox', { name: 'Summary of the new top-level issue' })
    await userEvent.type(input, 'Keep me{Enter}')
    await waitFor(() => expect(alertText()).toContain("Couldn't create the issue: Title too long"))
    const after = screen.getByRole('textbox', { name: 'Summary of the new top-level issue' })
    expect(after).toHaveValue('Keep me')
    expect(after).toBeEnabled()
  })

  it('E65: Escape closes the input', async () => {
    await renderPage()
    await userEvent.click(screen.getByRole('button', { name: 'Add top-level issue' }))
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Summary of the new top-level issue' }), { key: 'Escape' })
    expect(screen.queryByRole('textbox', { name: 'Summary of the new top-level issue' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Add top-level issue' })).toBeInTheDocument()
  })

  it('E66: "Add child issue" on a childless Story expands it, shows its add row and focuses the input', async () => {
    await renderPage('/list', ALL, ['e1'])
    expect(rowIds()).not.toContain('add:s2')
    await userEvent.click(within(row('s2')).getByRole('button', { name: 'Actions for BRK-4' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Add child issue' }))
    expect(rowIds()).toContain('add:s2')
    const input = await screen.findByRole('textbox', { name: 'Summary of the new issue under BRK-4' })
    await waitFor(() => expect(input).toHaveFocus())
    expect(storedExpanded()).toContain('s2')
  })

  it('E67: a quick-added issue that does not match the filters is still shown', async () => {
    await renderPage('/list?q=Root')
    expect(rowIds()).toEqual(['t1', 'add:root'])
    vi.mocked(api.createIssue).mockResolvedValue(created({ parentId: null, typeId: 't-task', title: 'Something else' }))
    await userEvent.click(screen.getByRole('button', { name: 'Add top-level issue' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Summary of the new top-level issue' }), 'Something else{Enter}')
    await waitFor(() => expect(queryRow('new1')).not.toBeNull())
  })
})

describe('ListPage: selection and bulk', () => {
  it('E68: checking two rows shows "2 selected"; Clear selection empties it', async () => {
    await renderPage()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select BRK-1' }))
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select BRK-2' }))
    expect(screen.getByRole('region', { name: 'Bulk actions' })).toHaveTextContent('2 selected')
    await userEvent.click(screen.getByRole('button', { name: 'Clear selection' }))
    expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull()
    expect(screen.getByRole('checkbox', { name: 'Select BRK-1' })).not.toBeChecked()
  })

  it('E69: select all selects only visible matching rows, goes indeterminate, and toggles off', async () => {
    await renderPage('/list', ALL, ['e1'])
    const all = screen.getByRole('checkbox', { name: 'Select all shown issues' }) as HTMLInputElement
    await userEvent.click(all)
    // e1, s1, s2, e2, t1 are visible. sub1 is under the collapsed s1.
    expect(screen.getByRole('region', { name: 'Bulk actions' })).toHaveTextContent('5 selected')
    expect(all).toBeChecked()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select BRK-6' }))
    expect(all.indeterminate).toBe(true)
    expect(all).not.toBeChecked()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select BRK-6' }))
    expect(all).toBeChecked()
    await userEvent.click(all)
    expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull()
  })

  it('E69: select all leaves out context rows', async () => {
    await renderPage('/list?q=login')
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select all shown issues' }))
    expect(screen.getByRole('region', { name: 'Bulk actions' })).toHaveTextContent('1 selected')
    expect(screen.getByRole('checkbox', { name: 'Select BRK-5' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Select BRK-1' })).not.toBeChecked()
  })

  it('E69: with more than 500 visible, only the first 500 are selected, with the announcement', async () => {
    const many = Array.from({ length: 520 }, (_, i) =>
      mk(`m${i}`, 100 + i, { title: `Many ${i}`, typeId: 't-task', rank: `b${String(i).padStart(4, '0')}` }),
    )
    await renderPage('/list', many)
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all shown issues' }))
    expect(screen.getByRole('region', { name: 'Bulk actions' })).toHaveTextContent('500 selected')
    expect(status()).toContain('Selected the first 500 issues (the most you can edit at once).')
    expect(screen.getByRole('button', { name: 'Edit issues' })).toBeEnabled()
  })

  it('E73: a successful bulk edit closes the dialog, updates rows, keeps the selection, announces', async () => {
    await renderPage()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select BRK-1' }))
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select BRK-6' }))
    vi.mocked(api.bulkUpdateIssues).mockResolvedValue([{ ...e1, statusId: 'st-done', statusCategory: 'done' }, { ...t1, statusId: 'st-done', statusCategory: 'done' }])
    await userEvent.click(screen.getByRole('button', { name: 'Edit issues' }))
    const dialog = screen.getByRole('dialog', { name: 'Edit 2 issues' })
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Change status' }))
    await userEvent.selectOptions(within(dialog).getByLabelText('Status'), 'Done')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Apply to 2 issues' }))
    expect(api.bulkUpdateIssues).toHaveBeenCalledWith({ ids: ['e1', 't1'], statusId: 'st-done' })
    await waitFor(() => expect(status()).toContain('Updated 2 issues.'))
    expect(dialog).toHaveAttribute('aria-hidden', 'true')
    expect(within(row('t1')).getByRole('button', { name: /Edit status for BRK-6, currently Done/ })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Bulk actions' })).toHaveTextContent('2 selected')
  })

  it('E73: one issue announces "Updated 1 issue."', async () => {
    await renderPage()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select BRK-6' }))
    vi.mocked(api.bulkUpdateIssues).mockResolvedValue([{ ...t1, priority: 'low' }])
    await userEvent.click(screen.getByRole('button', { name: 'Edit issues' }))
    const dialog = screen.getByRole('dialog', { name: 'Edit 1 issue' })
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Change priority' }))
    await userEvent.selectOptions(within(dialog).getByLabelText('Priority'), 'Low')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Apply to 1 issue' }))
    await waitFor(() => expect(status()).toContain('Updated 1 issue.'))
  })

  it('E72: a server 400 keeps the dialog open, shows the error, and the selection stays', async () => {
    await renderPage()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select BRK-6' }))
    vi.mocked(api.bulkUpdateIssues).mockRejectedValue(new ApiError('BRK-6 would have more than 20 labels.', 400, { field: 'addLabels' }))
    await userEvent.click(screen.getByRole('button', { name: 'Edit issues' }))
    const dialog = screen.getByRole('dialog', { name: 'Edit 1 issue' })
    fireEvent.change(within(dialog).getByLabelText('Add labels'), { target: { value: 'x' } })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Apply to 1 issue' }))
    expect(await within(dialog).findByText('BRK-6 would have more than 20 labels.')).toBeInTheDocument()
    expect(dialog).toHaveAttribute('aria-hidden', 'false')
  })

  it('E74: changing the query drops selected ids that no longer match', async () => {
    await renderPage()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select BRK-1' }))
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select BRK-6' }))
    expect(screen.getByRole('region', { name: 'Bulk actions' })).toHaveTextContent('2 selected')
    // Only Epic one is High priority.
    await userEvent.selectOptions(tb('Priority'), 'High')
    await waitFor(() => expect(screen.getByRole('region', { name: 'Bulk actions' })).toHaveTextContent('1 selected'))
    await userEvent.selectOptions(tb('Status'), 'Done')
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull())
  })
})

describe('ListPage: misc', () => {
  it('E87: errors use role=alert and successes the polite status region', async () => {
    await renderPage()
    act(() => fakeTree.props().store.get().actions.showError('Something went wrong'))
    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong')
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getAllByRole('status').length).toBeGreaterThan(0)
  })

  it('the Assignee filter lists the loaded users', async () => {
    await renderPage()
    expect(Array.from((tb('Assignee') as HTMLSelectElement).options).map((o) => o.textContent)).toContain(bob.name)
  })
})
