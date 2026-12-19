// The transitions dialog: E29 to E31, E34 and E35 (HTML as text) of the "Workflow transitions (phase 2)" spec.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Workflow } from '../../../shared/workflow.ts'
import { ApiError } from '../../lib/api'
import * as api from './api'
import TransitionsModal from './TransitionsModal'

vi.mock('./api')

const status = (id: string, name: string, category: Workflow['statuses'][number]['category'], position: number) => ({
  id,
  name,
  category,
  color: '#2563eb',
  position,
  issueCount: 0,
})
const base = (): Workflow => ({
  id: 'wf-1',
  name: 'Delivery',
  isDefault: false,
  projectCount: 1,
  statuses: [status('a', 'Backlog', 'todo', 0), status('b', 'Doing', 'in_progress', 1), status('c', 'Shipped', 'done', 2)],
  enforceTransitions: false,
  transitions: [],
})
const pair = (fromId: string, toId: string) => ({ fromId, toId })
const ALL_SIX = [pair('a', 'b'), pair('a', 'c'), pair('b', 'a'), pair('b', 'c'), pair('c', 'a'), pair('c', 'b')]

function setup(workflow: Workflow = base()) {
  const onClose = vi.fn()
  const onSaved = vi.fn()
  const onRefused = vi.fn()
  const view = render(<TransitionsModal open workflow={workflow} onClose={onClose} onSaved={onSaved} onRefused={onRefused} />)
  return { onClose, onSaved, onRefused, user: userEvent.setup(), ...view }
}
const dialog = () => screen.getByRole('dialog', { name: 'Transitions of Delivery' })
const box = (from: string, to: string) => screen.getByRole('checkbox', { name: `From ${from} to ${to}` }) as HTMLInputElement
const rule = () => screen.getByRole('checkbox', { name: 'Only allow the transitions ticked below' }) as HTMLInputElement
const matrixBoxes = () => within(screen.getByRole('table')).getAllByRole('checkbox') as HTMLInputElement[]
const save = () => within(dialog()).getByRole('button', { name: /^Sav/ })

beforeEach(() => {
  vi.resetAllMocks()
})

describe('E29: first time', () => {
  it('E29: the rule is off, every box is ticked but disabled, and ticking the rule enables them', async () => {
    const { user } = setup()
    expect(dialog()).toBeInTheDocument()
    expect(rule()).not.toBeChecked()
    expect(matrixBoxes()).toHaveLength(6)
    for (const b of matrixBoxes()) {
      expect(b).toBeChecked()
      expect(b).toBeDisabled()
    }
    expect(screen.getByRole('button', { name: 'Allow all' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Clear all' })).toBeDisabled()
    await user.click(rule())
    for (const b of matrixBoxes()) expect(b).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Allow all' })).toBeEnabled()
  })

  it('E29: saving sends every ticked pair in one request, in matrix order, and passes the result to onSaved', async () => {
    const saved = { ...base(), enforceTransitions: true, transitions: ALL_SIX }
    vi.mocked(api.setTransitions).mockResolvedValue(saved)
    const { user, onSaved } = setup()
    await user.click(rule())
    await user.click(save())
    expect(api.setTransitions).toHaveBeenCalledTimes(1)
    expect(api.setTransitions).toHaveBeenCalledWith('wf-1', { enforce: true, transitions: ALL_SIX })
    expect(onSaved).toHaveBeenCalledWith(saved)
  })

  it('E29: a double click on Save sends one request', async () => {
    let release!: (w: Workflow) => void
    vi.mocked(api.setTransitions).mockReturnValue(new Promise((resolve) => (release = resolve)))
    const { user, onSaved } = setup()
    await user.click(rule())
    await user.dblClick(save())
    expect(api.setTransitions).toHaveBeenCalledTimes(1)
    release({ ...base(), enforceTransitions: true, transitions: ALL_SIX })
    await screen.findByRole('dialog', { name: 'Transitions of Delivery' })
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
  })

  it('E29: while saving the buttons are disabled and say Saving…', async () => {
    vi.mocked(api.setTransitions).mockReturnValue(new Promise(() => {}))
    const { user } = setup()
    await user.click(rule())
    await user.click(save())
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
  })
})

describe('E30: edits stay in the dialog until saved', () => {
  it('E30: Clear all, Allow all and single boxes only change the dialog, and send nothing', async () => {
    const { user } = setup({ ...base(), enforceTransitions: true, transitions: [pair('a', 'b')] })
    expect(matrixBoxes().filter((b) => b.checked)).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Allow all' }))
    expect(matrixBoxes().every((b) => b.checked)).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Clear all' }))
    expect(matrixBoxes().some((b) => b.checked)).toBe(false)
    await user.click(box('Shipped', 'Backlog'))
    expect(box('Shipped', 'Backlog')).toBeChecked()
    expect(matrixBoxes().filter((b) => b.checked)).toHaveLength(1)
    expect(api.setTransitions).not.toHaveBeenCalled()
  })

  it('E30: with the rule on, only the ticked boxes are sent', async () => {
    vi.mocked(api.setTransitions).mockResolvedValue(base())
    const { user } = setup({ ...base(), enforceTransitions: true, transitions: [pair('a', 'b')] })
    await user.click(box('Doing', 'Shipped'))
    await user.click(box('Backlog', 'Doing'))
    await user.click(save())
    expect(api.setTransitions).toHaveBeenCalledWith('wf-1', { enforce: true, transitions: [pair('b', 'c')] })
  })

  it('E30: saving a cleared list with the rule on sends an empty list', async () => {
    vi.mocked(api.setTransitions).mockResolvedValue(base())
    const { user } = setup({ ...base(), enforceTransitions: true, transitions: [pair('a', 'b')] })
    await user.click(screen.getByRole('button', { name: 'Clear all' }))
    await user.click(save())
    expect(api.setTransitions).toHaveBeenCalledWith('wf-1', { enforce: true, transitions: [] })
  })

  it('E30: Cancel and Escape close without saving, and a click outside the dialog does nothing', async () => {
    const { user, onClose } = setup({ ...base(), enforceTransitions: true, transitions: [pair('a', 'b')] })
    await user.click(box('Doing', 'Shipped'))
    // A press on the dimmed area outside the dialog doesn't close it.
    const backdrop = dialog().parentElement as HTMLElement
    await user.pointer({ keys: '[MouseLeft]', target: backdrop })
    expect(onClose).not.toHaveBeenCalled()
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalledTimes(2)
    expect(api.setTransitions).not.toHaveBeenCalled()
  })

  it('E30: reopening (a new key) shows the saved list again and drops the unsaved edits', async () => {
    function Host() {
      const [key, setKey] = useState(1)
      return (
        <>
          <button type="button" onClick={() => setKey((k) => k + 1)}>reopen</button>
          <TransitionsModal
            key={key}
            open
            workflow={{ ...base(), enforceTransitions: true, transitions: [pair('a', 'b')] }}
            onClose={vi.fn()}
            onSaved={vi.fn()}
            onRefused={vi.fn()}
          />
        </>
      )
    }
    const user = userEvent.setup()
    render(<Host />)
    await user.click(box('Doing', 'Shipped'))
    await user.click(rule())
    expect(box('Doing', 'Shipped')).toBeChecked()
    expect(rule()).not.toBeChecked()
    await user.click(screen.getByRole('button', { name: 'reopen' }))
    expect(box('Doing', 'Shipped')).not.toBeChecked()
    expect(rule()).toBeChecked()
    expect(box('Backlog', 'Doing')).toBeChecked()
  })
})

describe('E31: turning the rule off keeps the list', () => {
  it('E31: saving with the rule off sends the saved list unchanged, and it shows again when the rule is turned on', async () => {
    vi.mocked(api.setTransitions).mockResolvedValue(base())
    const saved = [pair('a', 'b'), pair('b', 'c')]
    const { user } = setup({ ...base(), enforceTransitions: true, transitions: saved })
    await user.click(box('Shipped', 'Backlog'))
    await user.click(rule())
    expect(matrixBoxes().every((b) => b.disabled)).toBe(true)
    await user.click(save())
    expect(api.setTransitions).toHaveBeenCalledWith('wf-1', { enforce: false, transitions: saved })
  })

  it('E31: a workflow with the rule off and a saved list opens with that list, not with everything ticked', () => {
    setup({ ...base(), enforceTransitions: false, transitions: [pair('a', 'b')] })
    expect(box('Backlog', 'Doing')).toBeChecked()
    expect(box('Doing', 'Backlog')).not.toBeChecked()
    expect(matrixBoxes().filter((b) => b.checked)).toHaveLength(1)
  })
})

describe('refusals and errors', () => {
  it('E32: a 400 on transitions goes to onRefused with the server\'s message', async () => {
    const err = new ApiError('The statuses of this workflow have changed. Check the transitions and try again.', 400, { field: 'transitions' })
    vi.mocked(api.setTransitions).mockRejectedValue(err)
    const { user, onRefused, onSaved } = setup()
    await user.click(rule())
    await user.click(save())
    expect(onRefused).toHaveBeenCalledWith(err)
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('another error shows in the dialog, keeps the choices and lets the user try again', async () => {
    vi.mocked(api.setTransitions).mockRejectedValueOnce(new Error('Server is down'))
    const { user, onRefused } = setup({ ...base(), enforceTransitions: true, transitions: [pair('a', 'b')] })
    await user.click(box('Doing', 'Shipped'))
    await user.click(save())
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent('Server is down')
    expect(onRefused).not.toHaveBeenCalled()
    expect(box('Doing', 'Shipped')).toBeChecked()
    expect(save()).toBeEnabled()
    vi.mocked(api.setTransitions).mockResolvedValue(base())
    await user.click(save())
    expect(api.setTransitions).toHaveBeenCalledTimes(2)
  })
})

describe('E34: keyboard and screen reader', () => {
  it('E34: every checkbox is named with both statuses; same-status cells have no checkbox; the table has a caption and header cells', () => {
    setup({ ...base(), enforceTransitions: true })
    const names = matrixBoxes().map((b) => b.getAttribute('aria-label'))
    expect(names).toEqual([
      'From Backlog to Doing',
      'From Backlog to Shipped',
      'From Doing to Backlog',
      'From Doing to Shipped',
      'From Shipped to Backlog',
      'From Shipped to Doing',
    ])
    expect(screen.getByRole('table', { name: /Allowed transitions: from the row's status to the column's status/ })).toBeInTheDocument()
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toContain('Doing')
    expect(screen.getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['Backlog', 'Doing', 'Shipped'])
  })

  it('E34: focus goes into the dialog, on the first checkbox', async () => {
    setup()
    await vi.waitFor(() => expect(rule()).toHaveFocus())
  })

  it('E34: arrow keys move to the next checkbox in that direction, skipping "–" cells and stopping at the edges', async () => {
    const { user } = setup({ ...base(), enforceTransitions: true })
    box('Backlog', 'Doing').focus()
    // Right skips nothing here, then stops at the right edge.
    await user.keyboard('{ArrowRight}')
    expect(box('Backlog', 'Shipped')).toHaveFocus()
    await user.keyboard('{ArrowRight}')
    expect(box('Backlog', 'Shipped')).toHaveFocus()
    // Down from Backlog/Shipped goes to Doing/Shipped, then skips the "–" of Shipped/Shipped: stays.
    await user.keyboard('{ArrowDown}')
    expect(box('Doing', 'Shipped')).toHaveFocus()
    await user.keyboard('{ArrowDown}')
    expect(box('Doing', 'Shipped')).toHaveFocus()
    // Left from Doing/Shipped skips Doing/Doing and lands on Doing/Backlog.
    await user.keyboard('{ArrowLeft}')
    expect(box('Doing', 'Backlog')).toHaveFocus()
    await user.keyboard('{ArrowLeft}')
    expect(box('Doing', 'Backlog')).toHaveFocus()
    // Up from Doing/Backlog skips Backlog/Backlog ("–") and stops.
    await user.keyboard('{ArrowUp}')
    expect(box('Doing', 'Backlog')).toHaveFocus()
    // Down goes to Shipped/Backlog; the row below does not exist.
    await user.keyboard('{ArrowDown}')
    expect(box('Shipped', 'Backlog')).toHaveFocus()
    await user.keyboard('{ArrowDown}')
    expect(box('Shipped', 'Backlog')).toHaveFocus()
  })

  it('E34: an arrow key skips over a "–" cell to the next checkbox in line', async () => {
    const { user } = setup({ ...base(), enforceTransitions: true })
    box('Doing', 'Backlog').focus()
    await user.keyboard('{ArrowRight}')
    // Doing/Doing is "–", so Right goes on to Doing/Shipped.
    expect(box('Doing', 'Shipped')).toHaveFocus()
    box('Backlog', 'Doing').focus()
    await user.keyboard('{ArrowDown}')
    // Doing/Doing is "–"; the next checkbox down in that column is Shipped/Doing.
    expect(box('Shipped', 'Doing')).toHaveFocus()
  })

  it('E34: Space toggles the focused checkbox', async () => {
    const { user } = setup({ ...base(), enforceTransitions: true })
    box('Backlog', 'Doing').focus()
    expect(box('Backlog', 'Doing')).not.toBeChecked()
    await user.keyboard(' ')
    expect(box('Backlog', 'Doing')).toBeChecked()
  })
})

describe('E35: long names and HTML', () => {
  it('E35: HTML in a status name is shown as text, in the headers and in the checkbox names', () => {
    const evil: Workflow = {
      ...base(),
      enforceTransitions: true,
      statuses: [status('a', '<img src=x onerror=alert(1)>', 'todo', 0), status('b', '<b>bold</b>', 'done', 1)],
    }
    const { baseElement } = setup(evil)
    expect(baseElement.querySelector('img')).toBeNull()
    expect(baseElement.querySelector('table b')).toBeNull()
    expect(screen.getAllByText('<img src=x onerror=alert(1)>').length).toBeGreaterThan(0)
    expect(screen.getByRole('checkbox', { name: 'From <img src=x onerror=alert(1)> to <b>bold</b>' })).toBeInTheDocument()
  })

  it('E35: 12 statuses with 50-character names render a full matrix inside a scroll container, with Save in the footer', () => {
    const many: Workflow = {
      ...base(),
      enforceTransitions: true,
      statuses: Array.from({ length: 12 }, (_, i) =>
        status(`s${i}`, `${String.fromCharCode(65 + i)}`.repeat(50), i === 0 ? 'todo' : i === 11 ? 'done' : 'in_progress', i),
      ),
    }
    setup(many)
    expect(matrixBoxes()).toHaveLength(12 * 11)
    expect(screen.getByRole('table').closest('.transitions-modal__scroll')).not.toBeNull()
    // The footer holds Save outside the scrolling table.
    expect(screen.getByRole('table').closest('.transitions-modal__scroll')?.contains(save())).toBe(false)
    expect(save()).toBeInTheDocument()
  })
})

describe('Rule-off hint and what it describes (review S1)', () => {
  const OFF_HINT =
    'The rule is off: items can move from any status to any other. Any moves already saved are kept. Changes to the boxes are only saved while the rule is on.'
  const ON_HINT =
    'Items can only change status along the ticked moves. A row is where an item is now, a column is where it goes.'

  it('S1: with the rule off the hint says saved moves are kept and box changes are only saved while the rule is on', () => {
    setup()
    expect(screen.getByText(OFF_HINT)).toBeInTheDocument()
    expect(screen.queryByText(/ticked moves are kept/)).not.toBeInTheDocument()
  })

  it('S1: the hint follows the rule checkbox', async () => {
    const { user } = setup()
    await user.click(rule())
    expect(screen.getByText(ON_HINT)).toBeInTheDocument()
    expect(screen.queryByText(OFF_HINT)).not.toBeInTheDocument()
    await user.click(rule())
    expect(screen.getByText(OFF_HINT)).toBeInTheDocument()
  })

  it('S1: with the rule off and moves saved, saving sends the saved list back, dropping box changes made while the rule was on', async () => {
    vi.mocked(api.setTransitions).mockResolvedValue(base())
    const { user } = setup({ ...base(), enforceTransitions: false, transitions: [pair('a', 'b')] })
    expect(matrixBoxes().filter((b) => b.checked)).toHaveLength(1)
    await user.click(rule())
    await user.click(box('Doing', 'Shipped'))
    await user.click(rule())
    await user.click(save())
    expect(api.setTransitions).toHaveBeenCalledWith('wf-1', { enforce: false, transitions: [pair('a', 'b')] })
  })

  it('S2: with the rule off and an empty saved list, every box starts ticked and saving sends the empty list', async () => {
    vi.mocked(api.setTransitions).mockResolvedValue(base())
    const { user } = setup({ ...base(), enforceTransitions: false, transitions: [] })
    expect(matrixBoxes().every((b) => b.checked)).toBe(true)
    await user.click(save())
    expect(api.setTransitions).toHaveBeenCalledWith('wf-1', { enforce: false, transitions: [] })
  })
})
