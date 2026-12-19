import { act, render, screen, waitFor } from '@testing-library/react'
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
import { makeIssue, otherProject, otherScheme, project, scheme, users, workflow } from '../test/fixtures'
import BoardPage from './BoardPage'

// The real board is a Syncfusion Kanban, which doesn't run in jsdom.
vi.mock('../components/KanbanBoard/KanbanBoard', () => ({
  default: (props: { issues: Issue[]; hierarchies: { id: string }[] | null; onOpenIssue: (id: string) => void }) => (
    <div data-testid="kanban" data-schemes={(props.hierarchies ?? []).map((h) => h.id).join(',')}>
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

// OPS uses the second scheme; BRK-5 lives in BRK (first scheme) and is shown in OPS.
const opsProject: Project = { ...otherProject, schemeId: 'sch-2' }
const own = makeIssue({ id: 'own', projectId: 'p-ops', number: 1, key: 'OPS-1', title: 'Own', typeId: 't2-task', sectionId: 's-ops-1' })
const extra = makeIssue({
  id: 'extra',
  number: 5,
  key: 'BRK-5',
  title: 'Shared',
  typeId: 't-epic',
  extraProjects: [{ projectId: 'p-ops', sectionId: 's-ops-1', rank: 'z1' }],
})

function renderBoard(current: Project, listed: Issue[]) {
  vi.mocked(api.listIssues).mockResolvedValue(listed)
  const slot = document.body.appendChild(document.createElement('div'))
  return render(
    <SidePanelSlotContext.Provider value={slot}>
      <ProjectsContext.Provider
        value={{ projects: [project, opsProject], loading: false, error: null, reload: async () => {}, upsertProject: () => {} }}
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
const typeSelect = () => document.getElementById('issue-details-type') as HTMLSelectElement
const typeOptions = () => Array.from(typeSelect().options).map((o) => o.textContent)

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  vi.mocked(hierarchyApi.listSchemes).mockResolvedValue([scheme, otherScheme])
  vi.mocked(workflowsApi.listWorkflows).mockResolvedValue([workflow])
  vi.mocked(usersApi.listUsers).mockResolvedValue(users)
  vi.mocked(api.listLabels).mockResolvedValue([])
})

describe('BoardPage with items from two schemes', () => {
  it('E33: the board gets the project\'s scheme first, then the scheme of the extra item', async () => {
    renderBoard(opsProject, [own, extra])
    await ready()
    expect(screen.getByTestId('kanban')).toHaveAttribute('data-schemes', 'sch-2,sch-1')
  })

  it('E33: with no extra items the board gets only the project\'s scheme', async () => {
    renderBoard(opsProject, [own])
    await ready()
    expect(screen.getByTestId('kanban')).toHaveAttribute('data-schemes', 'sch-2')
  })

  it('E35: the details panel of an extra item offers only its home scheme\'s types', async () => {
    renderBoard(opsProject, [own, extra])
    await ready()
    await userEvent.click(screen.getByRole('button', { name: 'BRK-5 Shared' }))
    await screen.findByRole('heading', { name: 'Projects' })
    expect(typeOptions()).toEqual(['Epic', 'Story', 'Task', 'Sub-task'])
    expect(typeOptions()).not.toContain('Phase')
    expect(typeSelect()).toHaveValue('t-epic')
  })

  it('E35: the details panel of an own item offers the project\'s scheme types', async () => {
    renderBoard(opsProject, [own, extra])
    await ready()
    await userEvent.click(screen.getByRole('button', { name: 'OPS-1 Own' }))
    await waitFor(() => expect(typeSelect()).toBeTruthy())
    expect(typeOptions()).toEqual(['Phase', 'Task'])
    expect(typeSelect()).toHaveValue('t2-task')
  })

  it('E35: changing the type of an extra item sends a type of its home scheme', async () => {
    vi.mocked(api.updateIssue).mockResolvedValue({ ...extra, typeId: 't-story' })
    renderBoard(opsProject, [own, extra])
    await ready()
    await userEvent.click(screen.getByRole('button', { name: 'BRK-5 Shared' }))
    await waitFor(() => expect(typeSelect()).toBeTruthy())
    await userEvent.selectOptions(typeSelect(), 't-story')
    await waitFor(() => expect(api.updateIssue).toHaveBeenCalledWith('extra', { typeId: 't-story' }))
  })
})
