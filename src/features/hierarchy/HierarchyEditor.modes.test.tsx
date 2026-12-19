// E35, E36 and E41: the editor with the "Nesting rules" form.
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { HierarchyScheme } from '../../../shared/hierarchy.ts'
import { ApiError } from '../../lib/api'
import { flexibleScheme, freeScheme, scheme } from '../../test/fixtures'
import * as api from './api'
import HierarchyEditor from './HierarchyEditor'

vi.mock('./api')

const renderEditor = (schemeId = 'sch-1') =>
  render(
    <MemoryRouter>
      <HierarchyEditor schemeId={schemeId} />
    </MemoryRouter>,
  )
const save = () => screen.getByRole('button', { name: 'Save rules' })

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(api.getScheme).mockResolvedValue({ ...scheme, projectCount: 2 })
})

describe('E35: saving the mode', () => {
  it('sends only the change, announces it, changes the intro, and focus stays on "Save rules"', async () => {
    const user = userEvent.setup()
    vi.mocked(api.updateScheme).mockResolvedValue({ ...scheme, mode: 'flexible', projectCount: 2 } as HierarchyScheme)
    renderEditor()
    expect(await screen.findByText(/Issues can have a parent on the level directly above\./)).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: 'Flexible' }))
    await user.click(save())
    await waitFor(() => expect(api.updateScheme).toHaveBeenCalledTimes(1))
    expect(api.updateScheme).toHaveBeenCalledWith('sch-1', { mode: 'flexible' })
    expect(await screen.findByText(/Issues can have a parent on any level above\. Top-level issues have no parent\./)).toBeInTheDocument()
    expect(screen.getByText(/Used by 2 projects\. Changes here apply to all of them\./)).toBeInTheDocument()
    expect(screen.getByText('Nesting rules saved.')).toBeInTheDocument()
    await waitFor(() => expect(save()).toHaveFocus())
    expect(screen.getByRole('radio', { name: 'Flexible' })).toBeChecked()
  })

  it('a double click on "Save rules" sends one request', async () => {
    const user = userEvent.setup()
    let finish: (s: HierarchyScheme) => void = () => {}
    vi.mocked(api.updateScheme).mockImplementation(() => new Promise((resolve) => (finish = resolve)))
    renderEditor()
    await screen.findByRole('heading', { level: 1, name: 'Default scheme' })
    await user.click(screen.getByRole('radio', { name: 'Free' }))
    await user.dblClick(save())
    expect(api.updateScheme).toHaveBeenCalledTimes(1)
    // While saving, the controls are disabled.
    expect(save()).toBeDisabled()
    expect(screen.getByRole('radio', { name: 'Strict' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Add level' })).toBeDisabled()
    finish({ ...scheme, mode: 'free' } as HierarchyScheme)
    await waitFor(() => expect(save()).toBeEnabled())
  })

  it('switching to free with a max depth and labels sends the three fields and shows the free intro', async () => {
    const user = userEvent.setup()
    vi.mocked(api.updateScheme).mockResolvedValue({ ...scheme, mode: 'free', maxDepth: 3, depthLabels: ['Plan'] } as HierarchyScheme)
    renderEditor()
    await screen.findByRole('heading', { level: 1, name: 'Default scheme' })
    await user.click(screen.getByRole('radio', { name: 'Free' }))
    await user.type(screen.getByLabelText('Max depth'), '3')
    await user.click(screen.getByRole('button', { name: 'Add depth label' }))
    await user.type(screen.getByLabelText('Depth 1'), 'Plan')
    await user.click(save())
    await waitFor(() => expect(api.updateScheme).toHaveBeenCalledWith('sch-1', { mode: 'free', maxDepth: 3, depthLabels: ['Plan'] }))
    expect(await screen.findByText(/Any issue can be the parent of any other\. Levels don't limit nesting\./)).toBeInTheDocument()
    expect(screen.getByLabelText('Max depth')).toHaveValue(3)
  })
})

describe('E36: a refused change', () => {
  const refusal = new ApiError('Can\'t change "Default scheme" to strict: 3 issues have a parent that isn\'t exactly one level above them. Change their parent or type first.', 400, {
    field: 'mode',
    conflicts: {
      count: 3,
      issues: [1, 2, 3].map((n) => ({ id: `i${n}`, key: `BRK-${n}`, number: n, title: `Issue ${n}` })),
    },
  })

  it('shows the alert with "Show me (3)", keeps the choices, and "Discard changes" restores the saved values', async () => {
    const user = userEvent.setup()
    vi.mocked(api.getScheme).mockResolvedValue({ ...flexibleScheme, projectCount: 1 })
    vi.mocked(api.updateScheme).mockRejectedValue(refusal)
    renderEditor('sch-4')
    await screen.findByRole('heading', { level: 1, name: 'Flexible scheme' })
    await user.click(screen.getByRole('radio', { name: 'Strict' }))
    await user.click(save())
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Can\'t change "Default scheme" to strict: 3 issues have a parent')
    // Focus goes back to "Save rules" after a refusal too.
    await waitFor(() => expect(save()).toHaveFocus())
    await user.click(within(alert).getByRole('button', { name: 'Show me (3)' }))
    expect(within(alert).getByRole('list', { name: 'Affected issues' })).toHaveTextContent('BRK-2 Issue 2')
    // The choice is kept, and the intro still shows the saved (flexible) mode.
    expect(screen.getByRole('radio', { name: 'Strict' })).toBeChecked()
    expect(screen.getByText(/Issues can have a parent on any level above\./)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Discard changes' }))
    expect(screen.getByRole('radio', { name: 'Flexible' })).toBeChecked()
    expect(screen.queryByRole('button', { name: 'Discard changes' })).toBeNull()
  })

  it('a refused max depth keeps the typed value and the free mode', async () => {
    const user = userEvent.setup()
    vi.mocked(api.getScheme).mockResolvedValue({ ...freeScheme, projectCount: 1 })
    vi.mocked(api.updateScheme).mockRejectedValue(
      new ApiError("Can't set the max depth to 2: 1 issue is deeper than that. Move them up first.", 400, {
        field: 'maxDepth',
        conflicts: { count: 1, issues: [{ id: 'i9', key: 'FRE-9', number: 9, title: 'Deep one' }] },
      }),
    )
    renderEditor('sch-3')
    await screen.findByRole('heading', { level: 1, name: 'Free scheme' })
    await user.type(screen.getByLabelText('Max depth'), '2')
    await user.click(save())
    expect(await screen.findByRole('alert')).toHaveTextContent("Can't set the max depth to 2")
    expect(screen.getByLabelText('Max depth')).toHaveValue(2)
    expect(screen.getByRole('button', { name: 'Show me (1)' })).toBeInTheDocument()
  })

  it('a successful save after a refusal clears the alert', async () => {
    const user = userEvent.setup()
    vi.mocked(api.updateScheme).mockRejectedValueOnce(refusal).mockResolvedValueOnce({ ...scheme, mode: 'flexible' } as HierarchyScheme)
    renderEditor()
    await screen.findByRole('heading', { level: 1, name: 'Default scheme' })
    await user.click(screen.getByRole('radio', { name: 'Flexible' }))
    await user.click(save())
    await screen.findByRole('alert')
    await user.click(save())
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  })
})

describe('E41: a free scheme keeps its level cards', () => {
  it('the cards and their actions are there, without "Level N", and the intro says levels don\'t limit nesting', async () => {
    vi.mocked(api.getScheme).mockResolvedValue({
      ...freeScheme,
      levels: [
        ...freeScheme.levels,
        { id: 'L31', name: 'Lower group', position: 1, types: [] },
      ],
    })
    renderEditor('sch-3')
    expect(await screen.findByRole('heading', { level: 2, name: 'Standard' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Lower group' })).toBeInTheDocument()
    expect(screen.queryByText(/^Level \d+$/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Rename level Standard' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Move level Lower group up' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Delete level Lower group' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Add issue type to Standard' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Add level between Standard and Lower group' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Edit Milestone' })).toBeEnabled()
    expect(screen.getByText(/Levels don't limit nesting\. They only group the types here and in the type picker\./)).toBeInTheDocument()
  })

  it('strict and flexible schemes still show "Level 1", "Level 2" and so on', async () => {
    renderEditor()
    expect(await screen.findByText('Level 1')).toBeInTheDocument()
    expect(screen.getByText('Level 3')).toBeInTheDocument()
  })

  it('a move in a free scheme goes through the level API like before', async () => {
    const user = userEvent.setup()
    const two = { ...freeScheme, levels: [...freeScheme.levels, { id: 'L31', name: 'Lower group', position: 1, types: [] }] }
    vi.mocked(api.getScheme).mockResolvedValue(two)
    vi.mocked(api.updateLevel).mockResolvedValue({ ...two, levels: [two.levels[1], two.levels[0]].map((l, i) => ({ ...l, position: i })) })
    renderEditor('sch-3')
    await screen.findByRole('heading', { level: 2, name: 'Lower group' })
    await user.click(screen.getByRole('button', { name: 'Move level Lower group up' }))
    await waitFor(() => expect(api.updateLevel).toHaveBeenCalledWith('sch-3', 'L31', { position: 0 }))
    // The mode survives a level move: still the free intro, still no "Level N".
    expect(await screen.findByText(/Any issue can be the parent of any other/)).toBeInTheDocument()
    expect(screen.queryByText(/^Level \d+$/)).toBeNull()
  })
})
