import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import ColumnsMenu from './ColumnsMenu'
import { DEFAULT_COLUMN_STATE, normalizeColumnState, visibleColumnIds, type ListColumnState } from './listColumns'

function Harness({ onChange }: { onChange: (s: ListColumnState) => void }) {
  const [state, setState] = useState(normalizeColumnState({}))
  return (
    <>
      <ColumnsMenu columns={state} onChange={(s) => { setState(s); onChange(s) }} />
      <output data-testid="visible">{visibleColumnIds(state).join(',')}</output>
    </>
  )
}
const open = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Columns' }))
  return screen.getByRole('dialog', { name: 'Columns' })
}

describe('ColumnsMenu (E79)', () => {
  it('opens a labelled dialog with a checkbox per column and aria-expanded on the button', async () => {
    render(<Harness onChange={vi.fn()} />)
    const button = screen.getByRole('button', { name: 'Columns' })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    await open()
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getAllByRole('checkbox')).toHaveLength(13)
    expect(screen.getByRole('checkbox', { name: 'Due' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Labels' })).not.toBeChecked()
  })

  it('E79: unticking Due hides it and reports the new state', async () => {
    const onChange = vi.fn()
    render(<Harness onChange={onChange} />)
    await open()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Due' }))
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange.mock.calls[0][0].hidden).toContain('dueDate')
    expect(screen.getByTestId('visible').textContent).not.toContain('dueDate')
    await userEvent.click(screen.getByRole('checkbox', { name: 'Labels' }))
    expect(screen.getByTestId('visible').textContent).toContain('labels')
  })

  it('E79: "Move Due left" reorders it', async () => {
    render(<Harness onChange={vi.fn()} />)
    await open()
    await userEvent.click(screen.getByRole('button', { name: 'Move Due left' }))
    const visible = screen.getByTestId('visible').textContent!.split(',')
    expect(visible.indexOf('dueDate')).toBe(visible.indexOf('startDate') - 1)
  })

  it('moving is disabled at the ends', async () => {
    render(<Harness onChange={vi.fn()} />)
    await open()
    expect(screen.getByRole('button', { name: 'Move Key left' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move Key right' })).toBeEnabled()
  })

  it("E79: Summary's checkbox is disabled and checked", async () => {
    render(<Harness onChange={vi.fn()} />)
    await open()
    const summary = screen.getByRole('checkbox', { name: 'Summary' })
    expect(summary).toBeDisabled()
    expect(summary).toBeChecked()
  })

  it('E79: Reset columns restores the defaults', async () => {
    const onChange = vi.fn()
    render(<Harness onChange={onChange} />)
    await open()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Due' }))
    await userEvent.click(screen.getByRole('button', { name: 'Move Key right' }))
    await userEvent.click(screen.getByRole('button', { name: 'Reset columns' }))
    expect(onChange).toHaveBeenLastCalledWith(DEFAULT_COLUMN_STATE)
    expect(screen.getByTestId('visible').textContent).toBe(visibleColumnIds(DEFAULT_COLUMN_STATE).join(','))
  })

  it('E79: Escape closes the menu and focuses the Columns button', async () => {
    render(<Harness onChange={vi.fn()} />)
    const dialog = await open()
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Columns' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Columns' })).toHaveFocus()
  })

  it('a click outside closes it', async () => {
    render(<><Harness onChange={vi.fn()} /><button>outside</button></>)
    await open()
    await userEvent.click(screen.getByRole('button', { name: 'outside' }))
    expect(screen.queryByRole('dialog', { name: 'Columns' })).toBeNull()
  })
})
