import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { Issue } from '../../../shared/issue.ts'
import { ApiError } from '../../lib/api'
import { ada, bob, hierarchy, makeIssue, project, users } from '../../test/fixtures'
import * as api from './api'
import CreateIssueModal from './CreateIssueModal'

vi.mock('./api')
vi.mock('./fields', async () => await import('../../test/fakeFields'))

const epic = makeIssue({ id: 'epic-1', number: 1, title: 'Big epic', typeId: 't-epic' })
const story = makeIssue({ id: 'story-1', number: 2, title: 'A story', typeId: 't-story', parentId: 'epic-1' })
const issues = [epic, story]

let onClose: Mock<() => void>
let onCreated: Mock<(issue: Issue, opts: { keepOpen: boolean }) => void>

function setup(props: Partial<React.ComponentProps<typeof CreateIssueModal>> = {}) {
  render(
    <CreateIssueModal
      open
      onClose={onClose}
      onCreated={onCreated}
      hierarchy={hierarchy}
      projects={[project]}
      project={project}
      issues={issues}
      users={users}
      labels={['Existing']}
      currentUser={ada}
      {...props}
    />,
  )
}

const summary = () => screen.getByLabelText('Summary') as HTMLInputElement
const select = (name: string) => screen.getByLabelText(name) as HTMLSelectElement
const createButton = () => screen.getByRole('button', { name: /^Creat(e issue|ing)/ })
const created = (n = 12) => makeIssue({ id: 'new', number: n })

beforeEach(() => {
  vi.resetAllMocks()
  onClose = vi.fn()
  onCreated = vi.fn()
  vi.mocked(api.createIssue).mockResolvedValue(created())
})

describe('CreateIssueModal: defaults and validation', () => {
  it('E32: opens with focus in Summary and the documented defaults, with no Status field', () => {
    setup()
    expect(summary()).toHaveFocus()
    expect(select('Type').value).toBe('t-task') // the hierarchy's default type
    expect(select('Reporter').value).toBe(ada.id)
    expect(select('Priority').value).toBe('medium')
    expect(select('Assignee').value).toBe('')
    expect(select('Parent').value).toBe('')
    expect(screen.getByLabelText('Description')).toHaveValue('')
    expect(screen.getByLabelText('Estimate')).toHaveValue(null)
    expect(screen.getByLabelText('Start date')).toHaveValue('')
    expect(screen.getByLabelText('Due date')).toHaveValue('')
    expect(screen.queryByLabelText('Status')).not.toBeInTheDocument()
  })

  it('E33: a blank Summary shows the message and sends nothing', async () => {
    const user = userEvent.setup()
    setup()
    await user.click(createButton())
    expect(await screen.findByText('Summary is required')).toBeInTheDocument()
    expect(api.createIssue).not.toHaveBeenCalled()
  })

  it('E33: a due date before the start date shows under Due date and sends nothing', async () => {
    const user = userEvent.setup()
    setup()
    await user.type(summary(), 'Hello')
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2026-02-01' } })
    fireEvent.change(screen.getByLabelText('Due date'), { target: { value: '2026-01-01' } })
    await user.click(createButton())
    expect(await screen.findByText("Due date can't be before the start date.")).toBeInTheDocument()
    expect(api.createIssue).not.toHaveBeenCalled()
  })

  it.each(['-1', '2.5'])('E33: estimate %s shows the estimate message and sends nothing', async (value) => {
    const user = userEvent.setup()
    setup()
    await user.type(summary(), 'Hello')
    fireEvent.change(screen.getByLabelText('Estimate'), { target: { value } })
    await user.click(createButton())
    expect(await screen.findByText('Estimate must be a whole number from 0 to 9999')).toBeInTheDocument()
    expect(api.createIssue).not.toHaveBeenCalled()
  })
})

describe('CreateIssueModal: server errors', () => {
  it('E34: a parentId error shows under Parent, the dialog stays open and values are kept', async () => {
    const user = userEvent.setup()
    vi.mocked(api.createIssue).mockRejectedValue(new ApiError('Parent is not allowed here', 400, { field: 'parentId' }))
    setup()
    await user.type(summary(), 'Keep me')
    await user.click(createButton())
    const alert = await screen.findByText('Parent is not allowed here')
    expect(alert).toHaveAttribute('role', 'alert')
    expect(select('Parent').closest('.form-field')).toContainElement(alert)
    expect(onClose).not.toHaveBeenCalled()
    expect(summary()).toHaveValue('Keep me')
  })

  it('E34: a labels error shows under Labels', async () => {
    const user = userEvent.setup()
    vi.mocked(api.createIssue).mockRejectedValue(new ApiError("Labels can't be empty", 400, { field: 'labels' }))
    setup()
    await user.type(summary(), 'x')
    await user.click(createButton())
    const alert = await screen.findByText("Labels can't be empty")
    expect(screen.getByLabelText('Labels').closest('.form-field')).toContainElement(alert)
  })

  it.each([[undefined], ['somethingElse']])('E34: field %s goes to the form-level alert', async (field) => {
    const user = userEvent.setup()
    vi.mocked(api.createIssue).mockRejectedValue(new ApiError('Server said no', 400, { field }))
    setup()
    await user.type(summary(), 'x')
    await user.click(createButton())
    const alert = await screen.findByText('Server said no')
    expect(alert).toHaveAttribute('role', 'alert')
    expect(alert.closest('.form-field')).toBeNull()
    expect(summary()).toHaveValue('x')
  })
})

describe('CreateIssueModal: type and parent', () => {
  it('E35: Story lists only Epic-level parents; Epic shows the top-level text; Story to Sub-task clears the parent', async () => {
    const user = userEvent.setup()
    setup()
    await user.selectOptions(select('Type'), 't-story')
    const parent = select('Parent')
    expect(Array.from(parent.options).map((o) => o.textContent)).toEqual(['None', 'BRK-1 Big epic'])

    await user.selectOptions(parent, 'epic-1')
    expect(parent.value).toBe('epic-1')

    await user.selectOptions(select('Type'), 't-epic')
    expect(screen.getByText('Top-level issues have no parent.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Parent')).not.toBeInTheDocument()

    await user.selectOptions(select('Type'), 't-story')
    await user.selectOptions(select('Parent'), 'epic-1')
    await user.selectOptions(select('Type'), 't-sub')
    expect(select('Parent').value).toBe('')
    expect(Array.from(select('Parent').options).map((o) => o.textContent)).toEqual(['None', 'BRK-2 A story'])
  })

  it('E41: Add child from an Epic presets the parent and limits the type to the level below', () => {
    setup({ parentId: 'epic-1' })
    expect(select('Parent').value).toBe('epic-1')
    expect(Array.from(select('Type').options).map((o) => o.textContent)).toEqual(['Story', 'Task'])
    expect(select('Type').value).toBe('t-story')
  })
})

describe('CreateIssueModal: request payload', () => {
  it('E36: only filled fields are sent', async () => {
    const user = userEvent.setup()
    setup()
    await user.type(summary(), '  Hello  ')
    await user.click(createButton())
    await waitFor(() => expect(api.createIssue).toHaveBeenCalledTimes(1))
    expect(api.createIssue).toHaveBeenCalledWith({
      projectId: 'p-brk',
      title: 'Hello',
      typeId: 't-task',
      reporterId: ada.id,
      priority: 'medium',
    })
  })

  it('E36: a filled editor sends html format; every filled field is included', async () => {
    const user = userEvent.setup()
    setup()
    await user.type(summary(), 'Full')
    await user.type(screen.getByLabelText('Description'), 'Some text')
    await user.selectOptions(select('Type'), 't-story')
    await user.selectOptions(select('Parent'), 'epic-1')
    await user.selectOptions(select('Assignee'), bob.id)
    await user.selectOptions(select('Priority'), 'high')
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2026-01-01' } })
    fireEvent.change(screen.getByLabelText('Due date'), { target: { value: '2026-01-31' } })
    await user.type(screen.getByLabelText('Labels'), 'a,B')
    await user.type(screen.getByLabelText('Estimate'), '5')
    await user.click(createButton())
    await waitFor(() => expect(api.createIssue).toHaveBeenCalled())
    expect(api.createIssue).toHaveBeenCalledWith({
      projectId: 'p-brk',
      title: 'Full',
      description: 'Some text',
      descriptionFormat: 'html',
      typeId: 't-story',
      parentId: 'epic-1',
      assigneeId: bob.id,
      reporterId: ada.id,
      priority: 'high',
      startDate: '2026-01-01',
      dueDate: '2026-01-31',
      labels: ['a', 'B'],
      estimate: 5,
    })
  })

  it('E36: an empty-looking editor (<p><br></p>) leaves out the description', async () => {
    const user = userEvent.setup()
    setup()
    await user.type(summary(), 'x')
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: '<p><br></p>' } })
    await user.click(createButton())
    await waitFor(() => expect(api.createIssue).toHaveBeenCalled())
    expect(vi.mocked(api.createIssue).mock.calls[0][0]).not.toHaveProperty('description')
  })
})

describe('CreateIssueModal: assign to me', () => {
  it('E37: Assign to me sets the assignee, then hides', async () => {
    const user = userEvent.setup()
    setup()
    await user.click(screen.getByRole('button', { name: 'Assign to me' }))
    expect(select('Assignee').value).toBe(ada.id)
    expect(screen.queryByRole('button', { name: 'Assign to me' })).not.toBeInTheDocument()
  })

  it('E37: Make me the reporter sets the reporter', async () => {
    const user = userEvent.setup()
    setup()
    await user.selectOptions(select('Reporter'), bob.id)
    await user.click(screen.getByRole('button', { name: 'Make me the reporter' }))
    expect(select('Reporter').value).toBe(ada.id)
    expect(screen.queryByRole('button', { name: 'Make me the reporter' })).not.toBeInTheDocument()
  })
})

describe('CreateIssueModal: create another', () => {
  it('E38: keeps Type, Parent and Assignee; clears the rest; focuses Summary; announces the key', async () => {
    const user = userEvent.setup()
    setup()
    await user.click(screen.getByLabelText('Create another'))
    await user.type(summary(), 'First')
    await user.type(screen.getByLabelText('Description'), 'desc')
    await user.selectOptions(select('Type'), 't-story')
    await user.selectOptions(select('Parent'), 'epic-1')
    await user.selectOptions(select('Assignee'), bob.id)
    await user.selectOptions(select('Reporter'), bob.id)
    await user.selectOptions(select('Priority'), 'highest')
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2026-01-01' } })
    fireEvent.change(screen.getByLabelText('Due date'), { target: { value: '2026-01-31' } })
    await user.type(screen.getByLabelText('Labels'), 'x')
    await user.type(screen.getByLabelText('Estimate'), '3')
    await user.click(createButton())

    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ number: 12 }), { keepOpen: true })
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('BRK-12 created.'))
    expect(summary()).toHaveValue('')
    expect(screen.getByLabelText('Description')).toHaveValue('')
    expect(screen.getByLabelText('Labels')).toHaveValue('')
    expect(screen.getByLabelText('Estimate')).toHaveValue(null)
    expect(screen.getByLabelText('Start date')).toHaveValue('')
    expect(screen.getByLabelText('Due date')).toHaveValue('')
    expect(select('Type').value).toBe('t-story')
    expect(select('Parent').value).toBe('epic-1')
    expect(select('Assignee').value).toBe(bob.id)
    expect(select('Priority').value).toBe('medium')
    expect(select('Reporter').value).toBe(ada.id)
    expect(summary()).toHaveFocus()
    expect(screen.getByLabelText('Create another')).toBeChecked()
  })

  it('E38: unticked reports keepOpen false', async () => {
    const user = userEvent.setup()
    setup()
    await user.type(summary(), 'x')
    await user.click(createButton())
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    expect(onCreated.mock.calls[0][1]).toEqual({ keepOpen: false })
  })
})

describe('CreateIssueModal: keyboard and double submit', () => {
  it.each([['Control'], ['Meta']])('E39: %s+Enter submits', async (mod) => {
    const user = userEvent.setup()
    setup()
    await user.type(summary(), 'Quick')
    await user.keyboard(`{${mod}>}{Enter}{/${mod}}`)
    await waitFor(() => expect(api.createIssue).toHaveBeenCalledTimes(1))
  })

  it('E39: double-clicking Create and pressing Ctrl+Enter twice send one request', async () => {
    const user = userEvent.setup()
    let resolve!: (i: ReturnType<typeof created>) => void
    vi.mocked(api.createIssue).mockReturnValue(new Promise((r) => (resolve = r)))
    setup()
    await user.type(summary(), 'Once')
    await user.dblClick(createButton())
    await user.keyboard('{Control>}{Enter}{Enter}{/Control}')
    expect(api.createIssue).toHaveBeenCalledTimes(1)
    expect(createButton()).toBeDisabled()
    resolve(created())
    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1))
  })
})

describe('CreateIssueModal: discard guard', () => {
  it('E40: a clean form closes immediately', async () => {
    const user = userEvent.setup()
    setup()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['Cancel', async (u: ReturnType<typeof userEvent.setup>) => u.click(screen.getByRole('button', { name: 'Cancel' }))],
    ['X', async (u: ReturnType<typeof userEvent.setup>) => u.click(screen.getByRole('button', { name: 'Close' }))],
    ['Escape', async (u: ReturnType<typeof userEvent.setup>) => u.keyboard('{Escape}')],
    [
      'backdrop',
      async () => {
        fireEvent.mouseDown(document.querySelector('.modal') as Element)
      },
    ],
  ])('E40: %s on a dirty form shows the discard bar with focus on Keep editing', async (_name, close) => {
    const user = userEvent.setup()
    setup()
    await user.type(summary(), 'dirty')
    await close(user)
    expect(await screen.findByRole('alert')).toHaveTextContent('Discard this issue? Your changes will be lost.')
    expect(screen.getByRole('button', { name: 'Keep editing' })).toHaveFocus()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('E40: Escape while the bar shows hides it; Discard closes', async () => {
    const user = userEvent.setup()
    setup()
    await user.type(summary(), 'dirty')
    await user.keyboard('{Escape}')
    expect(await screen.findByRole('button', { name: 'Keep editing' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('button', { name: 'Keep editing' })).not.toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await user.click(screen.getByRole('button', { name: 'Discard' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('E40: changing only the priority also counts as dirty', async () => {
    const user = userEvent.setup()
    setup()
    await user.selectOptions(select('Priority'), 'low')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })
})

describe('CreateIssueModal: missing data', () => {
  it('E42: no hierarchy shows the notice, omits typeId and disables Parent', async () => {
    const user = userEvent.setup()
    setup({ hierarchy: null })
    expect(screen.getByText("Issue types couldn't be loaded. The default type will be used.")).toBeInTheDocument()
    expect(select('Parent')).toBeDisabled()
    await user.type(summary(), 'No types')
    await user.click(createButton())
    await waitFor(() => expect(api.createIssue).toHaveBeenCalled())
    expect(vi.mocked(api.createIssue).mock.calls[0][0]).not.toHaveProperty('typeId')
  })

  it('E42: no users disables the pickers, shows the hint and omits reporterId', async () => {
    const user = userEvent.setup()
    setup({ users: null })
    expect(screen.getByText("People couldn't be loaded")).toBeInTheDocument()
    expect(select('Assignee')).toBeDisabled()
    expect(select('Reporter')).toBeDisabled()
    await user.type(summary(), 'No people')
    await user.click(createButton())
    await waitFor(() => expect(api.createIssue).toHaveBeenCalled())
    const sent = vi.mocked(api.createIssue).mock.calls[0][0]
    expect(sent).not.toHaveProperty('reporterId')
    expect(sent).not.toHaveProperty('assigneeId')
  })
})
