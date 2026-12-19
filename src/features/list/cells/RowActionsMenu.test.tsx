import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { makeIssue } from '../../../test/fixtures'
import { issueRow, makeStore } from '../../../test/listHelpers'
import RowActionsMenu from './RowActionsMenu'

function setup(typeId: string, extra: Record<string, unknown> = {}, withSiblings = true) {
  const a = makeIssue({ id: 'a', number: 1, typeId, rank: 'a1' })
  const b = makeIssue({ id: 'b', number: 2, typeId, rank: 'a2' })
  const c = makeIssue({ id: 'c', number: 3, typeId, rank: 'a3' })
  const ctx = makeStore(withSiblings ? [a, b, c] : [b], extra)
  return { ...ctx, row: issueRow(ctx.rows, 'b') }
}
const openMenu = async (code = 'BRK-2') => {
  await userEvent.click(screen.getByRole('button', { name: `Actions for ${code}` }))
  return screen.getByRole('menu', { name: `Actions for ${code}` })
}
const item = (name: string) => screen.getByRole('menuitem', { name })

describe('RowActionsMenu', () => {
  it('the button is a menu button, and opening shows the items with the first enabled focused', async () => {
    const { store, row } = setup('t-story')
    render(<RowActionsMenu row={row} store={store} />)
    const button = screen.getByRole('button', { name: 'Actions for BRK-2' })
    expect(button).toHaveAttribute('aria-haspopup', 'menu')
    expect(button).toHaveAttribute('aria-expanded', 'false')
    await openMenu()
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual([
      'Add child issue',
      'Move up',
      'Move down',
      'Make subtask of…',
      'Promote',
      'Change type…',
      'Move to another project…',
    ])
    expect(item('Add child issue')).toHaveFocus()
  })

  it('E50: Add child issue is absent for bottom-level types', async () => {
    const { store, row } = setup('t-sub')
    render(<RowActionsMenu row={row} store={store} />)
    await openMenu()
    expect(screen.queryByRole('menuitem', { name: 'Add child issue' })).toBeNull()
    expect(item('Move up')).toHaveFocus()
  })

  it('E50: Promote is aria-disabled without a parent, with a title, and does nothing', async () => {
    const { store, actions, row } = setup('t-epic')
    render(<RowActionsMenu row={row} store={store} />)
    await openMenu()
    const promote = item('Promote')
    expect(promote).toHaveAttribute('aria-disabled', 'true')
    expect(promote).toHaveAttribute('title', 'Already at the top level')
    await userEvent.click(promote)
    expect(actions.promote).not.toHaveBeenCalled()
  })

  it('The type actions are disabled with a hint when the hierarchy failed to load, and Add child is gone', async () => {
    const { store, row } = setup('t-story', { hierarchy: null })
    render(<RowActionsMenu row={row} store={store} />)
    await openMenu()
    for (const name of ['Make subtask of…', 'Promote', 'Change type…']) {
      expect(item(name)).toHaveAttribute('aria-disabled', 'true')
    }
    expect(item('Make subtask of…')).toHaveAttribute('title', "Issue types couldn't be loaded")
    expect(item('Change type…')).toHaveAttribute('title', "Issue types couldn't be loaded")
    expect(screen.queryByRole('menuitem', { name: 'Add child issue' })).toBeNull()
  })

  it('E48: while sorted, Move up and Move down are aria-disabled with the sort hint; Make subtask of… still works', async () => {
    const { store, actions, row } = setup('t-story', { sortActive: true })
    render(<RowActionsMenu row={row} store={store} />)
    await openMenu()
    for (const name of ['Move up', 'Move down']) {
      expect(item(name)).toHaveAttribute('aria-disabled', 'true')
      expect(item(name)).toHaveAttribute('title', 'Clear the sort to reorder')
    }
    expect(item('Make subtask of…')).not.toHaveAttribute('aria-disabled')
    await userEvent.click(item('Move up'))
    expect(actions.moveStep).not.toHaveBeenCalled()
    await userEvent.click(item('Make subtask of…'))
    expect(actions.openMoveTo).toHaveBeenCalledWith('b')
  })

  it('first sibling has no Move up, last has no Move down; a middle row has both', async () => {
    const a = makeIssue({ id: 'a', number: 1, typeId: 't-task', rank: 'a1' })
    const b = makeIssue({ id: 'b', number: 2, typeId: 't-task', rank: 'a2' })
    const { store, rows } = makeStore([a, b])
    const { unmount } = render(<RowActionsMenu row={issueRow(rows, 'a')} store={store} />)
    await openMenu('BRK-1')
    expect(item('Move up')).toHaveAttribute('aria-disabled', 'true')
    expect(item('Move down')).not.toHaveAttribute('aria-disabled')
    unmount()
    render(<RowActionsMenu row={issueRow(rows, 'b')} store={store} />)
    await openMenu('BRK-2')
    expect(item('Move down')).toHaveAttribute('aria-disabled', 'true')
    expect(item('Move up')).not.toHaveAttribute('aria-disabled')
  })

  it('while a move is in flight Move up and Move down are disabled', async () => {
    const { store, row } = setup('t-story', { moving: true })
    render(<RowActionsMenu row={row} store={store} />)
    await openMenu()
    expect(item('Move up')).toHaveAttribute('aria-disabled', 'true')
    expect(item('Move down')).toHaveAttribute('aria-disabled', 'true')
  })

  it('Up and Down move between items and wrap; Home and End jump', async () => {
    const { store, row } = setup('t-story')
    render(<RowActionsMenu row={row} store={store} />)
    const menu = await openMenu()
    expect(item('Add child issue')).toHaveFocus()
    fireEvent.keyDown(menu, { key: 'ArrowUp' })
    expect(item('Move to another project…')).toHaveFocus()
    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    expect(item('Add child issue')).toHaveFocus()
    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    expect(item('Move up')).toHaveFocus()
    fireEvent.keyDown(menu, { key: 'End' })
    expect(item('Move to another project…')).toHaveFocus()
    fireEvent.keyDown(menu, { key: 'Home' })
    expect(item('Add child issue')).toHaveFocus()
  })

  it('Enter and Space activate the focused item and close the menu', async () => {
    const { store, actions, row } = setup('t-story')
    render(<RowActionsMenu row={row} store={store} />)
    let menu = await openMenu()
    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    fireEvent.keyDown(menu, { key: 'Enter' })
    expect(actions.moveStep).toHaveBeenCalledWith('b', 'up')
    expect(screen.queryByRole('menu')).toBeNull()
    menu = await openMenu()
    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    fireEvent.keyDown(menu, { key: ' ' })
    expect(actions.moveStep).toHaveBeenLastCalledWith('b', 'down')
  })

  it('Add child issue calls addChild with the row id', async () => {
    const { store, actions, row } = setup('t-story')
    render(<RowActionsMenu row={row} store={store} />)
    await openMenu()
    await userEvent.click(item('Add child issue'))
    expect(actions.addChild).toHaveBeenCalledWith('b')
  })

  it('a disabled item can be focused but Enter does not activate it', async () => {
    const { store, actions, row } = setup('t-story', { sortActive: true })
    render(<RowActionsMenu row={row} store={store} />)
    const menu = await openMenu()
    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    expect(item('Move up')).toHaveFocus()
    fireEvent.keyDown(menu, { key: 'Enter' })
    expect(actions.moveStep).not.toHaveBeenCalled()
    expect(screen.getByRole('menu')).toBeInTheDocument()
  })

  it('Escape closes the menu and focuses the button', async () => {
    const { store, row } = setup('t-story')
    render(<RowActionsMenu row={row} store={store} />)
    const menu = await openMenu()
    fireEvent.keyDown(menu, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.getByRole('button', { name: 'Actions for BRK-2' })).toHaveFocus()
  })

  it('Tab and a click outside close the menu', async () => {
    const { store, row } = setup('t-story')
    render(<RowActionsMenu row={row} store={store} />)
    const menu = await openMenu()
    fireEvent.keyDown(menu, { key: 'Tab' })
    expect(screen.queryByRole('menu')).toBeNull()
    await openMenu()
    act(() => {
      fireEvent.mouseDown(document.body)
    })
    expect(screen.queryByRole('menu')).toBeNull()
  })
})

describe('RowActionsMenu: items from other projects', () => {
  it('E39: Make subtask of… is disabled for a foreign row, with the reason, and does nothing', async () => {
    const a = makeIssue({ id: 'a', number: 1, typeId: 't-story', rank: 'a1' })
    const foreign = makeIssue({ id: 'b', number: 2, typeId: 't-story', rank: 'a2', projectId: 'p-ops', key: 'OPS-2' })
    const { store, actions, rows } = makeStore([a, foreign])
    const row = { ...issueRow(rows, 'b'), foreign: true }
    render(<RowActionsMenu row={row} store={store} />)
    await userEvent.click(screen.getByRole('button', { name: 'Actions for OPS-2' }))
    const moveTo = screen.getByRole('menuitem', { name: 'Make subtask of…' })
    expect(moveTo).toHaveAttribute('aria-disabled', 'true')
    expect(moveTo).toHaveAttribute('title', 'Open it in its own project to change its parent')
    await userEvent.click(moveTo)
    expect(actions.openMoveTo).not.toHaveBeenCalled()
  })
})
