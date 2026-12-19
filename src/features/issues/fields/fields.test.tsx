// The real pickers (page tests use the fakes in src/test/fakeFields.tsx instead).
import { useState } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import Modal from '../../../components/Modal/Modal'
import { formatDateOnlyLong } from '../../../lib/dates'
import CellEditor from '../../list/cells/CellEditor'
import type { ParentOption } from '../issueForm'
import { DateInput, LabelsInput, MultiOptionSelect, OptionSelect, ParentPicker, UserPicker } from './index'

const COLORS = [
  { value: 'red', label: 'Red' },
  { value: 'green', label: 'Green' },
  { value: 'blue', label: 'Blue' },
]
const USERS = [
  { id: 'u1', name: 'Test Person One', email: 'one@example.com' },
  { id: 'u2', name: 'Test Person Two', email: 'two@example.com' },
]
const PARENTS: ParentOption[] = [1, 2].map((n) => ({
  id: `p${n}`,
  key: `TST-${n}`,
  number: n,
  title: `Parent ${n}`,
  typeName: 'Epic',
  typeIcon: 'lightning' as ParentOption['typeIcon'],
  typeColor: '#4f46e5',
}))

const box = () => screen.getByRole('combobox', { name: 'Field' })
const optionNames = () => screen.getAllByRole('option').map((o) => o.textContent)
const label = <label htmlFor="f">Field</label>

describe('OptionSelect', () => {
  function setup(props: { disabled?: boolean } = {}) {
    const onChange = vi.fn()
    render(
      <>
        {label}
        <OptionSelect id="f" options={COLORS} value="green" onChange={onChange} {...props} />
      </>,
    )
    return onChange
  }

  it('shows the value and picks another with the mouse', async () => {
    const onChange = setup()
    expect(box()).toHaveTextContent('Green')
    await userEvent.click(box())
    expect(screen.getByRole('option', { name: 'Green' })).toHaveAttribute('aria-selected', 'true')
    await userEvent.click(screen.getByRole('option', { name: 'Blue' }))
    expect(onChange).toHaveBeenCalledExactlyOnceWith('blue')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(box()).toHaveFocus()
  })

  it('works with the keyboard and wraps around', async () => {
    const onChange = setup()
    await userEvent.tab()
    await userEvent.keyboard('{ArrowDown}')
    expect(box()).toHaveAttribute('aria-activedescendant', screen.getByRole('option', { name: 'Green' }).id)
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}')
    expect(onChange).toHaveBeenCalledExactlyOnceWith('red')
  })

  it('jumps to an option by typing its first letters', async () => {
    const onChange = setup()
    await userEvent.tab()
    await userEvent.keyboard('bl{Enter}')
    expect(onChange).toHaveBeenCalledExactlyOnceWith('blue')
  })

  it('says nothing when the same option is picked, and closes on blur', async () => {
    const onChange = setup()
    await userEvent.click(box())
    await userEvent.click(screen.getByRole('option', { name: 'Green' }))
    await userEvent.click(box())
    await userEvent.tab()
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('does not open while disabled', async () => {
    setup({ disabled: true })
    await userEvent.click(box())
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })
})

describe('MultiOptionSelect', () => {
  it('stays open while options are ticked and unticked', async () => {
    const onChange = vi.fn()
    function Host() {
      const [value, setValue] = useState<string[]>([])
      return (
        <>
          {label}
          <MultiOptionSelect
            id="f"
            options={COLORS}
            value={value}
            placeholder="Any color"
            onChange={(v) => {
              onChange(v)
              setValue(v)
            }}
          />
        </>
      )
    }
    render(<Host />)
    expect(box()).toHaveTextContent('Any color')
    await userEvent.click(box())
    await userEvent.click(screen.getByRole('option', { name: 'Red' }))
    await userEvent.click(screen.getByRole('option', { name: 'Blue' }))
    expect(box()).toHaveTextContent('Red, Blue')
    await userEvent.click(screen.getByRole('option', { name: 'Red' }))
    expect(onChange.mock.calls).toEqual([[['red']], [['red', 'blue']], [['blue']]])
  })
})

describe('UserPicker', () => {
  function setup(props: { value?: string | null; allowClear?: boolean } = {}) {
    const onChange = vi.fn()
    render(
      <>
        {label}
        <UserPicker id="f" users={USERS} value="u1" onChange={onChange} allowClear placeholder="Unassigned" {...props} />
      </>,
    )
    return onChange
  }

  it('searches by email', async () => {
    const onChange = setup()
    expect(box()).toHaveValue('Test Person One')
    await userEvent.click(box())
    await userEvent.keyboard('two@')
    expect(screen.getAllByRole('option')).toHaveLength(1)
    await userEvent.keyboard('{Enter}')
    expect(onChange).toHaveBeenCalledExactlyOnceWith('u2')
  })

  it('clears with the first option, the button, or by deleting the text', async () => {
    const onChange = setup()
    await userEvent.click(box())
    await userEvent.click(screen.getByRole('option', { name: 'Unassigned' }))
    await userEvent.click(screen.getByRole('button', { name: 'Clear' }))
    await userEvent.clear(box())
    await userEvent.tab()
    expect(onChange.mock.calls).toEqual([[null], [null], [null]])
  })

  it('cannot be cleared without allowClear', async () => {
    const onChange = setup({ allowClear: false })
    expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument()
    await userEvent.clear(box())
    await userEvent.tab()
    expect(onChange).not.toHaveBeenCalled()
    expect(box()).toHaveValue('Test Person One')
  })

  it('names a user who is not in the list, and says when nobody matches', async () => {
    setup({ value: 'gone' })
    expect(box()).toHaveValue('Unknown user')
    await userEvent.type(box(), 'zzz')
    expect(screen.getByText('No matching people')).toBeInTheDocument()
  })
})

describe('ParentPicker', () => {
  it('shows the key and title, newest first, and finds by key', async () => {
    const onChange = vi.fn()
    render(
      <>
        {label}
        <ParentPicker id="f" options={PARENTS} value="p1" onChange={onChange} />
      </>,
    )
    expect(box()).toHaveValue('TST-1 Parent 1')
    await userEvent.click(box())
    expect(optionNames()).toEqual(['None', 'TST-2Parent 2', 'TST-1Parent 1'])
    await userEvent.keyboard('tst-2{Enter}')
    expect(onChange).toHaveBeenCalledExactlyOnceWith('p2')
  })
})

describe('LabelsInput', () => {
  function setup(value: string[] = ['ui']) {
    const onChange = vi.fn()
    render(
      <>
        {label}
        <LabelsInput id="f" value={value} suggestions={['ui', 'Build', 'docs']} onChange={onChange} />
        <button type="button">Next</button>
      </>,
    )
    return onChange
  }

  it('reports once, when focus leaves', async () => {
    const onChange = setup()
    await userEvent.click(box())
    expect(optionNames()).toEqual(['Build', 'docs'])
    await userEvent.click(screen.getByRole('option', { name: 'docs' }))
    await userEvent.keyboard('new  label{Enter}')
    expect(onChange).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(onChange).toHaveBeenCalledExactlyOnceWith(['ui', 'docs', 'new label'])
  })

  it('adds exactly what was typed, using the existing spelling', async () => {
    const onChange = setup()
    // "ui" is inside "Build", but Enter adds the typed text.
    await userEvent.type(box(), 'il{Enter}BUILD{Enter}UI{Enter}{Enter}')
    expect(onChange).toHaveBeenCalledExactlyOnceWith(['ui', 'il', 'Build'])
  })

  it('keeps text that was typed but not added', async () => {
    const onChange = setup([])
    await userEvent.type(box(), 'draft')
    await userEvent.tab()
    expect(onChange).toHaveBeenCalledExactlyOnceWith(['draft'])
  })

  it('removes with Backspace or the button, and Escape puts them back', async () => {
    const onChange = setup(['a', 'b'])
    await userEvent.click(screen.getByRole('button', { name: 'Remove a' }))
    await userEvent.keyboard('{Backspace}')
    expect(screen.queryByText('b')).not.toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(screen.getByText('a')).toBeInTheDocument()
    await userEvent.tab()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('hands over the labels before Ctrl+Enter submits', async () => {
    const onChange = setup([])
    await userEvent.type(box(), 'fast{Control>}{Enter}{/Control}')
    expect(onChange).toHaveBeenCalledExactlyOnceWith(['fast'])
  })
})

describe('DateInput', () => {
  function setup(props: { value?: string | null; min?: string } = {}) {
    const onChange = vi.fn()
    render(
      <>
        {label}
        <DateInput id="f" value="2026-12-17" onChange={onChange} {...props} />
      </>,
    )
    return onChange
  }
  const day = (n: string) => within(screen.getByRole('grid')).getAllByText(n)[0]

  it('picks a day with the mouse, in another month', async () => {
    const onChange = setup()
    expect(box()).toHaveValue(formatDateOnlyLong('2026-12-17'))
    await userEvent.click(box())
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }))
    await userEvent.click(day('15'))
    expect(onChange).toHaveBeenCalledExactlyOnceWith('2027-01-15')
    expect(screen.queryByRole('grid')).not.toBeInTheDocument()
  })

  it('picks a day with the arrow keys', async () => {
    const onChange = setup()
    await userEvent.tab()
    await userEvent.keyboard('{Enter}{ArrowDown}{ArrowLeft}{PageDown}{Enter}')
    expect(onChange).toHaveBeenCalledExactlyOnceWith('2027-01-23')
  })

  it('takes a typed date on blur and drops one it cannot read', async () => {
    const onChange = setup()
    await userEvent.clear(box())
    await userEvent.type(box(), '3 Mar 2027')
    await userEvent.tab()
    expect(onChange).toHaveBeenCalledExactlyOnceWith('2027-03-03')
    await userEvent.clear(box())
    await userEvent.type(box(), 'someday')
    expect(box()).toHaveAttribute('aria-invalid', 'true')
    await userEvent.tab()
    expect(onChange).toHaveBeenCalledOnce()
    expect(box()).toHaveValue(formatDateOnlyLong('2026-12-17'))
  })

  it('clears with the button or by deleting the text', async () => {
    const onChange = setup()
    await userEvent.click(screen.getByRole('button', { name: 'Clear' }))
    await userEvent.clear(box())
    await userEvent.tab()
    expect(onChange.mock.calls).toEqual([[null], [null]])
  })

  it('refuses days before the minimum', async () => {
    const onChange = setup({ min: '2026-12-10' })
    await userEvent.click(box())
    expect(day('9')).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(day('9'))
    expect(screen.getByRole('button', { name: 'Previous month' })).toBeDisabled()
    await userEvent.clear(box())
    await userEvent.type(box(), '2026-12-09')
    await userEvent.tab()
    expect(onChange).not.toHaveBeenCalled()
  })
})

describe('inside other components', () => {
  it('Escape closes the list first, then the dialog', async () => {
    const onClose = vi.fn()
    render(
      <Modal open onClose={onClose} title="Dialog">
        {label}
        <OptionSelect id="f" options={COLORS} value="red" onChange={() => {}} />
      </Modal>,
    )
    await userEvent.click(box())
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
    await userEvent.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('the keyboard works in a list cell, whose editor stops keys before React sees them', async () => {
    const onChange = vi.fn()
    const onCancel = vi.fn()
    render(
      <CellEditor id="f" label="Field" onCancel={onCancel}>
        <OptionSelect id="f" options={COLORS} value="red" onChange={onChange} />
      </CellEditor>,
    )
    expect(box()).toHaveFocus()
    await userEvent.keyboard('{Enter}{Escape}')
    expect(onCancel).not.toHaveBeenCalled()
    await userEvent.keyboard('{Enter}{ArrowDown}{Enter}')
    expect(onChange).toHaveBeenCalledExactlyOnceWith('green')
    await userEvent.keyboard('{Escape}')
    expect(onCancel).toHaveBeenCalledOnce()
  })

  it('a press in the list does not take focus', async () => {
    render(
      <>
        {label}
        <OptionSelect id="f" options={COLORS} value="red" onChange={() => {}} />
      </>,
    )
    await userEvent.click(box())
    // fireEvent returns false when the default action (moving focus) was prevented.
    expect(fireEvent.mouseDown(screen.getByRole('listbox'))).toBe(false)
  })
})
