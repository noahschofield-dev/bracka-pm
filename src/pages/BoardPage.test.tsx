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
  default: (props: { issues: Issue[]; readOnly?: boolean; onOpenIssue: (id: string) => void }) => (
    <div data-testid="kanban" data-read-only={String(props.readOnly ?? false)}>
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

const epic = makeIssue({ id: 'epic', number: 1, title: 'The epic', typeId: 't-epic' })
const story = makeIssue({ id: 'story', number: 2, title: 'The story', typeId: 't-story', parentId: 'epic' })
const task = makeIssue({ id: 'task', number: 3, title: 'The task', typeId: 't-task' })
const ALL = [epic, story, task]
const archivedProject: Project = { ...project, archivedAt: '2026-12-10T10:00:00.000Z' }

function renderBoard(current: Project = project) {
  vi.mocked(api.listIssues).mockResolvedValue(ALL)
  const slot = document.body.appendChild(document.createElement('div'))
  return render(<SidePanelSlotContext.Provider value={slot}>

    <ProjectsContext.Provider
      value={{ projects: [current, otherProject], loading: false, error: null, reload: async () => {}, upsertProject: () => {} }}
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

describe('BoardPage: the current project', () => {
  it('titles the page with the project name and loads only that project', async () => {
    renderBoard()
    await ready()
    expect(screen.getByRole('heading', { name: 'Bracka board' })).toBeInTheDocument()
    expect(api.listIssues).toHaveBeenCalledWith('p-brk')
    expect(screen.getByTestId('kanban')).toHaveAttribute('data-read-only', 'false')
    expect(screen.getByRole('button', { name: 'Create issue' })).toBeInTheDocument()
  })

  it('E47: HTML in a project name shows as text in the title', async () => {
    renderBoard({ ...project, name: '<b>Bold</b>' })
    await ready()
    expect(screen.getByRole('heading').textContent).toBe('<b>Bold</b> board')
    expect(document.querySelector('h1 b, h2 b')).toBeNull()
  })

  it('the C shortcut opens the create dialog in an active project', async () => {
    renderBoard()
    await ready()
    await userEvent.keyboard('c')
    expect(document.querySelector('.modal.is-open')).not.toBeNull()
  })
})

describe('E45: an archived project', () => {
  it('has a read-only board, no Create button and no C shortcut', async () => {
    renderBoard(archivedProject)
    await ready()
    expect(screen.getByTestId('kanban')).toHaveAttribute('data-read-only', 'true')
    expect(screen.queryByRole('button', { name: 'Create issue' })).not.toBeInTheDocument()
    await userEvent.keyboard('c')
    expect(document.querySelector('.modal.is-open')).toBeNull()
  })

  it('details stay readable, but with no Move button and disabled fields', async () => {
    renderBoard(archivedProject)
    await ready()
    await userEvent.click(screen.getByRole('button', { name: 'BRK-3 The task' }))
    expect(await screen.findByLabelText('Status')).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Move to another project…' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit summary: The task' })).toBeDisabled()
  })
})

describe('E41: creating in another project', () => {
  it('does not show the issue on this board and shows a notice linking to the other board', async () => {
    const user = userEvent.setup()
    renderBoard()
    await ready()
    const created = makeIssue({ id: 'ops-4', projectId: 'p-ops', number: 4, key: 'OPS-4', title: 'Elsewhere' })
    vi.mocked(api.listIssues).mockImplementation(async (id: string) => (id === 'p-ops' ? [] : ALL))
    vi.mocked(api.createIssue).mockResolvedValue(created)
    await user.click(screen.getByRole('button', { name: 'Create issue' }))
    const dialog = screen.getByRole('dialog', { name: 'Create issue' })
    await user.selectOptions(within(dialog).getByLabelText('Project'), 'p-ops')
    await user.type(within(dialog).getByLabelText('Summary'), 'Elsewhere')
    await user.click(within(dialog).getByRole('button', { name: 'Create issue' }))
    const notice = await screen.findByText('OPS-4 was created in Operations.')
    expect(notice.closest('[role="status"]')).not.toBeNull()
    expect(screen.getByRole('link', { name: 'Open that board' })).toHaveAttribute('href', '/p/OPS/board')
    expect(screen.queryByRole('button', { name: /OPS-4/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByText('OPS-4 was created in Operations.')).not.toBeInTheDocument()
  })

  it('an issue created in this project shows on the board with no notice', async () => {
    const user = userEvent.setup()
    renderBoard()
    await ready()
    vi.mocked(api.createIssue).mockResolvedValue(makeIssue({ id: 'new', number: 9, title: 'Here' }))
    await user.click(screen.getByRole('button', { name: 'Create issue' }))
    const dialog = screen.getByRole('dialog', { name: 'Create issue' })
    await user.type(within(dialog).getByLabelText('Summary'), 'Here')
    await user.click(within(dialog).getByRole('button', { name: 'Create issue' }))
    expect(await screen.findByRole('button', { name: 'BRK-9 Here' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Open that board' })).not.toBeInTheDocument()
  })
})

describe('Move to another project from the board', () => {
  async function openMove(id = 'BRK-3 The task') {
    await userEvent.click(screen.getByRole('button', { name: id }))
    await userEvent.click(await screen.findByRole('button', { name: 'Move to another project…' }))
    return screen.getByRole('dialog', { name: /to another project$/ })
  }

  it('E44: moves the item, closes the panel, shows the notice and focuses the board', async () => {
    renderBoard()
    await ready()
    vi.mocked(api.moveIssueToProject).mockResolvedValue({
      issue: { ...task, projectId: 'p-ops', number: 1, key: 'OPS-1' },
      movedIds: ['task'],
    })
    const dialog = await openMove()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move' }))
    expect(api.moveIssueToProject).toHaveBeenCalledWith('task', { projectId: 'p-ops' })
    expect(await screen.findByText('BRK-3 is now OPS-1 in Operations.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'BRK-3 The task' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open that board' })).toHaveAttribute('href', '/p/OPS/board')
    await waitFor(() => expect(screen.getByTestId('kanban').parentElement).toHaveFocus())
  })

  it('E44: moving a child sends detach and removes its subtree from the board', async () => {
    renderBoard()
    await ready()
    vi.mocked(api.moveIssueToProject).mockResolvedValue({
      issue: { ...story, projectId: 'p-ops', number: 1, key: 'OPS-1', parentId: null },
      movedIds: ['story'],
    })
    const dialog = await openMove('BRK-2 The story')
    expect(within(dialog).getByText('BRK-2 will be removed from its parent BRK-1.')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move' }))
    expect(api.moveIssueToProject).toHaveBeenCalledWith('story', { projectId: 'p-ops', detach: true })
    await screen.findByText('BRK-2 is now OPS-1 in Operations.')
    expect(screen.getByRole('button', { name: 'BRK-1 The epic' })).toBeInTheDocument()
  })

  it('E44: a server error keeps the dialog open and the card on the board', async () => {
    renderBoard()
    await ready()
    vi.mocked(api.moveIssueToProject).mockRejectedValue(new Error('nope'))
    const dialog = await openMove()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('nope')
    expect(screen.getByRole('button', { name: 'BRK-3 The task' })).toBeInTheDocument()
  })
})
