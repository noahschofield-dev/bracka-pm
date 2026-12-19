import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Issue, MoveToProjectBody } from '../../../shared/issue.ts'
import type { Project } from '../../../shared/project.ts'
import { makeIssue, otherProject, project, scheme, workflow } from '../../test/fixtures'
import MoveToProjectModal from './MoveToProjectModal'

vi.mock('./fields', async () => await import('../../test/fakeFields'))

const epic = makeIssue({ id: 'e', number: 2, title: 'Epic', typeId: 't-epic' })
const story = makeIssue({ id: 's', number: 5, title: 'Story', typeId: 't-story', parentId: 'e' })
const sub1 = makeIssue({ id: 'sub1', number: 6, typeId: 't-sub', parentId: 's' })
const sub2 = makeIssue({ id: 'sub2', number: 7, typeId: 't-sub', parentId: 's' })
const story2 = makeIssue({ id: 's2', number: 8, typeId: 't-story', parentId: 'e' })
const issues = [epic, story, sub1, sub2, story2]
const hr: Project = { ...otherProject, id: 'p-hr', key: 'HR', name: 'People' }
const archived: Project = { ...otherProject, id: 'p-old', key: 'OLD', name: 'Old stuff', archivedAt: '2026-12-10T10:00:00.000Z' }

function setup(issue: Issue | null, projects: Project[], onMove = vi.fn<(body: MoveToProjectBody) => Promise<void>>(async () => {})) {
  const onClose = vi.fn()
  render(<MoveToProjectModal open issue={issue} issues={issues} projects={projects} schemes={[scheme]} workflows={[workflow]} onClose={onClose} onMove={onMove} />)
  return { onMove, onClose }
}

beforeEach(() => vi.clearAllMocks())

describe('MoveToProjectModal', () => {
  it('E44: the title and project options exclude the current and archived projects', () => {
    setup(epic, [project, otherProject, hr, archived])
    expect(screen.getByText('Move BRK-2 to another project')).toBeInTheDocument()
    expect(Array.from((screen.getByLabelText('Project') as HTMLSelectElement).options).map((o) => o.textContent)).toEqual([
      'Operations',
      'People',
    ])
  })

  it('E44: counts every descendant, at any depth, and has no parent note for a top-level issue', async () => {
    const user = userEvent.setup()
    const { onMove } = setup(epic, [project, otherProject])
    expect(screen.getByText('BRK-2 and its 4 child issues get new keys. Their old keys keep working.')).toBeInTheDocument()
    expect(screen.queryByText(/will be removed from its parent/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Move' }))
    expect(onMove).toHaveBeenCalledWith({ projectId: 'p-ops' })
    expect(onMove.mock.calls[0][0]).not.toHaveProperty('detach')
  })

  it('E44: a single child uses the singular', () => {
    const lone = makeIssue({ id: 'lone', number: 20, typeId: 't-story' })
    const only = makeIssue({ id: 'only', number: 21, typeId: 't-sub', parentId: 'lone' })
    render(
      <MoveToProjectModal open issue={lone} issues={[lone, only]} projects={[project, otherProject]} schemes={[scheme]} workflows={[workflow]} onClose={vi.fn()} onMove={vi.fn()} />,
    )
    expect(screen.getByText('BRK-20 and its 1 child issue get new keys. Their old keys keep working.')).toBeInTheDocument()
  })

  it('E44: no children leaves the child part out', () => {
    setup(sub1, [project, otherProject])
    expect(screen.queryByText(/child issue/)).not.toBeInTheDocument()
    expect(screen.getByText(/BRK-6 gets a new key/)).toBeInTheDocument()
  })

  it('E44: an issue with a parent says it will be removed from it and sends detach: true', async () => {
    const user = userEvent.setup()
    const { onMove } = setup(story, [project, otherProject])
    expect(screen.getByText('BRK-5 will be removed from its parent BRK-2.')).toBeInTheDocument()
    expect(screen.getByText('BRK-5 and its 2 child issues get new keys. Their old keys keep working.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Move' }))
    expect(onMove).toHaveBeenCalledWith({ projectId: 'p-ops', detach: true })
  })

  it('E44: the chosen project is sent', async () => {
    const user = userEvent.setup()
    const { onMove } = setup(epic, [project, otherProject, hr])
    await user.selectOptions(screen.getByLabelText('Project'), 'p-hr')
    await user.click(screen.getByRole('button', { name: 'Move' }))
    expect(onMove).toHaveBeenCalledWith({ projectId: 'p-hr' })
  })

  it('E44: a server error shows under Project and keeps the dialog open and usable', async () => {
    const user = userEvent.setup()
    const onMove = vi.fn().mockRejectedValue(new Error("Operations is archived, so it can't be changed. Restore it first."))
    const { onClose } = setup(epic, [project, otherProject], onMove)
    await user.click(screen.getByRole('button', { name: 'Move' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("Operations is archived, so it can't be changed. Restore it first.")
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Move' })).toBeEnabled()
  })

  it('E44: with no other active project it says so and Move is disabled', () => {
    setup(epic, [project, archived])
    expect(screen.getByText("There's no other project to move it to.")).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Move' })).toBeDisabled()
    expect(screen.queryByLabelText('Project')).not.toBeInTheDocument()
  })

  it('E43: a double click on Move sends one request', async () => {
    const user = userEvent.setup()
    let resolve!: () => void
    const onMove = vi.fn(() => new Promise<void>((r) => (resolve = r)))
    setup(epic, [project, otherProject], onMove)
    await user.dblClick(screen.getByRole('button', { name: 'Move' }))
    expect(onMove).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Moving…' })).toBeDisabled()
    resolve()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Move' })).toBeEnabled())
  })

  it('Cancel closes the dialog', async () => {
    const user = userEvent.setup()
    const { onClose } = setup(epic, [project, otherProject])
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalled()
  })
})
