import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Project } from '../../../shared/project.ts'
import { ada, makeIssue, otherProject, otherScheme, project, scheme, users } from '../../test/fixtures'
import * as api from './api'
import CreateIssueModal from './CreateIssueModal'

vi.mock('./api')
vi.mock('./fields', async () => await import('../../test/fakeFields'))

const phased: Project = { ...otherProject, schemeId: 'sch-2' }
const select = (name: string) => screen.getByLabelText(name) as HTMLSelectElement
const optionLabels = (name: string) => Array.from(select(name).options).map((o) => o.textContent)

function setup(props: Partial<React.ComponentProps<typeof CreateIssueModal>> = {}) {
  render(
    <CreateIssueModal
      open
      onClose={vi.fn()}
      onCreated={vi.fn()}
      schemes={[scheme, otherScheme]}
      projects={[project, phased]}
      project={project}
      issues={[]}
      users={users}
      labels={[]}
      currentUser={ada}
      {...props}
    />,
  )
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(api.listIssues).mockResolvedValue([])
  vi.mocked(api.createIssue).mockResolvedValue(makeIssue({ id: 'new', number: 12 }))
})

describe('CreateIssueModal with projects on different schemes', () => {
  it('E36: starts with the open project\'s scheme: its types and its default type', () => {
    setup()
    expect(optionLabels('Type')).toEqual(['Epic', 'Story', 'Task', 'Sub-task'])
    expect(select('Type').value).toBe('t-task')
  })

  it('E36: switching to a project on another scheme keeps a same-named type', async () => {
    const user = userEvent.setup()
    setup()
    await user.selectOptions(select('Project'), 'p-ops')
    expect(select('Type').value).toBe('t2-task')
    expect(optionLabels('Type')).toEqual(['Phase', 'Task'])
  })

  it('E36: with no same-named type the other scheme\'s default type is used; only its types are offered', async () => {
    const user = userEvent.setup()
    setup()
    await user.selectOptions(select('Type'), 't-story')
    await user.selectOptions(select('Project'), 'p-ops')
    expect(select('Type').value).toBe('t2-task')
    expect(optionLabels('Type')).toEqual(['Phase', 'Task'])
    expect(optionLabels('Type')).not.toContain('Story')
  })

  it('E36: switching back restores a type of the first scheme, matched by name', async () => {
    const user = userEvent.setup()
    setup()
    await user.selectOptions(select('Project'), 'p-ops')
    await user.selectOptions(select('Type'), 't2-phase')
    await user.selectOptions(select('Project'), 'p-brk')
    // "Phase" does not exist in the first scheme, so its default (Task) is used.
    expect(select('Type').value).toBe('t-task')
    expect(optionLabels('Type')).toEqual(['Epic', 'Story', 'Task', 'Sub-task'])
  })

  it('E36: switching between projects on the same scheme leaves the type alone', async () => {
    const user = userEvent.setup()
    const sameScheme: Project = { ...otherProject, id: 'p-hr', key: 'HR', name: 'People' }
    setup({ projects: [project, sameScheme, phased] })
    await user.selectOptions(select('Type'), 't-story')
    await user.selectOptions(select('Project'), 'p-hr')
    expect(select('Type').value).toBe('t-story')
  })

  it('E36: creating in the other project sends that scheme\'s type and the project id', async () => {
    const user = userEvent.setup()
    setup()
    await user.selectOptions(select('Project'), 'p-ops')
    await user.type(screen.getByLabelText('Summary'), 'Hello')
    await user.click(screen.getByRole('button', { name: /^Create issue/ }))
    await waitFor(() => expect(api.createIssue).toHaveBeenCalled())
    expect(vi.mocked(api.createIssue).mock.calls[0][0]).toMatchObject({ projectId: 'p-ops', typeId: 't2-task', title: 'Hello' })
  })

  it('schemes null -> the Type field has nothing to offer and the dialog does not crash', () => {
    setup({ schemes: null })
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })
})
