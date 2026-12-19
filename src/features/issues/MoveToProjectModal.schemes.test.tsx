import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Issue, MoveToProjectBody } from '../../../shared/issue.ts'
import type { Project } from '../../../shared/project.ts'
import { ApiError } from '../../lib/api'
import { makeIssue, otherProject, otherScheme, project, scheme, workflow } from '../../test/fixtures'
import MoveToProjectModal from './MoveToProjectModal'

vi.mock('./fields', async () => await import('../../test/fakeFields'))

const phased: Project = { ...otherProject, schemeId: 'sch-2' } // Operations, on the second scheme
const same: Project = { ...otherProject, id: 'p-hr', key: 'HR', name: 'People' } // same scheme as BRK
const epic = makeIssue({ id: 'e', number: 2, title: 'Epic', typeId: 't-epic' })
const story = makeIssue({ id: 's', number: 5, title: 'Story', typeId: 't-story', parentId: 'e' })
const task = makeIssue({ id: 't', number: 6, title: 'Task', typeId: 't-task', parentId: 'e' })
const issues: Issue[] = [epic, story, task]

type Props = Partial<React.ComponentProps<typeof MoveToProjectModal>>
function setup(issue: Issue | null, props: Props = {}, onMove = vi.fn<(body: MoveToProjectBody) => Promise<void>>(async () => {})) {
  render(
    <MoveToProjectModal
      open
      issue={issue}
      issues={issues}
      projects={[project, same, phased]}
      schemes={[scheme, otherScheme]}
      workflows={[workflow]}
      onClose={vi.fn()}
      onMove={onMove}
      {...props}
    />,
  )
  return { onMove }
}
const projectSelect = () => screen.getByLabelText('Project') as HTMLSelectElement
const move = () => screen.getByRole('button', { name: /^Mov(e|ing)/ })

beforeEach(() => vi.clearAllMocks())

describe('MoveToProjectModal across schemes', () => {
  it('E39: a target on the same scheme shows no mapping and sends no typeMap', async () => {
    const user = userEvent.setup()
    const { onMove } = setup(epic)
    expect(projectSelect().value).toBe('p-hr')
    expect(screen.queryByText(/uses another hierarchy/)).not.toBeInTheDocument()
    await user.click(move())
    expect(onMove).toHaveBeenCalledWith({ projectId: 'p-hr' })
    expect(onMove.mock.calls[0][0]).not.toHaveProperty('typeMap')
  })

  it('E39: choosing a project on another scheme shows the mapping for the types being moved, and Move waits for every choice', async () => {
    const user = userEvent.setup()
    const { onMove } = setup(epic)
    await user.selectOptions(projectSelect(), 'p-ops')
    expect(screen.getByText('Operations uses another hierarchy, Phased scheme. Choose a type for each type being moved.')).toBeInTheDocument()
    // Epic (1), Story (1) and Task (1) are being moved; Sub-task is not.
    expect(screen.getByLabelText('Epic (1 issue)')).toHaveValue('')
    expect(screen.getByLabelText('Story (1 issue)')).toHaveValue('')
    expect(screen.getByLabelText('Task (1 issue)')).toHaveValue('t2-task')
    expect(screen.queryByLabelText(/Sub-task/)).not.toBeInTheDocument()
    expect(move()).toBeDisabled()
    await user.selectOptions(screen.getByLabelText('Epic (1 issue)'), 't2-phase')
    expect(move()).toBeDisabled()
    await user.selectOptions(screen.getByLabelText('Story (1 issue)'), 't2-task')
    expect(move()).toBeEnabled()
    await user.click(move())
    expect(onMove).toHaveBeenCalledWith({
      projectId: 'p-ops',
      typeMap: { 't-epic': 't2-phase', 't-story': 't2-task', 't-task': 't2-task' },
    })
  })

  it('E39: the mapping goes away again when the target changes back to a project on the same scheme', async () => {
    const user = userEvent.setup()
    const { onMove } = setup(epic)
    await user.selectOptions(projectSelect(), 'p-ops')
    expect(screen.getByLabelText('Epic (1 issue)')).toBeInTheDocument()
    await user.selectOptions(projectSelect(), 'p-hr')
    expect(screen.queryByLabelText('Epic (1 issue)')).not.toBeInTheDocument()
    expect(move()).toBeEnabled()
    await user.click(move())
    expect(onMove).toHaveBeenCalledWith({ projectId: 'p-hr' })
  })

  it('E39: changing the target resets the choices to the suggestion', async () => {
    const user = userEvent.setup()
    setup(epic, { projects: [project, phased, { ...phased, id: 'p-x', key: 'XX', name: 'Other phased' }] })
    await user.selectOptions(projectSelect(), 'p-ops')
    await user.selectOptions(screen.getByLabelText('Epic (1 issue)'), 't2-phase')
    await user.selectOptions(projectSelect(), 'p-x')
    expect(screen.getByLabelText('Epic (1 issue)')).toHaveValue('')
  })

  it('R3: the project the dialog opens on is on another scheme: Task is preselected, Epic blank, Move disabled', async () => {
    const user = userEvent.setup()
    const { onMove } = setup(epic, { projects: [project, phased, same] })
    expect(projectSelect().value).toBe('p-ops')
    expect(screen.getByLabelText('Task (1 issue)')).toHaveValue('t2-task')
    expect(screen.getByLabelText('Epic (1 issue)')).toHaveValue('')
    expect(screen.getByLabelText('Story (1 issue)')).toHaveValue('')
    expect(move()).toBeDisabled()
    await user.selectOptions(screen.getByLabelText('Epic (1 issue)'), 't2-phase')
    await user.selectOptions(screen.getByLabelText('Story (1 issue)'), 't2-task')
    await user.click(move())
    expect(onMove).toHaveBeenCalledWith({
      projectId: 'p-ops',
      typeMap: { 't-epic': 't2-phase', 't-story': 't2-task', 't-task': 't2-task' },
    })
  })

  it('R3: the user\'s own choice wins over the suggestion and is the one sent', async () => {
    const user = userEvent.setup()
    const { onMove } = setup(epic, { projects: [project, phased] })
    await user.selectOptions(screen.getByLabelText('Task (1 issue)'), 't2-phase')
    await user.selectOptions(screen.getByLabelText('Epic (1 issue)'), 't2-phase')
    await user.selectOptions(screen.getByLabelText('Story (1 issue)'), 't2-phase')
    expect(screen.getByLabelText('Task (1 issue)')).toHaveValue('t2-phase')
    await user.click(move())
    expect(onMove).toHaveBeenCalledWith({
      projectId: 'p-ops',
      typeMap: { 't-epic': 't2-phase', 't-story': 't2-phase', 't-task': 't2-phase' },
    })
  })

  it('a preselected type can be set back to "Choose a type", which disables Move until one is chosen', async () => {
    const user = userEvent.setup()
    setup(epic, { projects: [project, phased] })
    await user.selectOptions(screen.getByLabelText('Epic (1 issue)'), 't2-phase')
    await user.selectOptions(screen.getByLabelText('Story (1 issue)'), 't2-task')
    expect(move()).toBeEnabled()
    await user.selectOptions(screen.getByLabelText('Task (1 issue)'), '')
    expect(screen.getByLabelText('Task (1 issue)')).toHaveValue('')
    expect(screen.getByLabelText('Epic (1 issue)')).toHaveValue('t2-phase')
    expect(move()).toBeDisabled()
    await user.selectOptions(screen.getByLabelText('Task (1 issue)'), 't2-task')
    expect(move()).toBeEnabled()
  })

  it('R3: the suggestion appears when the schemes arrive after the dialog opened', () => {
    const view = render(
      <MoveToProjectModal open issue={epic} issues={issues} projects={[project, phased]} schemes={null} workflows={[workflow]} onClose={vi.fn()} onMove={vi.fn()} />,
    )
    expect(screen.getByText("Issue types couldn't be loaded.")).toBeInTheDocument()
    view.rerender(
      <MoveToProjectModal open issue={epic} issues={issues} projects={[project, phased]} schemes={[scheme, otherScheme]} workflows={[workflow]} onClose={vi.fn()} onMove={vi.fn()} />,
    )
    expect(screen.getByLabelText('Task (1 issue)')).toHaveValue('t2-task')
    expect(screen.getByLabelText('Epic (1 issue)')).toHaveValue('')
  })

  it('R3: reopening the dialog shows the suggestion again and drops the earlier choices', async () => {
    const user = userEvent.setup()
    const props = { issue: epic, issues, projects: [project, phased], schemes: [scheme, otherScheme], workflows: [workflow], onClose: vi.fn(), onMove: vi.fn() }
    const view = render(<MoveToProjectModal open {...props} />)
    await user.selectOptions(screen.getByLabelText('Epic (1 issue)'), 't2-phase')
    await user.selectOptions(screen.getByLabelText('Task (1 issue)'), 't2-phase')
    view.rerender(<MoveToProjectModal open={false} {...props} />)
    view.rerender(<MoveToProjectModal open {...props} />)
    expect(screen.getByLabelText('Task (1 issue)')).toHaveValue('t2-task')
    expect(screen.getByLabelText('Epic (1 issue)')).toHaveValue('')
    expect(move()).toBeDisabled()
  })

  it('R3: choices do not leak to another target on the same scheme, and the suggestion is back when returning', async () => {
    const user = userEvent.setup()
    setup(epic, { projects: [project, phased, { ...phased, id: 'p-x', key: 'XX', name: 'Other phased' }] })
    await user.selectOptions(screen.getByLabelText('Epic (1 issue)'), 't2-phase')
    await user.selectOptions(screen.getByLabelText('Task (1 issue)'), 't2-phase')
    await user.selectOptions(projectSelect(), 'p-x')
    expect(screen.getByLabelText('Epic (1 issue)')).toHaveValue('')
    expect(screen.getByLabelText('Task (1 issue)')).toHaveValue('t2-task')
  })

  it('E39: only the types of the moved subtree are listed (a leaf lists one type)', async () => {
    const user = userEvent.setup()
    setup(story)
    await user.selectOptions(projectSelect(), 'p-ops')
    expect(screen.getByLabelText('Story (1 issue)')).toBeInTheDocument()
    expect(screen.queryByLabelText(/Epic \(/)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/Task \(/)).not.toBeInTheDocument()
  })

  it('E39: a refused move shows the ConflictAlert with the list and keeps the dialog usable', async () => {
    const user = userEvent.setup()
    const onMove = vi.fn<(body: MoveToProjectBody) => Promise<void>>().mockRejectedValue(
      new ApiError("Can't move BRK-2 to Operations: 2 issues would no longer be one level below their parent.", 400, {
        conflicts: { count: 2, issues: [{ id: 's', key: 'BRK-5', number: 5, title: 'Story' }, { id: 't', key: 'BRK-6', number: 6, title: 'Task' }] },
      }),
    )
    setup(epic, {}, onMove)
    await user.selectOptions(projectSelect(), 'p-ops')
    await user.selectOptions(screen.getByLabelText('Epic (1 issue)'), 't2-phase')
    await user.selectOptions(screen.getByLabelText('Story (1 issue)'), 't2-task')
    await user.click(move())
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("Can't move BRK-2 to Operations")
    await user.click(within(alert).getByRole('button', { name: 'Show me (2)' }))
    expect(within(alert).getByText('BRK-5 Story')).toBeInTheDocument()
    expect(move()).toBeEnabled()
    expect(screen.getByLabelText('Story (1 issue)')).toHaveValue('t2-task')
  })

  it('E39: with the schemes not loaded, a move to another scheme is disabled with a message; a same-scheme move still works', async () => {
    const user = userEvent.setup()
    const { onMove } = setup(epic, { schemes: null })
    expect(move()).toBeEnabled()
    await user.selectOptions(projectSelect(), 'p-ops')
    expect(screen.getByText("Issue types couldn't be loaded.")).toBeInTheDocument()
    expect(move()).toBeDisabled()
    await user.selectOptions(projectSelect(), 'p-hr')
    await user.click(move())
    await waitFor(() => expect(onMove).toHaveBeenCalledWith({ projectId: 'p-hr' }))
  })

  it('E39: an issue with a parent sends detach and the typeMap together', async () => {
    const user = userEvent.setup()
    const { onMove } = setup(story)
    await user.selectOptions(projectSelect(), 'p-ops')
    await user.selectOptions(screen.getByLabelText('Story (1 issue)'), 't2-task')
    await user.click(move())
    expect(onMove).toHaveBeenCalledWith({ projectId: 'p-ops', detach: true, typeMap: { 't-story': 't2-task' } })
  })
})
