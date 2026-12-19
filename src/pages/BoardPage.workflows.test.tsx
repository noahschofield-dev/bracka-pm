import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Issue } from '../../shared/issue.ts'
import type { Project } from '../../shared/project.ts'
import type { Workflow } from '../../shared/workflow.ts'
import * as hierarchyApi from '../features/hierarchy/api'
import * as workflowsApi from '../features/workflows/api'
import * as api from '../features/issues/api'
import { SidePanelSlotContext } from '../components/Layout/SidePanelSlot'
import { CurrentProjectContext, ProjectsContext } from '../features/projects/projectsContext'
import * as usersApi from '../features/users/api'
import { ApiError } from '../lib/api'
import { makeIssue, otherProject, otherWorkflow, project, scheme, strictWorkflow, users, workflow } from '../test/fixtures'
import BoardPage from './BoardPage'

// The real board is a Syncfusion Kanban, which doesn't run in jsdom. This stand-in shows the columns it was given
// and lets a test drop a card or have a drop refused.
vi.mock('../components/KanbanBoard/KanbanBoard', () => ({
  default: (props: {
    issues: Issue[]
    workflow: Workflow
    onMoveIssue: (id: string, statusId: string) => void
    onMoveRefused: (id: string, columnId: string) => void
  }) => (
    <div data-testid="kanban" data-columns={props.workflow.statuses.map((s) => s.name).join('|')}>
      {props.issues.map((issue) => (
        <span key={issue.id}>
          <button type="button" onClick={() => props.onMoveIssue(issue.id, 'st-done')}>
            drop {issue.key}
          </button>
          <button type="button" onClick={() => props.onMoveRefused(issue.id, 'st-done')}>
            refuse done {issue.key}
          </button>
          <button type="button" onClick={() => props.onMoveRefused(issue.id, 'st-progress')}>
            refuse {issue.key}
          </button>
        </span>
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

const own = makeIssue({ id: 'own', number: 1, key: 'BRK-1', title: 'Own' })
const foreign = makeIssue({ id: 'foreign', number: 7, key: 'HR-7', title: 'Foreign', statusId: 'st2-review', statusCategory: 'in_progress' })

function renderBoard(current: Project = project) {
  vi.mocked(api.listIssues).mockResolvedValue([own, foreign])
  const slot = document.body.appendChild(document.createElement('div'))
  return render(
    <SidePanelSlotContext.Provider value={slot}>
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

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  vi.mocked(hierarchyApi.listSchemes).mockResolvedValue([scheme])
  vi.mocked(workflowsApi.listWorkflows).mockResolvedValue([workflow, otherWorkflow])
  vi.mocked(usersApi.listUsers).mockResolvedValue(users)
  vi.mocked(api.listLabels).mockResolvedValue([])
})

describe('BoardPage and workflows', () => {
  it('E35: the board gets the project\'s workflow as its columns', async () => {
    renderBoard()
    expect((await screen.findByTestId('kanban')).getAttribute('data-columns')).toBe('To do|In progress|Done')
  })

  it('E35: a project on the other workflow gets that workflow\'s columns', async () => {
    renderBoard({ ...project, workflowId: 'wf-2' })
    expect((await screen.findByTestId('kanban')).getAttribute('data-columns')).toBe('Draft|In review|Published')
  })

  it('E41: while the workflows load the page says Loading… and shows no board', async () => {
    let release: (value: Workflow[]) => void = () => {}
    vi.mocked(workflowsApi.listWorkflows).mockReturnValue(new Promise((resolve) => (release = resolve)))
    renderBoard()
    expect(await screen.findByText('Loading…')).toBeInTheDocument()
    expect(screen.queryByTestId('kanban')).not.toBeInTheDocument()
    await act(async () => release([workflow]))
    await screen.findByTestId('kanban')
  })

  it('E41: workflows failed -> an alert with the reason and no board; Try again recovers the board', async () => {
    const user = userEvent.setup()
    vi.mocked(workflowsApi.listWorkflows).mockRejectedValueOnce(new Error('Server is down'))
    renderBoard()
    expect(await screen.findByText("Could not load the board's columns: Server is down")).toBeInTheDocument()
    expect(screen.queryByTestId('kanban')).not.toBeInTheDocument()
    vi.mocked(workflowsApi.listWorkflows).mockResolvedValue([workflow])
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await screen.findByTestId('kanban')
    expect(screen.queryByText(/Could not load the board's columns/)).not.toBeInTheDocument()
  })

  it('E41: the project\'s workflow missing from the list -> the alert, not a board', async () => {
    renderBoard({ ...project, workflowId: 'wf-gone' })
    expect(await screen.findByText("Could not load the board's columns: the project's workflow wasn't found.")).toBeInTheDocument()
    expect(screen.queryByTestId('kanban')).not.toBeInTheDocument()
  })

  it('E36: a drag saves the status id of the column', async () => {
    const user = userEvent.setup()
    renderBoard()
    vi.mocked(api.updateIssue).mockResolvedValue({ ...own, statusId: 'st-done', statusCategory: 'done', completedAt: '2026-12-19T10:00:00.000Z' })
    await user.click(await screen.findByRole('button', { name: 'drop BRK-1' }))
    await waitFor(() => expect(api.updateIssue).toHaveBeenCalledWith('own', { statusId: 'st-done' }))
  })

  it('E36: a failed save reloads the workflows (the status may be gone)', async () => {
    const user = userEvent.setup()
    renderBoard()
    vi.mocked(api.updateIssue).mockRejectedValue(new Error('Status not found'))
    await screen.findByTestId('kanban')
    const before = vi.mocked(workflowsApi.listWorkflows).mock.calls.length
    await user.click(screen.getByRole('button', { name: 'drop BRK-1' }))
    await waitFor(() => expect(vi.mocked(workflowsApi.listWorkflows).mock.calls.length).toBe(before + 1))
    expect(await screen.findByRole('alert')).toHaveTextContent('Status not found')
  })

  it('E38: a refused drop shows the message naming the item, its workflow and the column', async () => {
    const user = userEvent.setup()
    renderBoard()
    await user.click(await screen.findByRole('button', { name: 'refuse HR-7' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('HR-7 uses the workflow "Publishing", which has no status that matches "In progress".')
    expect(api.updateIssue).not.toHaveBeenCalled()
  })
})

describe('BoardPage and transitions', () => {
  const strictOther: Workflow = {
    ...otherWorkflow,
    enforceTransitions: true,
    transitions: [{ fromId: 'st2-draft', toId: 'st2-review' }],
  }

  it('E21: a refused drop shows the transition message in the alert, sends no request and reloads the workflows', async () => {
    const user = userEvent.setup()
    vi.mocked(workflowsApi.listWorkflows).mockResolvedValue([strictWorkflow, otherWorkflow])
    renderBoard()
    await screen.findByTestId('kanban')
    const before = vi.mocked(workflowsApi.listWorkflows).mock.calls.length
    await user.click(screen.getByRole('button', { name: 'refuse done BRK-1' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The workflow "Default" doesn\'t allow moving BRK-1 (To do) to "Done".')
    expect(api.updateIssue).not.toHaveBeenCalled()
    await waitFor(() => expect(vi.mocked(workflowsApi.listWorkflows).mock.calls.length).toBe(before + 1))
  })

  it('E23: a card of another workflow is refused by its own workflow, with that workflow\'s status names', async () => {
    const user = userEvent.setup()
    vi.mocked(workflowsApi.listWorkflows).mockResolvedValue([workflow, strictOther])
    renderBoard()
    await screen.findByTestId('kanban')
    // HR-7 sits in "In review", which has no way out in the strict list.
    await user.click(screen.getByRole('button', { name: 'refuse done HR-7' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The workflow "Publishing" doesn\'t allow moving HR-7 (In review) to "Published".')
  })

  it('E24: the server refuses a drop the page thought was allowed -> the server\'s message shows, the card goes back, the workflows are reloaded', async () => {
    const user = userEvent.setup()
    renderBoard()
    const message = 'The workflow "Default" doesn\'t allow moving BRK-1 (To do) to "Done".'
    vi.mocked(api.updateIssue).mockRejectedValue(new ApiError(message, 400, { field: 'statusId' }))
    await screen.findByTestId('kanban')
    const before = vi.mocked(workflowsApi.listWorkflows).mock.calls.length
    await user.click(screen.getByRole('button', { name: 'drop BRK-1' }))
    await waitFor(() => expect(vi.mocked(workflowsApi.listWorkflows).mock.calls.length).toBe(before + 1))
    expect(await screen.findByRole('alert')).toHaveTextContent(message)
  })
})
