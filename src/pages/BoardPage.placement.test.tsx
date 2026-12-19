import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Issue } from '../../shared/issue.ts'
import type { Project } from '../../shared/project.ts'
import * as hierarchyApi from '../features/hierarchy/api'
import * as workflowsApi from '../features/workflows/api'
import * as api from '../features/issues/api'
import { SidePanelSlotContext } from '../components/Layout/SidePanelSlot'
import { CurrentProjectContext, ProjectsContext } from '../features/projects/projectsContext'
import * as usersApi from '../features/users/api'
import { makeIssue, otherProject, project, scheme, users, workflow } from '../test/fixtures'
import BoardPage from './BoardPage'

// The real board is a Syncfusion Kanban, which doesn't run in jsdom.
vi.mock('../components/KanbanBoard/KanbanBoard', () => ({
  default: (props: { issues: Issue[]; groupBy: string; onOpenIssue: (id: string) => void }) => (
    <div data-testid="kanban" data-group-by={props.groupBy}>
      {props.issues.map((issue) => (
        <button key={issue.id} type="button" onClick={() => props.onOpenIssue(issue.id)}>
          {issue.key} {issue.title}
        </button>
      ))}
    </div>
  ),
}))
vi.mock('../features/issues/fields', async () => await import('../test/fakeFields'))
vi.mock('../features/issues/api')
vi.mock('../features/hierarchy/api')
vi.mock('../features/workflows/api')
vi.mock('../features/users/api')

const SESSION = vi.hoisted(() => ({ data: { user: { id: 'u-ada', name: 'Ada Lovelace', email: 'ada@example.com' } } }))
vi.mock('../lib/auth-client', () => ({ useSession: () => SESSION }))

const opsProject: Project = {
  ...otherProject,
  sections: [
    { id: 's-ops-1', name: 'Untitled section', position: 0 },
    { id: 's-ops-2', name: 'Doing', position: 1 },
  ],
}
const ownInOps = makeIssue({ id: 'own', projectId: 'p-ops', number: 1, key: 'OPS-1', title: 'Own', sectionId: 's-ops-1' })
// BRK-5 lives in BRK and was added to OPS, with a child.
const extra = makeIssue({
  id: 'extra',
  number: 5,
  key: 'BRK-5',
  title: 'Shared',
  typeId: 't-epic',
  extraProjects: [{ projectId: 'p-ops', sectionId: 's-ops-1', rank: 'z1' }],
})
const extraKid = makeIssue({ id: 'extrakid', number: 6, key: 'BRK-6', title: 'Shared kid', typeId: 't-story', parentId: 'extra' })
const OPS_ISSUES = [ownInOps, extra, extraKid]

function renderBoard(current: Project, listed: Issue[]) {
  vi.mocked(api.listIssues).mockResolvedValue(listed)
  const slot = document.body.appendChild(document.createElement('div'))
  return render(
    <SidePanelSlotContext.Provider value={slot}>
      <ProjectsContext.Provider
        value={{
          projects: [project, opsProject],
          loading: false,
          error: null,
          reload: async () => {},
          upsertProject: () => {},
        }}
      >
        <CurrentProjectContext.Provider value={current}>
          <MemoryRouter>
            <BoardPage />
          </MemoryRouter>
        </CurrentProjectContext.Provider>
      </ProjectsContext.Provider>
    </SidePanelSlotContext.Provider>,
  )
}

async function ready() {
  await screen.findByTestId('kanban')
  await waitFor(() => expect(usersApi.listUsers).toHaveBeenCalled())
  await act(async () => {})
}

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  vi.mocked(hierarchyApi.listSchemes).mockResolvedValue([scheme])
  vi.mocked(workflowsApi.listWorkflows).mockResolvedValue([workflow])
  vi.mocked(usersApi.listUsers).mockResolvedValue(users)
  vi.mocked(api.listLabels).mockResolvedValue([])
})

describe('E33: the two grouping toggles', () => {
  it('start unpressed, are mutually exclusive, and the choice survives a reload', async () => {
    const user = userEvent.setup()
    const first = renderBoard(project, [makeIssue({ id: 'a', title: 'A' })])
    await ready()
    const assignee = () => screen.getByRole('button', { name: 'Group by assignee' })
    const section = () => screen.getByRole('button', { name: 'Group by section' })
    expect(assignee()).toHaveAttribute('aria-pressed', 'false')
    expect(section()).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByTestId('kanban')).toHaveAttribute('data-group-by', 'none')

    await user.click(assignee())
    expect(assignee()).toHaveAttribute('aria-pressed', 'true')
    expect(section()).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByTestId('kanban')).toHaveAttribute('data-group-by', 'assignee')

    await user.click(section())
    expect(assignee()).toHaveAttribute('aria-pressed', 'false')
    expect(section()).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('kanban')).toHaveAttribute('data-group-by', 'section')

    // A reload (a fresh page) starts with the stored choice.
    first.unmount()
    renderBoard(project, [makeIssue({ id: 'a', title: 'A' })])
    await ready()
    expect(section()).toHaveAttribute('aria-pressed', 'true')
    expect(assignee()).toHaveAttribute('aria-pressed', 'false')

    await user.click(section())
    expect(section()).toHaveAttribute('aria-pressed', 'false')
    expect(assignee()).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByTestId('kanban')).toHaveAttribute('data-group-by', 'none')
    expect(localStorage.getItem('bracka.board.groupBy')).toBeNull()
  })
})

describe('E35 and E36: the Projects section of the details panel on the board', () => {
  it('E35: an item listed from another project shows its projects, Home and the Remove button named after item and project', async () => {
    renderBoard(opsProject, OPS_ISSUES)
    await ready()
    await userEvent.click(screen.getByRole('button', { name: 'BRK-5 Shared' }))
    expect(await screen.findByRole('heading', { name: 'Projects' })).toBeInTheDocument()
    expect(screen.getByLabelText('Section in Bracka')).toHaveValue('s-brk-1')
    expect(screen.getByLabelText('Section in Operations')).toHaveValue('s-ops-1')
    expect(screen.getByRole('button', { name: 'Remove BRK-5 from Operations' })).toBeInTheDocument()
  })

  it('E35: changing the section in the open project sends project and section to the API', async () => {
    renderBoard(opsProject, OPS_ISSUES)
    await ready()
    vi.mocked(api.setIssueSection).mockResolvedValue({
      ...extra,
      extraProjects: [{ projectId: 'p-ops', sectionId: 's-ops-2', rank: 'z1' }],
    })
    await userEvent.click(screen.getByRole('button', { name: 'BRK-5 Shared' }))
    await userEvent.selectOptions(await screen.findByLabelText('Section in Operations'), 's-ops-2')
    expect(api.setIssueSection).toHaveBeenCalledWith('extra', 'p-ops', 's-ops-2')
    await waitFor(() => expect(screen.getByLabelText('Section in Operations')).toHaveValue('s-ops-2'))
  })

  it('E35: a failed section change puts the old value back and shows the server message', async () => {
    renderBoard(opsProject, OPS_ISSUES)
    await ready()
    vi.mocked(api.setIssueSection).mockRejectedValue(new Error('Operations is archived.'))
    await userEvent.click(screen.getByRole('button', { name: 'BRK-5 Shared' }))
    await userEvent.selectOptions(await screen.findByLabelText('Section in Operations'), 's-ops-2')
    expect(await screen.findByRole('alert')).toHaveTextContent('Operations is archived.')
    expect(screen.getByLabelText('Section in Operations')).toHaveValue('s-ops-1')
  })

  it('E36: removing from the open project drops the card and its children, closes the panel, shows the notice and focuses the board', async () => {
    renderBoard(opsProject, OPS_ISSUES)
    await ready()
    vi.mocked(api.removeIssueFromProject).mockResolvedValue({ ...extra, extraProjects: [] })
    await userEvent.click(screen.getByRole('button', { name: 'BRK-5 Shared' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Remove BRK-5 from Operations' }))
    expect(api.removeIssueFromProject).toHaveBeenCalledWith('extra', 'p-ops')
    const notice = await screen.findByText("BRK-5 was removed from Operations. It's still in Bracka.")
    expect(notice.closest('[role="status"]')).not.toBeNull()
    expect(screen.getByRole('link', { name: 'Open that board' })).toHaveAttribute('href', '/p/BRK/board')
    expect(screen.queryByRole('button', { name: 'BRK-5 Shared' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'BRK-6 Shared kid' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'OPS-1 Own' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('kanban').parentElement).toHaveFocus())
    expect(screen.queryByRole('heading', { name: 'Projects' })).not.toBeInTheDocument()
  })
})

describe('E30 and E39: an item from another project in the panel', () => {
  it('E39: Parent is disabled for a foreign item, with the reason', async () => {
    renderBoard(opsProject, OPS_ISSUES)
    await ready()
    await userEvent.click(screen.getByRole('button', { name: 'BRK-6 Shared kid' }))
    expect(await screen.findByRole('combobox', { name: 'Parent' })).toBeDisabled()
    expect(screen.getByText('Open BRK-6 in Bracka to change its parent.')).toBeInTheDocument()
  })

  it('E30: when the home project is archived the fields are disabled with the reason, but the OPS section and Remove still work', async () => {
    const archivedHome = { ...project, archivedAt: '2026-12-10T10:00:00.000Z' }
    vi.mocked(api.listIssues).mockResolvedValue(OPS_ISSUES)
    const slot = document.body.appendChild(document.createElement('div'))
    render(
      <SidePanelSlotContext.Provider value={slot}>
        <ProjectsContext.Provider
          value={{ projects: [archivedHome, opsProject, { ...otherProject, id: 'p-thr', key: 'THR', name: 'Third' }], loading: false, error: null, reload: async () => {}, upsertProject: () => {} }}
        >
          <CurrentProjectContext.Provider value={opsProject}>
            <MemoryRouter>
              <BoardPage />
            </MemoryRouter>
          </CurrentProjectContext.Provider>
        </ProjectsContext.Provider>
      </SidePanelSlotContext.Provider>,
    )
    await ready()
    await userEvent.click(screen.getByRole('button', { name: 'BRK-5 Shared' }))
    expect(await screen.findByLabelText('Status')).toBeDisabled()
    expect(screen.getByText("Bracka is archived, so this item can't be edited.")).toBeInTheDocument()
    expect(screen.getByLabelText('Section in Operations')).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Remove BRK-5 from Operations' })).toBeEnabled()
    expect(screen.getByLabelText('Section in Bracka')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled()
  })

  it('E30: when the open project is archived the panel shows no project controls at all', async () => {
    const archivedOps = { ...opsProject, archivedAt: '2026-12-10T10:00:00.000Z' }
    renderBoard(archivedOps, OPS_ISSUES)
    await ready()
    await userEvent.click(screen.getByRole('button', { name: 'BRK-5 Shared' }))
    const heading = await screen.findByRole('heading', { name: 'Projects' })
    const section = heading.closest('section')!
    expect(within(section).queryByRole('button')).toBeNull()
    expect(within(section).queryByRole('combobox')).toBeNull()
  })
})

describe('E38: creating under an item that is listed from another project', () => {
  it('shows the child on this board straight away and shows no "created in" notice', async () => {
    const user = userEvent.setup()
    renderBoard(opsProject, OPS_ISSUES)
    await ready()
    const created = makeIssue({ id: 'newkid', number: 9, key: 'BRK-9', title: 'New kid', typeId: 't-story', parentId: 'extra' })
    vi.mocked(api.createIssue).mockResolvedValue(created)
    await user.click(screen.getByRole('button', { name: 'BRK-5 Shared' }))
    await user.click(await screen.findByRole('button', { name: 'Add child issue' }))
    const dialog = await screen.findByRole('dialog', { name: 'Create issue' })
    await user.type(within(dialog).getByLabelText('Summary'), 'New kid')
    await user.click(within(dialog).getByRole('button', { name: 'Create issue' }))
    expect(await screen.findByRole('button', { name: 'BRK-9 New kid' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Open that board' })).not.toBeInTheDocument()
    expect(screen.queryByText(/was created in/)).not.toBeInTheDocument()
    // The child is created in the parent's home project (BRK), not in the open one.
    expect(api.createIssue).toHaveBeenCalledWith(expect.objectContaining({ parentId: 'extra', projectId: 'p-brk' }))
  })
})
