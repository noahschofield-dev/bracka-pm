import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Issue } from '../../../shared/issue.ts'
import type { Project } from '../../../shared/project.ts'
import { makeIssue, otherProject, project } from '../../test/fixtures'
import IssueProjects from './IssueProjects'

vi.mock('./fields', async () => await import('../../test/fakeFields'))

const opsTwo: Project = {
  ...otherProject,
  sections: [
    { id: 's-ops-1', name: 'Untitled section', position: 0 },
    { id: 's-ops-2', name: 'Doing', position: 1 },
  ],
}
const third: Project = { ...otherProject, id: 'p-thr', key: 'THR', name: 'Third', sections: [{ id: 's-thr-1', name: 'Untitled section', position: 0 }] }
const archivedProject: Project = { ...otherProject, id: 'p-old', key: 'OLD', name: 'Old stuff', archivedAt: '2026-12-10T10:00:00.000Z', sections: [{ id: 's-old-1', name: 'Untitled section', position: 0 }] }

const onAdd = vi.fn()
const onRemove = vi.fn()
const onSetSection = vi.fn()
const onOpenIssue = vi.fn()

function setup(issue: Issue, o: { issues?: Issue[]; projects?: Project[]; readOnly?: boolean } = {}) {
  const projects = o.projects ?? [project, opsTwo, third]
  return render(
    <IssueProjects
      issue={issue}
      issues={o.issues ?? [issue]}
      projects={projects}
      currentProject={project}
      readOnly={o.readOnly}
      onAdd={onAdd}
      onRemove={onRemove}
      onSetSection={onSetSection}
      onOpenIssue={onOpenIssue}
    />,
  )
}

const inOps = (): Issue =>
  makeIssue({
    id: 'a',
    number: 5,
    extraProjects: [{ projectId: 'p-ops', sectionId: 's-ops-1', rank: 'z1' }],
  })

beforeEach(() => {
  vi.resetAllMocks()
  onAdd.mockResolvedValue(undefined)
  onRemove.mockResolvedValue(undefined)
  onSetSection.mockResolvedValue(undefined)
})

describe('IssueProjects: root item', () => {
  it('E35: one row per project, home first with the text Home, and a Remove button named after item and project for extras only', () => {
    setup(inOps())
    const rows = screen.getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    expect(within(rows[0]).getByText('BRK')).toBeInTheDocument()
    expect(within(rows[0]).getByText('Home')).toBeInTheDocument()
    expect(within(rows[0]).queryByRole('button', { name: /^Remove/ })).toBeNull()
    expect(within(rows[1]).getByText('OPS')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remove BRK-5 from Operations' })).toBeInTheDocument()
  })

  it('E42: each section select is labelled "Section in <project>"', () => {
    setup(inOps(), { projects: [project, opsTwo] })
    expect(screen.getByLabelText('Section in Bracka')).toHaveValue('s-brk-1')
    expect(screen.getByLabelText('Section in Operations')).toHaveValue('s-ops-1')
    expect(screen.getByRole('heading', { name: 'Projects' })).toBeInTheDocument()
  })

  it('E35: changing the section calls onSetSection with that project and section, and announces it', async () => {
    const user = userEvent.setup()
    setup(inOps(), { projects: [project, opsTwo] })
    await user.selectOptions(screen.getByLabelText('Section in Operations'), 's-ops-2')
    expect(onSetSection).toHaveBeenCalledWith('p-ops', 's-ops-2')
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Section in Operations is now Doing.'))
  })

  it('E35: a failed section change shows the message under that row in an alert', async () => {
    const user = userEvent.setup()
    onSetSection.mockRejectedValue(new Error('Section not found'))
    setup(inOps(), { projects: [project, opsTwo] })
    await user.selectOptions(screen.getByLabelText('Section in Operations'), 's-ops-2')
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Section not found')
    expect(within(screen.getAllByRole('listitem')[1]).getByRole('alert')).toBe(alert)
    expect(screen.getByLabelText('Section in Operations')).toHaveValue('s-ops-1')
  })

  it('E35: Add to project lists the active projects the item is not in, and Add sends the chosen one', async () => {
    const user = userEvent.setup()
    setup(inOps(), { projects: [project, opsTwo, third, archivedProject] })
    const select = screen.getByLabelText('Add to project') as HTMLSelectElement
    expect(Array.from(select.options).map((o) => o.text)).toEqual(['Third'])
    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(onAdd).toHaveBeenCalledWith('p-thr')
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('BRK-5 was added to Third.'))
  })

  it('E35: Remove sends the project and announces it', async () => {
    const user = userEvent.setup()
    setup(inOps())
    await user.click(screen.getByRole('button', { name: 'Remove BRK-5 from Operations' }))
    expect(onRemove).toHaveBeenCalledWith('p-ops')
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('BRK-5 was removed from Operations.'))
  })

  it('E35: a failed add or remove shows the message in an alert', async () => {
    const user = userEvent.setup()
    onAdd.mockRejectedValue(new Error('BRK-5 is already in Third.'))
    setup(inOps())
    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('BRK-5 is already in Third.')
  })

  it('E35: double-clicking Add sends one request', async () => {
    const user = userEvent.setup()
    let release: () => void = () => {}
    onAdd.mockReturnValue(new Promise<void>((resolve) => (release = resolve)))
    setup(inOps())
    const add = screen.getByRole('button', { name: 'Add' })
    await user.dblClick(add)
    expect(onAdd).toHaveBeenCalledTimes(1)
    release()
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('was added'))
  })

  it('E35: double-clicking Remove sends one request', async () => {
    const user = userEvent.setup()
    let release: () => void = () => {}
    onRemove.mockReturnValue(new Promise<void>((resolve) => (release = resolve)))
    setup(inOps())
    await user.dblClick(screen.getByRole('button', { name: 'Remove BRK-5 from Operations' }))
    expect(onRemove).toHaveBeenCalledTimes(1)
    release()
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('was removed'))
  })

  it('E42: when the focused control disappears after a remove, focus goes to the Projects heading', async () => {
    const user = userEvent.setup()
    function Harness() {
      const [issue, setIssue] = useState(inOps())
      return (
        <IssueProjects
          issue={issue}
          issues={[issue]}
          projects={[project, opsTwo, third]}
          currentProject={project}
          onAdd={onAdd}
          onRemove={async () => setIssue((current) => ({ ...current, extraProjects: [] }))}
          onSetSection={onSetSection}
        />
      )
    }
    render(<Harness />)
    await user.click(screen.getByRole('button', { name: 'Remove BRK-5 from Operations' }))
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Projects' })).toHaveFocus())
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull()
  })

  it('no Add to project control when there is no other active project to add to', () => {
    setup(inOps(), { projects: [project, opsTwo, archivedProject] })
    expect(screen.queryByLabelText('Add to project')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Add' })).toBeNull()
  })

  it('E30: an archived extra project shows the text Archived and its controls are disabled', () => {
    const issue = makeIssue({ id: 'a', number: 5, extraProjects: [{ projectId: 'p-old', sectionId: 's-old-1', rank: 'z' }] })
    setup(issue, { projects: [project, archivedProject] })
    expect(screen.getByText('Archived')).toBeInTheDocument()
    expect(screen.getByLabelText('Section in Old stuff')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Remove BRK-5 from Old stuff' })).toBeDisabled()
  })

  it('E30: with an archived home project Add is disabled and the reason is shown, but extras can still change section and be removed', () => {
    const issue = makeIssue({
      id: 'a',
      number: 5,
      projectId: 'p-old',
      key: 'OLD-5',
      sectionId: 's-old-1',
      extraProjects: [{ projectId: 'p-ops', sectionId: 's-ops-1', rank: 'z' }],
    })
    setup(issue, { projects: [archivedProject, opsTwo, third] })
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled()
    expect(screen.getByText(/Old stuff is archived, so OLD-5 can't be added to other projects/)).toBeInTheDocument()
    expect(screen.getByLabelText('Section in Operations')).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Remove OLD-5 from Operations' })).toBeEnabled()
    expect(screen.getByLabelText('Section in Old stuff')).toBeDisabled()
  })

  it('readOnly (the open project is archived) hides every control', () => {
    setup(inOps(), { readOnly: true })
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.getByText('Operations')).toBeInTheDocument()
  })
})

describe('IssueProjects: item with a parent', () => {
  it('E22: shows the root item\'s projects as text with a note naming the root item, and the key opens it', async () => {
    const user = userEvent.setup()
    const root = makeIssue({ id: 'root', number: 5, extraProjects: [{ projectId: 'p-ops', sectionId: 's-ops-1', rank: 'z' }] })
    const child = makeIssue({ id: 'kid', number: 6, parentId: 'root' })
    setup(child, { issues: [root, child] })
    expect(screen.getByText('Bracka')).toBeInTheDocument()
    expect(screen.getByText('Operations')).toBeInTheDocument()
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Add' })).toBeNull()
    expect(screen.getByText(/Sub-items follow/)).toHaveTextContent('Sub-items follow BRK-5. Change its projects there.')
    await user.click(screen.getByRole('button', { name: 'BRK-5' }))
    expect(onOpenIssue).toHaveBeenCalledWith('root')
  })
})
