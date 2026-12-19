import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router'
import type { Workflow } from '../../../shared/workflow.ts'
import { ApiError } from '../../lib/api'
import * as api from './api'
import WorkflowEditor from './WorkflowEditor'

vi.mock('./api')

const status = (id: string, name: string, category: Workflow['statuses'][number]['category'], position: number, issueCount = 0) => ({
  id,
  name,
  category,
  color: '#2563eb',
  position,
  issueCount,
})
const fixture = (): Workflow => ({
  id: 'wf-1',
  name: 'Delivery',
  isDefault: false,
  projectCount: 3,
  statuses: [
    status('s-todo', 'To do', 'todo', 0, 2),
    status('s-review', 'In review', 'in_progress', 1, 4),
    status('s-prog', 'In progress', 'in_progress', 2),
    status('s-done', 'Done', 'done', 3, 5),
  ],
  enforceTransitions: false,
  transitions: [],
})

async function renderLoaded() {
  const user = userEvent.setup()
  render(
    <MemoryRouter>
      <WorkflowEditor workflowId="wf-1" />
    </MemoryRouter>,
  )
  await screen.findByRole('list', { name: 'Statuses' })
  return user
}
const rows = () => within(screen.getByRole('list', { name: 'Statuses' })).getAllByRole('listitem')

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(api.getWorkflow).mockResolvedValue(fixture())
})

describe('WorkflowEditor', () => {
  it('shows the name, the project count, and each status with category and count', async () => {
    await renderLoaded()
    expect(screen.getByRole('heading', { name: 'Delivery' })).toBeInTheDocument()
    expect(screen.getByText('Used by 3 projects. Changes here apply to all of them.')).toBeInTheDocument()
    expect(rows()).toHaveLength(4)
    expect(rows()[1]).toHaveTextContent('In review')
    expect(rows()[1]).toHaveTextContent('In progress')
    expect(rows()[1]).toHaveTextContent('4 work items')
    expect(rows()[0]).toHaveTextContent('2 work items')
    expect(rows()[2]).toHaveTextContent('0 work items')
    expect(screen.getByRole('link', { name: 'All workflows' })).toHaveAttribute('href', '/settings/workflows')
  })

  it('E48: every control is named after its status; the first Move up and the last Move down are disabled', async () => {
    await renderLoaded()
    for (const name of ['To do', 'In review', 'In progress', 'Done']) {
      expect(screen.getByRole('button', { name: `Move ${name} up` })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: `Move ${name} down` })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: `Edit ${name}` })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: `Delete ${name}` })).toBeInTheDocument()
    }
    expect(screen.getByRole('button', { name: 'Move To do up' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move Done down' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Add status' })).toBeInTheDocument()
  })

  it('E47: moving a status sends the new position, announces it and keeps focus on the same button', async () => {
    const user = await renderLoaded()
    const moved = fixture()
    ;[moved.statuses[1], moved.statuses[2]] = [{ ...moved.statuses[2], position: 1 }, { ...moved.statuses[1], position: 2 }]
    vi.mocked(api.updateStatus).mockResolvedValue(moved)
    await user.click(screen.getByRole('button', { name: 'Move In review down' }))
    expect(api.updateStatus).toHaveBeenCalledWith('wf-1', 's-review', { position: 2 })
    await waitFor(() => expect(screen.getByText('Moved "In review" to position 3 of 4.')).toBeInTheDocument())
    expect(rows()[2]).toHaveTextContent('In review')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Move In review down' })).toHaveFocus())
  })

  it('E47: adding a status opens the dialog with focus on the name, saves and announces it', async () => {
    const user = await renderLoaded()
    const added = fixture()
    added.statuses.push(status('s-new', 'Blocked', 'in_progress', 4))
    vi.mocked(api.createStatus).mockResolvedValue(added)
    await user.click(screen.getByRole('button', { name: 'Add status' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add status' })
    await waitFor(() => expect(within(dialog).getByLabelText('Name')).toHaveFocus())
    await user.type(within(dialog).getByLabelText('Name'), 'Blocked')
    await user.selectOptions(within(dialog).getByLabelText('Category'), 'in_progress')
    await user.click(within(dialog).getByRole('button', { name: 'Add status' }))
    expect(api.createStatus).toHaveBeenCalledWith('wf-1', { name: 'Blocked', category: 'in_progress', color: '#475569' })
    await waitFor(() => expect(screen.getByText('Added the status "Blocked".')).toBeInTheDocument())
    expect(rows()).toHaveLength(5)
  })

  it('E47: a refused save shows the message in the dialog and keeps it open', async () => {
    const user = await renderLoaded()
    vi.mocked(api.createStatus).mockRejectedValue(new ApiError('A status named "Done" already exists in this workflow.', 400, { field: 'name' }))
    await user.click(screen.getByRole('button', { name: 'Add status' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add status' })
    await user.type(within(dialog).getByLabelText('Name'), 'Done')
    await user.click(within(dialog).getByRole('button', { name: 'Add status' }))
    expect(await within(dialog).findByText('A status named "Done" already exists in this workflow.')).toBeInTheDocument()
  })
})

describe('E50: StatusModal category warning', () => {
  async function edit(name: string) {
    const user = await renderLoaded()
    await user.click(screen.getByRole('button', { name: `Edit ${name}` }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit status' })
    return { user, dialog }
  }

  it('E50: leaving Done on a status in use warns how many items lose their completed date, and saving is still possible', async () => {
    const { user, dialog } = await edit('Done')
    expect(within(dialog).queryByText(/completed date/)).not.toBeInTheDocument()
    await user.selectOptions(within(dialog).getByLabelText('Category'), 'in_progress')
    expect(within(dialog).getByText('5 work items will lose their completed date.')).toBeInTheDocument()
    vi.mocked(api.updateStatus).mockResolvedValue(fixture())
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(api.updateStatus).toHaveBeenCalledWith('wf-1', 's-done', { category: 'in_progress' })
  })

  it('E50: entering Done on a status in use warns how many items are marked completed now', async () => {
    const { user, dialog } = await edit('In review')
    await user.selectOptions(within(dialog).getByLabelText('Category'), 'done')
    expect(within(dialog).getByText('4 work items will be marked as completed now.')).toBeInTheDocument()
    await user.selectOptions(within(dialog).getByLabelText('Category'), 'todo')
    expect(within(dialog).queryByText(/completed/)).not.toBeInTheDocument()
  })

  it('E50: an unused status, or a change between To do and In progress, shows no warning', async () => {
    const unused = await edit('In progress')
    await unused.user.selectOptions(within(unused.dialog).getByLabelText('Category'), 'done')
    expect(within(unused.dialog).queryByText(/completed/)).not.toBeInTheDocument()
  })

  it('E50: To do to In progress on a used status shows no warning', async () => {
    const { user, dialog } = await edit('To do')
    await user.selectOptions(within(dialog).getByLabelText('Category'), 'in_progress')
    expect(within(dialog).queryByText(/completed/)).not.toBeInTheDocument()
  })

  it('E50: a single item uses singular wording', async () => {
    vi.mocked(api.getWorkflow).mockResolvedValue({
      ...fixture(),
      statuses: [status('s-todo', 'To do', 'todo', 0), status('s-done', 'Done', 'done', 1, 1), status('s-x', 'Shipped', 'done', 2)],
    })
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <WorkflowEditor workflowId="wf-1" />
      </MemoryRouter>,
    )
    await screen.findByRole('list', { name: 'Statuses' })
    await user.click(screen.getByRole('button', { name: 'Edit Done' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit status' })
    await user.selectOptions(within(dialog).getByLabelText('Category'), 'todo')
    expect(within(dialog).getByText('1 work item will lose its completed date.')).toBeInTheDocument()
  })
})

describe('DeleteStatusModal through the editor', () => {
  it('E47: an unused status gets a plain confirmation and no replacement field', async () => {
    const user = await renderLoaded()
    vi.mocked(api.deleteStatus).mockResolvedValue({ ...fixture(), statuses: fixture().statuses.filter((s) => s.id !== 's-prog') })
    await user.click(screen.getByRole('button', { name: 'Delete In progress' }))
    const dialog = await screen.findByRole('dialog', { name: 'Delete status' })
    expect(within(dialog).getByText('Delete the "In progress" status?')).toBeInTheDocument()
    expect(within(dialog).queryByLabelText('Replace with')).not.toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(api.deleteStatus).toHaveBeenCalledWith('wf-1', 's-prog', undefined)
    await waitFor(() => expect(screen.getByText('Deleted the status "In progress".')).toBeInTheDocument())
    expect(rows()).toHaveLength(3)
  })

  it('E47: a status in use needs a replacement; another status of the same category is preselected', async () => {
    const user = await renderLoaded()
    await user.click(screen.getByRole('button', { name: 'Delete In review' }))
    const dialog = await screen.findByRole('dialog', { name: 'Delete status' })
    expect(within(dialog).getByText('4 work items use this status. Choose the status they move to.')).toBeInTheDocument()
    const select = within(dialog).getByLabelText('Replace with') as HTMLSelectElement
    expect(select.value).toBe('s-prog')
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(['Choose a status', 'To do', 'In progress', 'Done'])
    vi.mocked(api.deleteStatus).mockResolvedValue(fixture())
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(api.deleteStatus).toHaveBeenCalledWith('wf-1', 's-review', 's-prog')
  })

  it('E47: with no status of the same category the replacement is blank and Delete waits for a choice', async () => {
    const user = await renderLoaded()
    await user.click(screen.getByRole('button', { name: 'Delete Done' }))
    const dialog = await screen.findByRole('dialog', { name: 'Delete status' })
    const select = within(dialog).getByLabelText('Replace with') as HTMLSelectElement
    expect(select.value).toBe('')
    expect(within(dialog).getByRole('button', { name: 'Delete' })).toBeDisabled()
    await user.selectOptions(select, 's-todo')
    expect(within(dialog).getByRole('button', { name: 'Delete' })).toBeEnabled()
  })

  it('E47: if the status became used after loading, the refusal shows the conflicts and the workflow reloads', async () => {
    const user = await renderLoaded()
    vi.mocked(api.deleteStatus).mockRejectedValue(
      new ApiError('Can\'t delete "In progress": 1 issue uses it. Choose a replacement status.', 400, {
        field: 'replaceWith',
        conflicts: { count: 1, issues: [{ id: 'i1', key: 'BRK-7', number: 7, title: 'Late arrival' }] },
      }),
    )
    const reloaded = fixture()
    reloaded.statuses[2].issueCount = 1
    vi.mocked(api.getWorkflow).mockResolvedValue(reloaded)
    await user.click(screen.getByRole('button', { name: 'Delete In progress' }))
    const dialog = await screen.findByRole('dialog', { name: 'Delete status' })
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText(/Can't delete "In progress": 1 issue uses it/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Show me \(1\)/ }))
    expect(screen.getByText(/BRK-7/)).toBeInTheDocument()
    await waitFor(() => expect(rows()[2]).toHaveTextContent('1 work item'))
  })
})

describe('E40: names are text, never HTML', () => {
  it('shows HTML in a workflow or status name as text', async () => {
    const evil: Workflow = {
      ...fixture(),
      name: '<b>x</b>',
      statuses: [
        status('s1', '<img src=x onerror=alert(1)>', 'todo', 0),
        status('s2', '<b>bold</b>', 'done', 1),
      ],
    }
    vi.mocked(api.getWorkflow).mockResolvedValue(evil)
    const { container } = render(
      <MemoryRouter>
        <WorkflowEditor workflowId="wf-1" />
      </MemoryRouter>,
    )
    await screen.findByRole('list', { name: 'Statuses' })
    expect(screen.getByRole('heading', { name: '<b>x</b>' })).toBeInTheDocument()
    expect(screen.getAllByText('<img src=x onerror=alert(1)>').length).toBeGreaterThan(0)
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('b')).toBeNull()
    expect(screen.getByRole('button', { name: 'Edit <b>bold</b>' })).toBeInTheDocument()
  })
})

describe('load failure', () => {
  it('shows the error and recovers with Try again', async () => {
    vi.mocked(api.getWorkflow).mockRejectedValueOnce(new Error('Server is down')).mockResolvedValue(fixture())
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <WorkflowEditor workflowId="wf-1" />
      </MemoryRouter>,
    )
    expect(await screen.findByRole('alert')).toHaveTextContent('Server is down')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await screen.findByRole('list', { name: 'Statuses' })
  })
})

describe('Transitions section', () => {
  const pair = (fromId: string, toId: string) => ({ fromId, toId })
  const enforced = (transitions: Workflow['transitions']): Workflow => ({ ...fixture(), enforceTransitions: true, transitions })
  const section = () => screen.getByRole('region', { name: 'Transitions' })

  it('the rule off -> the heading, "Items can move from any status to any other." and no list of blocked statuses', async () => {
    await renderLoaded()
    expect(screen.getByRole('heading', { level: 2, name: 'Transitions' })).toBeInTheDocument()
    expect(within(section()).getByText('Items can move from any status to any other.')).toBeInTheDocument()
    expect(within(section()).queryByText(/Items can't move to or from/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit transitions' })).toBeEnabled()
  })

  it('the rule on -> "Only the ticked transitions are allowed: N of M."', async () => {
    vi.mocked(api.getWorkflow).mockResolvedValue(
      enforced([pair('s-todo', 's-review'), pair('s-review', 's-prog'), pair('s-prog', 's-done'), pair('s-done', 's-todo')]),
    )
    await renderLoaded()
    // Four statuses give 12 possible moves.
    expect(within(section()).getByText('Only the ticked transitions are allowed: 4 of 12.')).toBeInTheDocument()
    expect(within(section()).queryByText(/Items can't move to or from/)).not.toBeInTheDocument()
  })

  it('E33: statuses without any transition in or out are named while the rule is on', async () => {
    vi.mocked(api.getWorkflow).mockResolvedValue(enforced([pair('s-todo', 's-done')]))
    await renderLoaded()
    expect(within(section()).getByText("Items can't move to or from In review, In progress until you allow a transition.")).toBeInTheDocument()
  })

  it('E33: not shown while the rule is off, even with an empty list', async () => {
    vi.mocked(api.getWorkflow).mockResolvedValue({ ...fixture(), transitions: [] })
    await renderLoaded()
    expect(within(section()).queryByText(/Items can't move to or from/)).not.toBeInTheDocument()
  })

  it('E33: an empty list with the rule on names every status', async () => {
    vi.mocked(api.getWorkflow).mockResolvedValue(enforced([]))
    await renderLoaded()
    expect(within(section()).getByText("Items can't move to or from To do, In review, In progress, Done until you allow a transition.")).toBeInTheDocument()
  })

  it('opens the dialog for this workflow, saves, closes it, updates the sentence, announces it and returns focus to the button', async () => {
    const user = await renderLoaded()
    const saved = enforced([pair('s-todo', 's-done')])
    vi.mocked(api.setTransitions).mockResolvedValue(saved)
    const button = screen.getByRole('button', { name: 'Edit transitions' })
    await user.click(button)
    const dialog = await screen.findByRole('dialog', { name: 'Transitions of Delivery' })
    await user.click(within(dialog).getByRole('checkbox', { name: 'Only allow the transitions ticked below' }))
    await user.click(within(dialog).getByRole('button', { name: 'Clear all' }))
    await user.click(within(dialog).getByRole('checkbox', { name: 'From To do to Done' }))
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(api.setTransitions).toHaveBeenCalledWith('wf-1', { enforce: true, transitions: [pair('s-todo', 's-done')] })
    await waitFor(() => expect(screen.getByText('Saved the transitions.')).toBeInTheDocument())
    expect(dialog).toHaveAttribute('aria-hidden', 'true')
    expect(within(section()).getByText('Only the ticked transitions are allowed: 1 of 12.')).toBeInTheDocument()
    await waitFor(() => expect(button).toHaveFocus())
  })

  it('E32: a status was deleted elsewhere -> the dialog closes, the page shows the message and the current statuses', async () => {
    const user = await renderLoaded()
    vi.mocked(api.setTransitions).mockRejectedValue(
      new ApiError('The statuses of this workflow have changed. Check the transitions and try again.', 400, { field: 'transitions' }),
    )
    const reloaded: Workflow = { ...fixture(), statuses: fixture().statuses.filter((s) => s.id !== 's-prog') }
    vi.mocked(api.getWorkflow).mockResolvedValue(reloaded)
    await user.click(screen.getByRole('button', { name: 'Edit transitions' }))
    const dialog = await screen.findByRole('dialog', { name: 'Transitions of Delivery' })
    await user.click(within(dialog).getByRole('checkbox', { name: 'Only allow the transitions ticked below' }))
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('The statuses of this workflow have changed. Check the transitions and try again.')).toBeInTheDocument()
    await waitFor(() => expect(rows()).toHaveLength(3))
    expect(dialog).toHaveAttribute('aria-hidden', 'true')
    expect(screen.queryByText('Saved the transitions.')).not.toBeInTheDocument()
    // Reopening starts from the reloaded statuses.
    await user.click(screen.getByRole('button', { name: 'Edit transitions' }))
    const again = await screen.findByRole('dialog', { name: 'Transitions of Delivery' })
    expect(within(again).queryByRole('checkbox', { name: /In progress/ })).not.toBeInTheDocument()
  })

  it('a new dialog is built each time it opens, so unsaved edits are gone', async () => {
    const user = await renderLoaded()
    await user.click(screen.getByRole('button', { name: 'Edit transitions' }))
    let dialog = await screen.findByRole('dialog', { name: 'Transitions of Delivery' })
    await user.click(within(dialog).getByRole('checkbox', { name: 'Only allow the transitions ticked below' }))
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await user.click(screen.getByRole('button', { name: 'Edit transitions' }))
    dialog = await screen.findByRole('dialog', { name: 'Transitions of Delivery' })
    expect(within(dialog).getByRole('checkbox', { name: 'Only allow the transitions ticked below' })).not.toBeChecked()
  })
})
