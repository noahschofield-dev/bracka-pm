import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Issue, MoveToProjectBody } from '../../../shared/issue.ts'
import type { Project } from '../../../shared/project.ts'
import { makeIssue, otherProject, otherScheme, otherWorkflow, project, scheme, workflow } from '../../test/fixtures'
import MoveToProjectModal from './MoveToProjectModal'

vi.mock('./fields', async () => await import('../../test/fakeFields'))

// Operations on the other workflow; People on the same workflow as BRK; Press on both another scheme and another workflow.
const ops: Project = { ...otherProject, workflowId: 'wf-2' }
const people: Project = { ...otherProject, id: 'p-hr', key: 'HR', name: 'People' }
const press: Project = { ...otherProject, id: 'p-press', key: 'PRS', name: 'Press', schemeId: 'sch-2', workflowId: 'wf-2' }
const epic = makeIssue({ id: 'e', number: 2, title: 'Epic', typeId: 't-epic', statusId: 'st-progress', statusCategory: 'in_progress' })
const story = makeIssue({ id: 's', number: 5, title: 'Story', typeId: 't-story', parentId: 'e', statusId: 'st-done', statusCategory: 'done' })
const task = makeIssue({ id: 't', number: 6, title: 'Task', typeId: 't-task', parentId: 'e', statusId: 'st-done', statusCategory: 'done' })
const issues: Issue[] = [epic, story, task]

type Props = Partial<React.ComponentProps<typeof MoveToProjectModal>>
function setup(props: Props = {}, onMove = vi.fn<(body: MoveToProjectBody) => Promise<void>>(async () => {})) {
  render(
    <MoveToProjectModal
      open
      issue={epic}
      issues={issues}
      projects={[project, people, ops, press]}
      schemes={[scheme, otherScheme]}
      workflows={[workflow, otherWorkflow]}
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

describe('MoveToProjectModal across workflows', () => {
  it('E46: a target on the same workflow shows no status mapping and sends no statusMap', async () => {
    const user = userEvent.setup()
    const { onMove } = setup()
    expect(projectSelect().value).toBe('p-hr')
    expect(screen.queryByText(/uses another workflow/)).not.toBeInTheDocument()
    await user.click(move())
    expect(onMove).toHaveBeenCalledWith({ projectId: 'p-hr' })
    expect(onMove.mock.calls[0][0]).not.toHaveProperty('statusMap')
  })

  it('E46: a target on another workflow shows the mapping for the statuses being moved; Move waits for every choice', async () => {
    const user = userEvent.setup()
    const { onMove } = setup()
    await user.selectOptions(projectSelect(), 'p-ops')
    expect(screen.getByText('Operations uses another workflow, Publishing. Choose a status for each status being moved.')).toBeInTheDocument()
    // In progress (1 issue: the epic) and Done (2: story and task) are moving; To do is not.
    expect(screen.getByLabelText('In progress (1 issue)')).toBeInTheDocument()
    expect(screen.getByLabelText('Done (2 issues)')).toBeInTheDocument()
    expect(screen.queryByLabelText(/^To do/)).not.toBeInTheDocument()
    // The matching status of each category is preselected, so Move is possible straight away.
    expect(screen.getByLabelText('In progress (1 issue)')).toHaveValue('st2-review')
    expect(screen.getByLabelText('Done (2 issues)')).toHaveValue('st2-published')
    await user.selectOptions(screen.getByLabelText('Done (2 issues)'), '')
    expect(move()).toBeDisabled()
    await user.selectOptions(screen.getByLabelText('Done (2 issues)'), 'st2-draft')
    expect(move()).toBeEnabled()
    await user.click(move())
    expect(onMove).toHaveBeenCalledWith({ projectId: 'p-ops', statusMap: { 'st-progress': 'st2-review', 'st-done': 'st2-draft' } })
  })

  it('E46: the mapping goes away when the target changes back to the same workflow, and returns when it changes again', async () => {
    const user = userEvent.setup()
    setup()
    await user.selectOptions(projectSelect(), 'p-ops')
    expect(screen.getByLabelText('Done (2 issues)')).toBeInTheDocument()
    await user.selectOptions(projectSelect(), 'p-hr')
    expect(screen.queryByLabelText('Done (2 issues)')).not.toBeInTheDocument()
    await user.selectOptions(projectSelect(), 'p-ops')
    expect(screen.getByLabelText('Done (2 issues)')).toBeInTheDocument()
  })

  it('E46: with both another scheme and another workflow, both mappings show and Move needs both', async () => {
    const user = userEvent.setup()
    const { onMove } = setup()
    await user.selectOptions(projectSelect(), 'p-press')
    expect(screen.getByText(/uses another hierarchy, Phased scheme/)).toBeInTheDocument()
    expect(screen.getByText(/uses another workflow, Publishing/)).toBeInTheDocument()
    expect(move()).toBeDisabled()
    await user.selectOptions(screen.getByLabelText('Epic (1 issue)'), 't2-phase')
    await user.selectOptions(screen.getByLabelText('Story (1 issue)'), 't2-task')
    expect(move()).toBeEnabled()
    await user.selectOptions(screen.getByLabelText('In progress (1 issue)'), '')
    expect(move()).toBeDisabled()
    await user.selectOptions(screen.getByLabelText('In progress (1 issue)'), 'st2-review')
    await user.click(move())
    expect(onMove).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: 'p-press', statusMap: { 'st-progress': 'st2-review', 'st-done': 'st2-published' } }),
    )
    expect(onMove.mock.calls[0][0].typeMap).toBeDefined()
  })

  it('E41: workflows not loaded and the target on another workflow -> Move is disabled with "Statuses couldn\'t be loaded."; a same-workflow target still works', async () => {
    const user = userEvent.setup()
    setup({ workflows: null })
    expect(move()).toBeEnabled()
    await user.selectOptions(projectSelect(), 'p-ops')
    expect(screen.getByText("Statuses couldn't be loaded.")).toBeInTheDocument()
    expect(move()).toBeDisabled()
  })
})
