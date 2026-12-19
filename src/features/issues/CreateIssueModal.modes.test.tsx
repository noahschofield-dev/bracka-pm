// E28, E30, E31 and E32: the create dialog in flexible and free schemes.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Hierarchy, HierarchyScheme } from '../../../shared/hierarchy.ts'
import type { Issue } from '../../../shared/issue.ts'
import type { Project } from '../../../shared/project.ts'
import { ada, flexibleScheme, freeScheme, makeIssue, otherProject, project, scheme, users } from '../../test/fixtures'
import * as api from './api'
import CreateIssueModal from './CreateIssueModal'

vi.mock('./api')
vi.mock('./fields', async () => await import('../../test/fakeFields'))

const freeProject: Project = { ...otherProject, id: 'p-free', key: 'FRE', schemeId: 'sch-3' }
const flexProject: Project = { ...otherProject, id: 'p-flex', key: 'FLX', schemeId: 'sch-4' }
const select = (name: string) => screen.getByLabelText(name) as HTMLSelectElement
const optionLabels = (name: string) => Array.from(select(name).options).map((o) => o.textContent)

function setup(open: Project, issues: Issue[], props: Partial<React.ComponentProps<typeof CreateIssueModal>> = {}, schemes: HierarchyScheme[] = [scheme, freeScheme, flexibleScheme]) {
  render(
    <CreateIssueModal
      open
      onClose={vi.fn()}
      onCreated={vi.fn()}
      schemes={schemes}
      projects={[project, freeProject, flexProject]}
      project={open}
      issues={issues}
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
  vi.mocked(api.createIssue).mockResolvedValue(makeIssue({ id: 'new', number: 99 }))
})

describe('E32: "Add child issue" in a free scheme', () => {
  it('all types are offered, and the scheme\'s default type is preselected', () => {
    // The default type is Milestone (not the first one) so that "first type" and "default type" differ.
    const custom: HierarchyScheme = {
      ...freeScheme,
      levels: freeScheme.levels.map((l) => ({
        ...l,
        types: l.types.map((t) => ({ ...t, isDefault: t.id === 't3-milestone' })),
      })),
    }
    const parent = makeIssue({ id: 'par', projectId: 'p-free', typeId: 't3-approval' })
    setup(freeProject, [parent], { parentId: 'par' }, [scheme, custom, flexibleScheme])
    expect(optionLabels('Type')).toEqual(['Task', 'Milestone', 'Approval'])
    expect(select('Type').value).toBe('t3-milestone')
    expect(select('Parent').value).toBe('par')
  })

  it('a child of a bottom-level style type is still allowed in a free scheme', () => {
    const parent = makeIssue({ id: 'par', projectId: 'p-free', typeId: 't3-task' })
    setup(freeProject, [parent], { parentId: 'par' })
    expect(optionLabels('Type')).toHaveLength(3)
  })
})

describe('E32: "Add child issue" in a flexible scheme', () => {
  it('under an Epic: the types of every level below, with the first type of the nearest level preselected', () => {
    const epic = makeIssue({ id: 'par', projectId: 'p-flex', typeId: 't4-epic' })
    setup(flexProject, [epic], { parentId: 'par' })
    expect(optionLabels('Type')).toEqual(['Task', 'Sub-task'])
    expect(select('Type').value).toBe('t4-task')
  })

  it('under a Task: only the Sub-task type', () => {
    const task = makeIssue({ id: 'par', projectId: 'p-flex', typeId: 't4-task' })
    setup(flexProject, [task], { parentId: 'par' })
    expect(optionLabels('Type')).toEqual(['Sub-task'])
    expect(select('Type').value).toBe('t4-sub')
  })

  it('strict stays as it was: only the level directly below', () => {
    const epic = makeIssue({ id: 'par', typeId: 't-epic' })
    setup(project, [epic], { parentId: 'par' })
    expect(optionLabels('Type')).toEqual(['Story', 'Task'])
    expect(select('Type').value).toBe('t-story')
  })
})

describe('E30: the Parent field of a top-level type', () => {
  it('flexible and strict: a top-level type shows "Top-level issues have no parent." and no picker', async () => {
    const user = userEvent.setup()
    setup(flexProject, [])
    await user.selectOptions(select('Type'), 't4-epic')
    expect(screen.getByText('Top-level issues have no parent.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Parent')).toBeNull()
  })

  it('strict: Epic has no parent field, Story has', async () => {
    const user = userEvent.setup()
    setup(project, [])
    await user.selectOptions(select('Type'), 't-epic')
    expect(screen.getByText('Top-level issues have no parent.')).toBeInTheDocument()
    await user.selectOptions(select('Type'), 't-story')
    expect(screen.queryByText('Top-level issues have no parent.')).toBeNull()
    expect(screen.getByLabelText('Parent')).toBeInTheDocument()
  })

  it('free: every type, even one on the top level, has a Parent field', async () => {
    const user = userEvent.setup()
    const multi: HierarchyScheme = {
      ...freeScheme,
      levels: [{ id: 'U', name: 'Upper', position: 0, types: [{ ...freeScheme.levels[0].types[0], id: 'tu', levelId: 'U', name: 'Epic' }] }, ...freeScheme.levels],
    }
    setup(freeProject, [], {}, [scheme, multi, flexibleScheme])
    await user.selectOptions(select('Type'), 'tu')
    expect(screen.queryByText('Top-level issues have no parent.')).toBeNull()
    expect(screen.getByLabelText('Parent')).toBeInTheDocument()
  })
})

describe('E28: parent choices in the create dialog', () => {
  it('flexible: a Sub-task can pick an Epic or a Task as its parent, newest first', async () => {
    const user = userEvent.setup()
    const epic = makeIssue({ id: 'e', number: 1, title: 'Big epic', projectId: 'p-flex', typeId: 't4-epic' })
    const task = makeIssue({ id: 't', number: 2, title: 'A task', projectId: 'p-flex', typeId: 't4-task' })
    const sub = makeIssue({ id: 's', number: 3, title: 'A sub', projectId: 'p-flex', typeId: 't4-sub' })
    setup(flexProject, [epic, task, sub])
    await user.selectOptions(select('Type'), 't4-sub')
    expect(optionLabels('Parent')).toEqual(['None', 'BRK-2 A task', 'BRK-1 Big epic'])
  })

  it('free: every item of the project is offered, with a max depth leaving out items on the last level', async () => {
    const limited: HierarchyScheme = { ...freeScheme, maxDepth: 2 }
    const a = makeIssue({ id: 'a', number: 1, title: 'Root', projectId: 'p-free', typeId: 't3-task' })
    const b = makeIssue({ id: 'b', number: 2, title: 'Child', projectId: 'p-free', typeId: 't3-task', parentId: 'a' })
    setup(freeProject, [a, b], {}, [scheme, limited, flexibleScheme])
    expect(optionLabels('Parent')).toEqual(['None', 'BRK-1 Root'])
  })

  it('free without a limit: all items, including deep ones', () => {
    const a = makeIssue({ id: 'a', number: 1, title: 'Root', projectId: 'p-free', typeId: 't3-task' })
    const b = makeIssue({ id: 'b', number: 2, title: 'Child', projectId: 'p-free', typeId: 't3-approval', parentId: 'a' })
    setup(freeProject, [a, b])
    expect(optionLabels('Parent')).toEqual(['None', 'BRK-2 Child', 'BRK-1 Root'])
  })
})

describe('E31: "Add child issue" at the max depth', () => {
  it('the dialog keeps working for a shallow parent in a limited free scheme', () => {
    const limited: Hierarchy & HierarchyScheme = { ...freeScheme, maxDepth: 3 }
    const a = makeIssue({ id: 'a', projectId: 'p-free', typeId: 't3-task' })
    setup(freeProject, [a], { parentId: 'a' }, [scheme, limited, flexibleScheme])
    expect(select('Type').value).toBe('t3-task')
  })
})
