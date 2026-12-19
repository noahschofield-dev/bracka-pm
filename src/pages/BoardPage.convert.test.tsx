// Make subtask of… and Promote from the board's details panel: E30 to E35 (Phase 3 of "Flexible hierarchy").
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { HierarchyScheme } from '../../shared/hierarchy.ts'
import type { Issue } from '../../shared/issue.ts'
import type { Project } from '../../shared/project.ts'
import * as hierarchyApi from '../features/hierarchy/api'
import * as workflowsApi from '../features/workflows/api'
import * as api from '../features/issues/api'
import { SidePanelSlotContext } from '../components/Layout/SidePanelSlot'
import { CurrentProjectContext, ProjectsContext } from '../features/projects/projectsContext'
import * as usersApi from '../features/users/api'
import { ApiError } from '../lib/api'
import { makeIssue, otherProject, project, scheme, users, workflow } from '../test/fixtures'
import BoardPage from './BoardPage'

vi.mock('../components/KanbanBoard/KanbanBoard', () => ({
  default: (props: { issues: Issue[]; readOnly?: boolean; onOpenIssue: (id: string) => void }) => (
    <div data-testid="kanban">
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

const epic = makeIssue({ id: 'epic', number: 1, title: 'The epic', typeId: 't-epic', rank: 'a1' })
const story = makeIssue({ id: 'story', number: 2, title: 'The story', typeId: 't-story', parentId: 'epic', rank: 'a2' })
const task = makeIssue({ id: 'task', number: 3, title: 'The task', typeId: 't-task', rank: 'a3' })
const sub = makeIssue({ id: 'sub', number: 4, title: 'The sub', typeId: 't-sub', parentId: 'story', rank: 'a4' })
const ALL = [epic, story, task, sub]
const archivedProject: Project = { ...project, archivedAt: '2026-12-10T10:00:00.000Z' }

function renderBoard(current: Project = project, issues: Issue[] = ALL) {
  vi.mocked(api.listIssues).mockResolvedValue(issues)
  const slot = document.body.appendChild(document.createElement('div'))
  return render(
    <SidePanelSlotContext.Provider value={slot}>
      <ProjectsContext.Provider value={{ projects: [current, otherProject], loading: false, error: null, reload: async () => {}, upsertProject: () => {} }}>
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
const openIssue = (name: string) => userEvent.click(screen.getByRole('button', { name }))

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  vi.mocked(hierarchyApi.listSchemes).mockResolvedValue([scheme])
  vi.mocked(workflowsApi.listWorkflows).mockResolvedValue([workflow])
  vi.mocked(usersApi.listUsers).mockResolvedValue(users)
  vi.mocked(api.listLabels).mockResolvedValue([])
})

describe('BoardPage: Promote', () => {
  it('E30: where the type fits, one request and no dialog; the notice says where it went and focus moves to Make subtask of…', async () => {
    renderBoard()
    await ready()
    vi.mocked(api.promoteIssue).mockResolvedValue({ ...story, parentId: null, sectionId: 's-brk-1' })
    await openIssue('BRK-2 The story')
    await userEvent.click(await screen.findByRole('button', { name: 'Promote' }))
    expect(api.promoteIssue).toHaveBeenCalledTimes(1)
    expect(api.promoteIssue).toHaveBeenCalledWith('story', {})
    expect(await screen.findByText('BRK-2 is now at the top level.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: /Promote/ })).toBeNull()
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Promote' })).toBeNull())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Make subtask of…' })).toHaveFocus())
  })

  it('E30: where the type must change, the dialog opens with the preferred type, and the notice names the new type', async () => {
    renderBoard()
    await ready()
    await openIssue('BRK-4 The sub')
    await userEvent.click(await screen.findByRole('button', { name: 'Promote' }))
    const dialog = await screen.findByRole('dialog', { name: 'Promote BRK-4' })
    expect(api.promoteIssue).not.toHaveBeenCalled()
    expect(within(dialog).getByLabelText('Type')).toHaveValue('t-story')
    vi.mocked(api.promoteIssue).mockResolvedValue({ ...sub, parentId: 'epic', typeId: 't-story' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Promote' }))
    expect(api.promoteIssue).toHaveBeenCalledWith('sub', { typeId: 't-story' })
    expect(await screen.findByText('BRK-4 is now under BRK-1. Its type is now Story.')).toBeInTheDocument()
  })

  it('E32: a refused promote without a dialog shows in the board banner and nothing moves', async () => {
    renderBoard()
    await ready()
    vi.mocked(api.promoteIssue).mockRejectedValue(new ApiError('Nope', 400))
    await openIssue('BRK-2 The story')
    await userEvent.click(await screen.findByRole('button', { name: 'Promote' }))
    expect(await screen.findByText("Couldn't promote BRK-2: Nope")).toBeInTheDocument()
    expect(screen.getByText("Couldn't promote BRK-2: Nope").closest('[role="alert"]')).not.toBeNull()
    expect(screen.getByRole('button', { name: 'Promote' })).toBeEnabled()
    expect(screen.queryByText(/BRK-2 is now/)).toBeNull()
  })

  it('E30: where no type fits, the banner says so and no request is sent', async () => {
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
    const a = makeIssue({ id: 'a', number: 1, title: 'Level A', typeId: 't-A' })
    const b = makeIssue({ id: 'b', number: 2, title: 'Level B', typeId: 't-B', parentId: 'a' })
    const c = makeIssue({ id: 'c', number: 3, title: 'Level C', typeId: 't-C', parentId: 'b' })
    const d = makeIssue({ id: 'd', number: 4, title: 'Level D', typeId: 't-D', parentId: 'c' })
    renderBoard(project, [a, b, c, d])
    await ready()
    await openIssue('BRK-3 Level C')
    await userEvent.click(await screen.findByRole('button', { name: 'Promote' }))
    expect(await screen.findByText("Can't promote BRK-3: no issue type fits both the level above and its child issues.")).toBeInTheDocument()
    expect(api.promoteIssue).not.toHaveBeenCalled()
  })
})

describe('BoardPage: Make subtask of…', () => {
  it('E30: the dialog changes the parent and the type in one request, and the notice says both', async () => {
    const lone = makeIssue({ id: 'lone', number: 5, title: 'The lone story', typeId: 't-story', parentId: 'epic', rank: 'a5' })
    renderBoard(project, [...ALL, lone])
    await ready()
    await openIssue('BRK-5 The lone story')
    await userEvent.click(await screen.findByRole('button', { name: 'Make subtask of…' }))
    const dialog = await screen.findByRole('dialog', { name: 'Make BRK-5 a subtask' })
    vi.mocked(api.moveIssue).mockResolvedValue({ ...lone, parentId: 'task', typeId: 't-sub' })
    await userEvent.selectOptions(within(dialog).getByLabelText('Parent'), 'BRK-3 The task')
    expect(within(dialog).getByRole('status')).toHaveTextContent('BRK-5 will become a different type: Sub-task.')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move' }))
    expect(api.moveIssue).toHaveBeenCalledWith('lone', { parentId: 'task', typeId: 't-sub' })
    expect(await screen.findByText('BRK-5 is now under BRK-3. Its type is now Sub-task.')).toBeInTheDocument()
    await waitFor(() => expect(dialog).toHaveAttribute('aria-hidden', 'true'))
  })

  it('E32: a refusal shows in the dialog under the field, which stays open, and the board shows no notice', async () => {
    renderBoard()
    await ready()
    await openIssue('BRK-2 The story')
    await userEvent.click(await screen.findByRole('button', { name: 'Make subtask of…' }))
    const dialog = await screen.findByRole('dialog', { name: 'Make BRK-2 a subtask' })
    vi.mocked(api.moveIssue).mockRejectedValue(new ApiError('Cannot go there', 400, { field: 'parentId' }))
    await userEvent.selectOptions(within(dialog).getByLabelText('Parent'), 'None')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move' }))
    expect(await within(dialog).findByText('Cannot go there')).toBeInTheDocument()
    expect(dialog).toHaveAttribute('aria-hidden', 'false')
    expect(screen.queryByText(/BRK-2 is now/)).toBeNull()
  })
})

describe('BoardPage: archived project', () => {
  it('E33: no Make subtask of… and no Promote in the panel', async () => {
    renderBoard(archivedProject)
    await ready()
    await openIssue('BRK-2 The story')
    await screen.findByLabelText('Status')
    expect(screen.queryByRole('button', { name: 'Make subtask of…' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Promote' })).toBeNull()
  })
})
