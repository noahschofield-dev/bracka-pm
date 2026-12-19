// E30 and E31: the row menu in free and flexible schemes.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { makeIssue } from '../../../test/fixtures'
import { issueRow, makeStore } from '../../../test/listHelpers'
import type { ListIssueRow } from '../listRows'
import RowActionsMenu from './RowActionsMenu'

function setup(overrides: Partial<ListIssueRow>) {
  const a = makeIssue({ id: 'a', number: 1, typeId: 't-story', rank: 'a1' })
  const b = makeIssue({ id: 'b', number: 2, typeId: 't-story', rank: 'a2' })
  const ctx = makeStore([a, b])
  return { ...ctx, row: { ...issueRow(ctx.rows, 'b'), ...overrides } }
}
const openMenu = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Actions for BRK-2' }))
}
const item = (name: string) => screen.getByRole('menuitem', { name })

describe('RowActionsMenu: free and flexible schemes', () => {
  it('E30: a row that can have a parent has "Move to…" enabled, even on the first level', async () => {
    const { store, row } = setup({ levelIndex: 0, canHaveParent: true })
    render(<RowActionsMenu row={row} store={store} />)
    await openMenu()
    expect(item('Move to…')).not.toHaveAttribute('aria-disabled', 'true')
  })

  it('E30: a row that cannot have a parent has "Move to…" disabled with the top-level hint', async () => {
    const { store, row } = setup({ levelIndex: 0, canHaveParent: false })
    render(<RowActionsMenu row={row} store={store} />)
    await openMenu()
    expect(item('Move to…')).toHaveAttribute('aria-disabled', 'true')
    expect(item('Move to…')).toHaveAttribute('title', 'Top-level issues have no parent')
  })

  it('E30: a lower-level row cannot be told apart from today: Move to… is enabled', async () => {
    const { store, row } = setup({ levelIndex: 2, canHaveParent: true })
    render(<RowActionsMenu row={row} store={store} />)
    await openMenu()
    expect(item('Move to…')).not.toHaveAttribute('aria-disabled', 'true')
  })

  it('E31: "Add child issue" follows canHaveChildren', async () => {
    const yes = setup({ canHaveChildren: true })
    const { unmount } = render(<RowActionsMenu row={yes.row} store={yes.store} />)
    await openMenu()
    expect(screen.getByRole('menuitem', { name: 'Add child issue' })).toBeInTheDocument()
    unmount()
    const no = setup({ canHaveChildren: false })
    render(<RowActionsMenu row={no.row} store={no.store} />)
    await openMenu()
    expect(screen.queryByRole('menuitem', { name: 'Add child issue' })).toBeNull()
  })
})
