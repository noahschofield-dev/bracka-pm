import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { Issue } from '../../../shared/issue.ts'
import type { Project } from '../../../shared/project.ts'
import { ApiError } from '../../lib/api'
import { ada, hierarchy, makeIssue, otherProject, project, users } from '../../test/fixtures'
import * as api from './api'
import CreateIssueModal from './CreateIssueModal'

vi.mock('./api')
vi.mock('./fields', async () => await import('../../test/fakeFields'))

const third: Project = { ...otherProject, id: 'p-hr', key: 'HR', name: 'People' }
const archived: Project = { ...otherProject, id: 'p-old', key: 'OLD', name: 'Old stuff', archivedAt: '2026-12-10T10:00:00.000Z' }
const epic = makeIssue({ id: 'epic-1', number: 1, title: 'Big epic', typeId: 't-epic' })
const opsEpic = makeIssue({ id: 'ops-epic', projectId: 'p-ops', number: 1, key: 'OPS-1', title: 'Ops epic', typeId: 't-epic' })
const hrEpic = makeIssue({ id: 'hr-epic', projectId: 'p-hr', number: 1, key: 'HR-1', title: 'People epic', typeId: 't-epic' })

let onClose: Mock<() => void>
let onCreated: Mock<(issue: Issue, opts: { keepOpen: boolean }) => void>

function setup(props: Partial<React.ComponentProps<typeof CreateIssueModal>> = {}) {
  render(
    <CreateIssueModal
      open
      onClose={onClose}
      onCreated={onCreated}
      hierarchy={hierarchy}
      projects={[project, otherProject, third, archived]}
      project={project}
      issues={[epic]}
      users={users}
      labels={[]}
      currentUser={ada}
      {...props}
    />,
  )
}

const select = (name: string) => screen.getByLabelText(name) as HTMLSelectElement
const parentLabels = () => Array.from(select('Parent').options).map((o) => o.textContent)
const createButton = () => screen.getByRole('button', { name: /^Creat(e issue|ing)/ })

beforeEach(() => {
  vi.resetAllMocks()
  onClose = vi.fn()
  onCreated = vi.fn()
  vi.mocked(api.createIssue).mockResolvedValue(makeIssue({ id: 'new', number: 12 }))
})

describe('CreateIssueModal: Project field', () => {
  it('E40: defaults to the current project and offers only active projects', () => {
    setup()
    expect(select('Project').value).toBe('p-brk')
    expect(Array.from(select('Project').options).map((o) => o.textContent)).toEqual(['Bracka', 'Operations', 'People'])
  })

  it('E40: the Project field comes first in the form', () => {
    setup()
    const labels = screen.getAllByRole('combobox').map((el) => el.id)
    expect(labels[0]).toBe('issue-project')
  })

  it('E40: creating sends the chosen projectId', async () => {
    const user = userEvent.setup()
    vi.mocked(api.listIssues).mockResolvedValue([opsEpic])
    setup()
    await user.selectOptions(select('Project'), 'p-ops')
    await user.type(screen.getByLabelText('Summary'), 'Hello')
    await user.click(createButton())
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    expect(api.createIssue).toHaveBeenCalledWith(expect.objectContaining({ projectId: 'p-ops', title: 'Hello' }))
  })

  it('E40: creating without touching the field sends the current project', async () => {
    const user = userEvent.setup()
    setup()
    await user.type(screen.getByLabelText('Summary'), 'Hello')
    await user.click(createButton())
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    expect(api.createIssue).toHaveBeenCalledWith(expect.objectContaining({ projectId: 'p-brk' }))
  })

  it('E40: changing the project clears Parent and offers that project\'s issues', async () => {
    const user = userEvent.setup()
    vi.mocked(api.listIssues).mockResolvedValue([opsEpic])
    setup()
    await user.selectOptions(select('Type'), 't-story')
    await user.selectOptions(select('Parent'), 'epic-1')
    expect(select('Parent').value).toBe('epic-1')

    await user.selectOptions(select('Project'), 'p-ops')
    expect(api.listIssues).toHaveBeenCalledWith('p-ops')
    expect(select('Parent').value).toBe('')
    await waitFor(() => expect(select('Parent')).toBeEnabled())
    expect(parentLabels()).toEqual(['None', 'OPS-1 Ops epic'])

    await user.selectOptions(select('Project'), 'p-brk')
    expect(parentLabels()).toEqual(['None', 'BRK-1 Big epic'])
  })

  it('E40: Parent is disabled while the other project loads', async () => {
    const user = userEvent.setup()
    let resolve!: (issues: Issue[]) => void
    vi.mocked(api.listIssues).mockReturnValue(new Promise((r) => (resolve = r)))
    setup()
    await user.selectOptions(select('Type'), 't-story')
    await user.selectOptions(select('Project'), 'p-ops')
    expect(select('Parent')).toBeDisabled()
    expect(screen.getByText("Loading that project's issues…")).toHaveAttribute('role', 'status')
    resolve([opsEpic])
    await waitFor(() => expect(select('Parent')).toBeEnabled())
  })

  it('E40: a slow earlier response does not replace a later one', async () => {
    const user = userEvent.setup()
    let resolveOps!: (issues: Issue[]) => void
    vi.mocked(api.listIssues).mockImplementation((id: string) =>
      id === 'p-ops' ? new Promise((r) => (resolveOps = r)) : Promise.resolve([hrEpic]),
    )
    setup()
    await user.selectOptions(select('Type'), 't-story')
    await user.selectOptions(select('Project'), 'p-ops')
    await user.selectOptions(select('Project'), 'p-hr')
    await waitFor(() => expect(parentLabels()).toEqual(['None', 'HR-1 People epic']))
    resolveOps([opsEpic])
    await new Promise((r) => setTimeout(r, 20))
    expect(parentLabels()).toEqual(['None', 'HR-1 People epic'])
    expect(select('Parent')).toBeEnabled()
  })

  it('E40: a slow response for a project the user already left does not replace this project\'s parents', async () => {
    const user = userEvent.setup()
    let resolveOps!: (issues: Issue[]) => void
    vi.mocked(api.listIssues).mockReturnValue(new Promise((r) => (resolveOps = r)))
    setup()
    await user.selectOptions(select('Type'), 't-story')
    await user.selectOptions(select('Project'), 'p-ops')
    await user.selectOptions(select('Project'), 'p-brk')
    resolveOps([opsEpic])
    await new Promise((r) => setTimeout(r, 20))
    expect(parentLabels()).toEqual(['None', 'BRK-1 Big epic'])
  })

  it('E40: a failed load keeps Parent disabled with a note, and creating still works', async () => {
    const user = userEvent.setup()
    vi.mocked(api.listIssues).mockRejectedValue(new ApiError('boom', 500))
    setup()
    await user.selectOptions(select('Type'), 't-story')
    await user.selectOptions(select('Project'), 'p-ops')
    expect(await screen.findByText("Couldn't load that project's issues. You can set a parent later.")).toBeInTheDocument()
    expect(select('Parent')).toBeDisabled()
    await user.type(screen.getByLabelText('Summary'), 'Still created')
    await user.click(createButton())
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    const sent = vi.mocked(api.createIssue).mock.calls[0][0]
    expect(sent).toMatchObject({ projectId: 'p-ops', title: 'Still created' })
    expect(sent.parentId).toBeUndefined()
  })

  it('E40: "Create another" keeps the chosen project', async () => {
    const user = userEvent.setup()
    vi.mocked(api.listIssues).mockResolvedValue([opsEpic])
    setup()
    await user.selectOptions(select('Project'), 'p-ops')
    await user.click(screen.getByLabelText('Create another'))
    await user.type(screen.getByLabelText('Summary'), 'First')
    await user.click(createButton())
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(expect.anything(), { keepOpen: true }))
    expect(select('Project').value).toBe('p-ops')
    expect(screen.getByLabelText('Summary')).toHaveValue('')
  })

  it('E40: changing only the project counts as unsaved input for the discard guard', async () => {
    const user = userEvent.setup()
    vi.mocked(api.listIssues).mockResolvedValue([])
    setup()
    await user.selectOptions(select('Project'), 'p-ops')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Discard this issue?')
    expect(onClose).not.toHaveBeenCalled()
  })

  it('E40: a server error on projectId appears under Project and the dialog stays open', async () => {
    const user = userEvent.setup()
    vi.mocked(api.createIssue).mockRejectedValue(
      new ApiError("Bracka is archived, so it can't be changed. Restore it first.", 400, { field: 'projectId' }),
    )
    setup()
    await user.type(screen.getByLabelText('Summary'), 'Hello')
    await user.click(createButton())
    expect(await screen.findByText("Bracka is archived, so it can't be changed. Restore it first.")).toBeInTheDocument()
    expect(onCreated).not.toHaveBeenCalled()
  })
})

describe('E42: Add child issue', () => {
  it('Project is disabled and set to the parent\'s project', () => {
    setup({ parentId: 'epic-1' })
    expect(select('Project')).toBeDisabled()
    expect(select('Project').value).toBe('p-brk')
    expect(select('Parent').value).toBe('epic-1')
  })

  it('a parent in an archived project still shows as the (disabled) value', () => {
    const archivedEpic = makeIssue({ id: 'old-epic', projectId: 'p-old', number: 1, key: 'OLD-1', typeId: 't-epic' })
    setup({ parentId: 'old-epic', issues: [archivedEpic] })
    expect(select('Project')).toBeDisabled()
    expect(select('Project').value).toBe('p-old')
  })

  it('creating sends the parent\'s project', async () => {
    const user = userEvent.setup()
    setup({ parentId: 'epic-1' })
    await user.type(screen.getByLabelText('Summary'), 'Child')
    await user.click(createButton())
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    expect(api.createIssue).toHaveBeenCalledWith(expect.objectContaining({ projectId: 'p-brk', parentId: 'epic-1' }))
  })
})

describe('E38 and E39: Add child issue under an item listed from another project', () => {
  // BRK's epic was added to OPS, so the OPS board lists it. The open project is OPS.
  const shared = makeIssue({
    id: 'shared',
    number: 5,
    key: 'BRK-5',
    title: 'Shared epic',
    typeId: 't-epic',
    extraProjects: [{ projectId: 'p-ops', sectionId: 's-ops-1', rank: 'z1' }],
  })

  it('E38: parent choices come from the open list, so the parent shows without loading the other project', async () => {
    setup({ project: otherProject, issues: [shared], parentId: 'shared' })
    expect(select('Project')).toBeDisabled()
    expect(select('Project').value).toBe('p-brk')
    expect(select('Parent').value).toBe('shared')
    expect(parentLabels()).toContain('BRK-5 Shared epic')
    expect(api.listIssues).not.toHaveBeenCalled()
  })

  it('E38: creating sends the parent\'s home project and the parent id', async () => {
    const user = userEvent.setup()
    setup({ project: otherProject, issues: [shared], parentId: 'shared' })
    await user.type(screen.getByLabelText('Summary'), 'Child')
    await user.click(createButton())
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    expect(api.createIssue).toHaveBeenCalledWith(expect.objectContaining({ projectId: 'p-brk', parentId: 'shared' }))
    expect(api.listIssues).not.toHaveBeenCalled()
  })

  it('E39: a normal create in the open project never offers another project\'s item as a parent', async () => {
    const user = userEvent.setup()
    setup({ project: otherProject, issues: [shared, opsEpic] })
    expect(select('Project').value).toBe('p-ops')
    await user.selectOptions(select('Type'), 't-story')
    expect(parentLabels()).toContain('OPS-1 Ops epic')
    expect(parentLabels()).not.toContain('BRK-5 Shared epic')
  })
})
