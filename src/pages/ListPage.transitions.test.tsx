// Transitions on the list page: E25 (cell options), E27 (bulk dialog) and E28 (refusals reload the workflows).
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Issue } from '../../shared/issue.ts'
import * as hierarchyApi from '../features/hierarchy/api'
import * as workflowsApi from '../features/workflows/api'
import * as api from '../features/issues/api'
import * as usersApi from '../features/users/api'
import { ApiError } from '../lib/api'
import { CurrentProjectContext, ProjectsContext } from '../features/projects/projectsContext'
import { makeIssue, project, scheme, strictWorkflow, users } from '../test/fixtures'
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
const a = mk('a', 1, { typeId: 't-task' })
const b = mk('b', 2, { typeId: 't-task', statusId: 'st-done', statusCategory: 'done' })
const ALL = [a, b]

const projectsState = { projects: [project], loading: false, error: null, reload: async () => {}, upsertProject: () => {} }
function WithProject({ children }: { children: ReactNode }) {
  return (
    <ProjectsContext.Provider value={projectsState}>
      <CurrentProjectContext.Provider value={project}>{children}</CurrentProjectContext.Provider>
    </ProjectsContext.Provider>
  )
}
const row = (id: string) => screen.getByTestId(`row-${id}`)
const alertText = () => screen.queryAllByRole('alert').map((el) => el.textContent).join('|')

async function renderPage() {
  vi.mocked(api.listIssues).mockResolvedValue(ALL)
  render(
    <MemoryRouter initialEntries={['/list']}>
      <WithProject><ListPage /></WithProject>
    </MemoryRouter>,
  )
  await waitFor(() => expect(screen.queryByText('Loading…')).toBeNull())
  await waitFor(() => expect(workflowsApi.listWorkflows).toHaveBeenCalled())
  await act(async () => {})
}

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  fakeTree.reset()
  vi.mocked(hierarchyApi.listSchemes).mockResolvedValue([scheme])
  vi.mocked(workflowsApi.listWorkflows).mockResolvedValue([strictWorkflow])
  vi.mocked(usersApi.listUsers).mockResolvedValue(users)
  vi.mocked(api.listLabels).mockResolvedValue([])
})

describe('ListPage with transitions', () => {
  it('E25: the status cell lists only the current status and its allowed targets', async () => {
    await renderPage()
    await userEvent.click(within(row('a')).getByRole('button', { name: /Edit status for BRK-1/ }))
    const select = screen.getByLabelText('Status of BRK-1') as HTMLSelectElement
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(['To do', 'In progress'])
  })

  it('E25: an item with no way out lists only its own status', async () => {
    await renderPage()
    await userEvent.click(within(row('b')).getByRole('button', { name: /Edit status for BRK-2/ }))
    const select = screen.getByLabelText('Status of BRK-2') as HTMLSelectElement
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(['Done'])
  })

  it('E28: the server refuses a cell change -> the old value comes back, the message shows, and the workflows are reloaded', async () => {
    await renderPage()
    const message = 'The workflow "Default" doesn\'t allow moving BRK-1 (To do) to "In progress".'
    vi.mocked(api.updateIssue).mockRejectedValue(new ApiError(message, 400, { field: 'statusId' }))
    const before = vi.mocked(workflowsApi.listWorkflows).mock.calls.length
    await userEvent.click(within(row('a')).getByRole('button', { name: /Edit status for BRK-1/ }))
    await userEvent.selectOptions(screen.getByLabelText('Status of BRK-1'), 'In progress')
    await waitFor(() => expect(alertText()).toContain(`Couldn't save BRK-1: ${message}`))
    expect(within(row('a')).getByRole('button', { name: 'Edit status for BRK-1, currently To do' })).toBeInTheDocument()
    await waitFor(() => expect(vi.mocked(workflowsApi.listWorkflows).mock.calls.length).toBe(before + 1))
  })

  it('E28: a failed change that is not a status change does not reload the workflows', async () => {
    await renderPage()
    vi.mocked(api.updateIssue).mockRejectedValue(new ApiError('Nope', 400))
    const before = vi.mocked(workflowsApi.listWorkflows).mock.calls.length
    await userEvent.click(within(row('a')).getByRole('button', { name: /Edit priority/ }))
    await userEvent.selectOptions(screen.getByLabelText('Priority of BRK-1'), 'Highest')
    await waitFor(() => expect(alertText()).toContain("Couldn't save BRK-1: Nope"))
    expect(vi.mocked(workflowsApi.listWorkflows).mock.calls.length).toBe(before)
  })

  it('E27 and E28: bulk edit lists the common targets; a server refusal keeps the dialog, shows the message and reloads the workflows', async () => {
    await renderPage()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select BRK-1' }))
    await userEvent.click(screen.getByRole('button', { name: 'Edit issues' }))
    const dialog = screen.getByRole('dialog', { name: 'Edit 1 issue' })
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Change status' }))
    const select = within(dialog).getByLabelText('Status') as HTMLSelectElement
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(['To do', 'In progress'])
    const message = 'The workflow "Default" doesn\'t allow moving BRK-1 (To do) to "In progress".'
    vi.mocked(api.bulkUpdateIssues).mockRejectedValue(new ApiError(message, 400, { field: 'statusId' }))
    const before = vi.mocked(workflowsApi.listWorkflows).mock.calls.length
    await userEvent.selectOptions(select, 'In progress')
    await userEvent.click(within(dialog).getByRole('button', { name: /^Apply/ }))
    expect(await within(dialog).findByText(message)).toBeInTheDocument()
    expect(dialog).not.toHaveAttribute('aria-hidden', 'true')
    await waitFor(() => expect(vi.mocked(workflowsApi.listWorkflows).mock.calls.length).toBe(before + 1))
  })

  it('E27: two selected items with no common target -> Change status is disabled with the message', async () => {
    await renderPage()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select BRK-1' }))
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select BRK-2' }))
    await userEvent.click(screen.getByRole('button', { name: 'Edit issues' }))
    const dialog = screen.getByRole('dialog', { name: 'Edit 2 issues' })
    expect(within(dialog).getByRole('checkbox', { name: 'Change status' })).toBeDisabled()
    expect(within(dialog).getByText('The workflow has no status that every selected item can move to.')).toBeInTheDocument()
  })
})
