import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { makeIssue } from '../../../test/fixtures'
import { makeStore } from '../../../test/listHelpers'
import type { ListAddRow } from '../listRows'
import QuickAddCell from './QuickAddCell'
import SummaryCell from './SummaryCell'

const addUnder: ListAddRow = { kind: 'add', id: 'add:p1', treeParentId: 'p1', parentCode: 'BRK-3', expanded: false }
const addRoot: ListAddRow = { kind: 'add', id: 'add:root', treeParentId: null, parentCode: null, expanded: false }
const setup = () => makeStore([makeIssue({ id: 'p1', number: 3, typeId: 't-story' })])

describe('QuickAddCell', () => {
  it('E61: shows an "Add issue under BRK-3" button; activating it opens the quick add', async () => {
    const { store, actions } = setup()
    render(<QuickAddCell row={addUnder} store={store} />)
    await userEvent.click(screen.getByRole('button', { name: 'Add issue under BRK-3' }))
    expect(actions.openQuickAdd).toHaveBeenCalledWith('add:p1')
    expect(screen.getByRole('textbox', { name: 'Summary of the new issue under BRK-3' })).toHaveFocus()
  })

  it('E62: the top-level row has its own names', async () => {
    const { store } = setup()
    render(<QuickAddCell row={addRoot} store={store} />)
    await userEvent.click(screen.getByRole('button', { name: 'Add top-level issue' }))
    expect(screen.getByRole('textbox', { name: 'Summary of the new top-level issue' })).toHaveAttribute(
      'placeholder',
      'What needs to be done?',
    )
  })

  it('E61: typing updates the store text and Enter submits through the action', async () => {
    const { store, actions } = setup()
    act(() => store.set({ quickAdd: { rowId: 'add:p1', text: '', saving: false } }))
    render(<QuickAddCell row={addUnder} store={store} />)
    const input = screen.getByRole('textbox')
    await userEvent.type(input, 'Write docs')
    expect(actions.setQuickAddText).toHaveBeenLastCalledWith('Write docs')
    expect(input).toHaveValue('Write docs')
    await userEvent.type(input, '{Enter}')
    expect(actions.submitQuickAdd).toHaveBeenCalledTimes(1)
  })

  it('E63: the input is disabled while saving, and focus returns to it afterwards', async () => {
    const { store } = setup()
    act(() => store.set({ quickAdd: { rowId: 'add:p1', text: 'x', saving: true } }))
    render(<QuickAddCell row={addUnder} store={store} />)
    expect(screen.getByRole('textbox')).toBeDisabled()
    act(() => store.set({ quickAdd: { rowId: 'add:p1', text: '', saving: false } }))
    await waitFor(() => expect(screen.getByRole('textbox')).toBeEnabled())
    expect(screen.getByRole('textbox')).toHaveFocus()
    expect(screen.getByRole('textbox')).toHaveValue('')
  })

  it('E65: Escape closes the input and the grid does not see the key', async () => {
    const { store, actions } = setup()
    act(() => store.set({ quickAdd: { rowId: 'add:p1', text: 'abc', saving: false } }))
    const { container } = render(<QuickAddCell row={addUnder} store={store} />)
    const seen: string[] = []
    container.addEventListener('keydown', (e) => seen.push(e.key))
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' })
    expect(actions.closeQuickAdd).toHaveBeenCalled()
    expect(seen).toEqual([])
  })

  it('E65: blurring an empty input closes it', async () => {
    const { store, actions } = setup()
    act(() => store.set({ quickAdd: { rowId: 'add:p1', text: '', saving: false } }))
    render(
      <>
        <QuickAddCell row={addUnder} store={store} />
        <button>elsewhere</button>
      </>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'elsewhere' }))
    await waitFor(() => expect(actions.closeQuickAdd).toHaveBeenCalled())
  })

  it('E65: blurring an input with text keeps it open', async () => {
    const { store, actions } = setup()
    act(() => store.set({ quickAdd: { rowId: 'add:p1', text: 'draft', saving: false } }))
    render(
      <>
        <QuickAddCell row={addUnder} store={store} />
        <button>elsewhere</button>
      </>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'elsewhere' }))
    await new Promise((r) => setTimeout(r, 30))
    expect(actions.closeQuickAdd).not.toHaveBeenCalled()
    expect(screen.getByRole('textbox')).toHaveValue('draft')
  })

  it('an add row in the Summary column renders the quick add; other rows open only their own', () => {
    const { store } = setup()
    act(() => store.set({ quickAdd: { rowId: 'add:root', text: '', saving: false } }))
    render(<SummaryCell row={addUnder} store={store} />)
    expect(screen.getByRole('button', { name: 'Add issue under BRK-3' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).toBeNull()
  })
})
