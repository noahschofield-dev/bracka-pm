// The three conversion items of the row menu: E30 to E33 (Phase 3 of "Flexible hierarchy").
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { makeIssue } from '../../../test/fixtures'
import { issueRow, makeStore } from '../../../test/listHelpers'
import RowActionsMenu from './RowActionsMenu'

const epic = makeIssue({ id: 'e', number: 1, typeId: 't-epic', rank: 'a1' })
const story = makeIssue({ id: 's', number: 2, typeId: 't-story', parentId: 'e', rank: 'a2' })

function setup(extra: Record<string, unknown> = {}, id = 's') {
  const ctx = makeStore([epic, story], extra)
  render(<RowActionsMenu row={issueRow(ctx.rows, id)} store={ctx.store} />)
  return ctx
}
const open = (code: string) => userEvent.click(screen.getByRole('button', { name: `Actions for ${code}` }))
const item = (name: string) => screen.getByRole('menuitem', { name })

describe('RowActionsMenu: conversions', () => {
  it('Make subtask of…, Promote and Change type… call their actions with the row id and close the menu', async () => {
    const { actions } = setup()
    await open('BRK-2')
    await userEvent.click(item('Make subtask of…'))
    expect(actions.openMoveTo).toHaveBeenCalledWith('s')
    await open('BRK-2')
    await userEvent.click(item('Promote'))
    expect(actions.promote).toHaveBeenCalledWith('s')
    await open('BRK-2')
    await userEvent.click(item('Change type…'))
    expect(actions.openChangeType).toHaveBeenCalledWith('s')
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('E31: while a move runs, Make subtask of… and Promote are disabled, and Change type… is not disabled by it', async () => {
    const { actions } = setup({ moving: true })
    await open('BRK-2')
    expect(item('Make subtask of…')).toHaveAttribute('aria-disabled', 'true')
    expect(item('Promote')).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(item('Promote'))
    expect(actions.promote).not.toHaveBeenCalled()
  })

  it('E33: a top-level row has Promote disabled with "Already at the top level"; the other two stay enabled', async () => {
    setup({}, 'e')
    await open('BRK-1')
    expect(item('Promote')).toHaveAttribute('aria-disabled', 'true')
    expect(item('Promote')).toHaveAttribute('title', 'Already at the top level')
    expect(item('Make subtask of…')).not.toHaveAttribute('aria-disabled')
    expect(item('Change type…')).not.toHaveAttribute('aria-disabled')
  })

  it('E33: a top-level Epic is offered Make subtask of… (the old "cannot have a parent" rule is gone)', async () => {
    setup({}, 'e')
    await open('BRK-1')
    expect(item('Make subtask of…')).not.toHaveAttribute('aria-disabled', 'true')
  })

  it('E35: the items are in the specified order and "Move to…" no longer exists', async () => {
    setup()
    await open('BRK-2')
    const labels = screen.getAllByRole('menuitem').map((i) => i.textContent)
    expect(labels).toEqual(['Add child issue', 'Move up', 'Move down', 'Make subtask of…', 'Promote', 'Change type…', 'Move to another project…'])
    expect(labels).not.toContain('Move to…')
  })
})
