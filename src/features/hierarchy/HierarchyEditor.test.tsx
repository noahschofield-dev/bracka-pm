import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router'
import type { Hierarchy, HierarchyScheme } from '../../../shared/hierarchy.ts'
import { ApiError } from '../../lib/api'
import * as api from './api'
import HierarchyEditor from './HierarchyEditor'

vi.mock('./api')

const type = (id: string, levelId: string, name: string, position: number, isDefault = false, issueCount = 0) => ({
  id,
  levelId,
  name,
  icon: 'flag' as const,
  color: '#2563eb',
  position,
  isDefault,
  issueCount,
})
const fixture = (): Hierarchy => ({
  levels: [
    { id: 'L0', name: 'Epic', position: 0, types: [type('t-epic', 'L0', 'Epic', 0, false, 1)] },
    {
      id: 'L1',
      name: 'Standard',
      position: 1,
      types: [type('t-story', 'L1', 'Story', 0), type('t-task', 'L1', 'Task', 1, true, 5)],
    },
    { id: 'L2', name: 'Sub-task', position: 2, types: [] },
  ],
})

const asScheme = (h: Hierarchy): HierarchyScheme => ({
  id: 'sch-1',
  name: 'Default scheme',
  isDefault: true,
  projectCount: 2,
  mode: 'strict',
  maxDepth: null,
  depthLabels: [],
  ...h,
})
const renderEditor = () =>
  render(
    <MemoryRouter>
      <HierarchyEditor schemeId="sch-1" />
    </MemoryRouter>,
  )

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(api.getScheme).mockResolvedValue(asScheme(fixture()))
})

async function renderLoaded() {
  const user = userEvent.setup()
  renderEditor()
  await screen.findByRole('list', { name: 'Hierarchy levels' })
  return user
}

describe('HierarchyEditor rendering', () => {
  it('renders levels, types, Default badge, issue counts and insertion buttons', async () => {
    await renderLoaded()
    expect(screen.getByRole('heading', { level: 1, name: 'Default scheme' })).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Epic', 'Standard', 'Sub-task'])
    const standard = screen.getByRole('list', { name: 'Standard issue types' })
    expect(within(standard).getAllByRole('listitem')).toHaveLength(2)
    expect(within(standard).getByText('Default')).toBeInTheDocument()
    expect(within(standard).getByText('5 issues')).toBeInTheDocument()
    expect(screen.getByText('1 issue')).toBeInTheDocument()
    expect(screen.getByText('No issue types on this level yet.')).toBeInTheDocument()
    for (const name of [
      'Add level above Epic',
      'Add level between Epic and Standard',
      'Add level between Standard and Sub-task',
      'Add level below Sub-task',
      'Add issue type to Epic',
      'Rename level Epic',
      'Delete level Epic',
      'Edit Story',
      'Make Story the default',
      'Delete Task',
    ]) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument()
    }
    expect(screen.queryByRole('button', { name: 'Make Task the default' })).not.toBeInTheDocument()
  })
})

describe('E46: loading', () => {
  it('E46: shows Loading… until the data arrives', async () => {
    let resolve!: (h: HierarchyScheme) => void
    vi.mocked(api.getScheme).mockReturnValue(new Promise((r) => (resolve = r)))
    renderEditor()
    expect(screen.getByRole('status')).toHaveTextContent('Loading…')
    resolve(asScheme(fixture()))
    await screen.findByRole('list', { name: 'Hierarchy levels' })
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('E46: a load failure shows an alert and Try again retries', async () => {
    const user = userEvent.setup()
    vi.mocked(api.getScheme).mockRejectedValueOnce(new Error('Network down'))
    renderEditor()
    expect(await screen.findByRole('alert')).toHaveTextContent('Network down')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('list', { name: 'Hierarchy levels' })).toBeInTheDocument()
    expect(api.getScheme).toHaveBeenCalledTimes(2)
  })
})

describe('E47: move buttons', () => {
  it('E47: edge buttons are disabled for levels and types', async () => {
    await renderLoaded()
    expect(screen.getByRole('button', { name: 'Move level Epic up' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move level Sub-task down' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move level Standard up' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Move Story up' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move Task down' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move Story down' })).toBeEnabled()
  })

  it('E47: Move level Standard up calls updateLevel with position 0, keeps focus when still enabled, and announces', async () => {
    const user = await renderLoaded()
    const next = fixture()
    next.levels = [next.levels[1], next.levels[0], next.levels[2]].map((l, i) => ({ ...l, position: i }))
    vi.mocked(api.updateLevel).mockResolvedValue(next)
    await user.click(screen.getByRole('button', { name: 'Move level Standard up' }))
    expect(api.updateLevel).toHaveBeenCalledWith('sch-1', 'L1', { position: 0 })
    // Standard is now first, so "up" is disabled and focus falls back to "down".
    await waitFor(() => expect(screen.getByRole('button', { name: 'Move level Standard down' })).toHaveFocus())
    expect(screen.getByText('Moved "Standard" to position 1 of 3.')).toBeInTheDocument()
  })

  it('E47: focus stays on the same button when it remains enabled', async () => {
    const user = userEvent.setup()
    const mk = (order: string[]): Hierarchy => ({
      levels: order.map((n, i) => ({ id: `L${n}`, name: n, position: i, types: [] })),
    })
    vi.mocked(api.getScheme).mockResolvedValue(asScheme(mk(['A', 'B', 'C', 'D'])))
    vi.mocked(api.updateLevel).mockResolvedValue(mk(['A', 'C', 'B', 'D']))
    renderEditor()
    await screen.findByRole('list', { name: 'Hierarchy levels' })
    await user.click(screen.getByRole('button', { name: 'Move level B down' }))
    expect(api.updateLevel).toHaveBeenCalledWith('sch-1', 'LB', { position: 2 })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Move level B down' })).toHaveFocus())
    expect(screen.getByText('Moved "B" to position 3 of 4.')).toBeInTheDocument()
  })
})

describe('E48: refusals', () => {
  it('E48: a refused move shows the alert, the Show me list, and Dismiss removes it', async () => {
    const user = await renderLoaded()
    vi.mocked(api.updateLevel).mockRejectedValue(
      new ApiError("Can't move the \"Standard\" level there: 2 issues would no longer be one level below their parent.", 400, {
        conflicts: { count: 4, issues: [{ id: 'x', key: 'BRK-3', number: 3, title: 'Alpha' }, { id: 'y', key: 'BRK-8', number: 8, title: 'Beta' }] },
      }),
    )
    await user.click(screen.getByRole('button', { name: 'Move level Standard up' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("Can't move the \"Standard\" level there")
    const toggle = within(alert).getByRole('button', { name: 'Show me (4)' })
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(within(alert).getByText('BRK-3 Alpha')).toBeInTheDocument()
    expect(within(alert).getByText('and 2 more')).toBeInTheDocument()
    await user.click(within(alert).getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    // The order is unchanged.
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Epic', 'Standard', 'Sub-task'])
  })
})

describe('E49: pending state', () => {
  it('E49: every mutating button is disabled while a request is pending', async () => {
    const user = await renderLoaded()
    let resolve!: (h: Hierarchy) => void
    vi.mocked(api.updateLevel).mockReturnValue(new Promise((r) => (resolve = r)))
    await user.click(screen.getByRole('button', { name: 'Move level Standard up' }))
    for (const name of [
      'Add level',
      'Add level above Epic',
      'Rename level Epic',
      'Move level Standard down',
      'Delete level Epic',
      'Edit Story',
      'Move Story down',
      'Make Story the default',
      'Delete Task',
      'Add issue type to Epic',
    ]) {
      expect(screen.getByRole('button', { name }), name).toBeDisabled()
    }
    resolve(fixture())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Rename level Epic' })).toBeEnabled())
  })

  it('E49: double-clicking Add level in the modal sends one request', async () => {
    const user = await renderLoaded()
    let resolve!: (h: Hierarchy) => void
    vi.mocked(api.createLevel).mockReturnValue(new Promise((r) => (resolve = r)))
    await user.click(screen.getByRole('button', { name: 'Add level' }))
    const dialog = screen.getByRole('dialog', { name: 'Add level' })
    await user.type(within(dialog).getByLabelText('Name'), 'Theme')
    await user.dblClick(within(dialog).getByRole('button', { name: 'Add level' }))
    expect(api.createLevel).toHaveBeenCalledTimes(1)
    expect(api.createLevel).toHaveBeenCalledWith('sch-1', { name: 'Theme', position: 3 })
    resolve(fixture())
  })
})

describe('E50: delete confirmation', () => {
  it('E50: Cancel sends no request', async () => {
    const user = await renderLoaded()
    await user.click(screen.getByRole('button', { name: 'Delete level Epic' }))
    const dialog = screen.getByRole('dialog', { name: 'Delete level' })
    expect(within(dialog).getByText('Delete the "Epic" level and its issue types?')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(api.deleteLevel).not.toHaveBeenCalled()
  })

  it('E50: Delete sends the request for a level and for a type', async () => {
    const user = await renderLoaded()
    vi.mocked(api.deleteLevel).mockResolvedValue(fixture())
    await user.click(screen.getByRole('button', { name: 'Delete level Sub-task' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Delete level' })).getByRole('button', { name: 'Delete' }))
    expect(api.deleteLevel).toHaveBeenCalledWith('sch-1', 'L2')

    vi.mocked(api.deleteType).mockResolvedValue(fixture())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Delete Story' })).toBeEnabled())
    await user.click(screen.getByRole('button', { name: 'Delete Story' }))
    const dialog = screen.getByRole('dialog', { name: 'Delete issue type' })
    expect(within(dialog).getByText('Delete the "Story" issue type?')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(api.deleteType).toHaveBeenCalledWith('sch-1', 't-story')
  })
})
