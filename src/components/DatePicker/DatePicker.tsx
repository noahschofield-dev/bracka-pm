import { useId, useRef, useState } from 'react'
import { CalendarBlankIcon, XIcon } from '@phosphor-icons/react'
import { todayDateOnly } from '../../../shared/dates.ts'
import useNativeKeyDown from '../../hooks/useNativeKeyDown'
import { formatDateOnlyLong } from '../../lib/dates'
import Popover from '../Popover/Popover'
import Calendar from './Calendar'
import { addDays, addMonths, parseTypedDate } from './dateMath'
import '../Select/Select.scss'
import './DatePicker.scss'

interface DatePickerProps {
  id: string
  /** 'YYYY-MM-DD' or null. */
  value: string | null
  onChange: (value: string | null) => void
  /** The earliest day that can be chosen. */
  min?: string | null
  placeholder?: string
  disabled?: boolean
}

const EARLIEST = '1900-01-01'
const LATEST = '2999-12-31'

/** Where a key moves the highlighted day, or null when it isn't a calendar key. */
function movedDay(key: string, shift: boolean, day: string): string | null {
  switch (key) {
    case 'ArrowLeft':
      return addDays(day, -1)
    case 'ArrowRight':
      return addDays(day, 1)
    case 'ArrowUp':
      return addDays(day, -7)
    case 'ArrowDown':
      return addDays(day, 7)
    case 'PageUp':
      return addMonths(day, shift ? -12 : -1)
    case 'PageDown':
      return addMonths(day, shift ? 12 : 1)
    default:
      return null
  }
}

/** A date box with a calendar. The date can be typed, or chosen with the mouse or the arrow keys. */
export default function DatePicker({
  id,
  value,
  onChange,
  min: earliest,
  placeholder = 'Select a date',
  disabled,
}: DatePickerProps) {
  const gridId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const min = earliest ?? EARLIEST
  const today = todayDateOnly()
  const [isOpen, setOpen] = useState(false)
  const [active, setActive] = useState(today)
  /** What was typed, or null while the box shows the value. */
  const [text, setText] = useState<string | null>(null)
  const open = isOpen && !disabled

  const clamp = (date: string) => (date < min ? min : date > LATEST ? LATEST : date)

  /** The typed date: null for an empty box, undefined when it can't be used. */
  function typedDate(typed: string): string | null | undefined {
    if (typed.trim() === '') return null
    const date = parseTypedDate(typed, today)
    return date === null || date < min || date > LATEST ? undefined : date
  }
  const invalid = text !== null && typedDate(text) === undefined

  function openCalendar() {
    setActive(clamp(value ?? today))
    setOpen(true)
  }

  function close() {
    setOpen(false)
    setText(null)
  }

  function choose(next: string | null) {
    close()
    if (next !== value) onChange(next)
  }

  /** Uses the typed date, or goes back to the value when it isn't one. */
  function commitText() {
    const date = text === null ? undefined : typedDate(text)
    if (date === undefined) close()
    else choose(date)
  }

  function move(next: string) {
    setText(null)
    setActive(clamp(next))
  }

  useNativeKeyDown(inputRef, (e) => {
    if (e.isComposing) return
    if (e.key === 'Enter') {
      if (e.ctrlKey || e.metaKey) {
        // The dialog's submit shortcut: hand over a typed date first, then let it through.
        commitText()
        return
      }
      e.preventDefault()
      if (!open) openCalendar()
      else if (text === null) choose(active)
      else if (!invalid) commitText()
    } else if (e.key === 'Escape') {
      // Only the calendar closes, not the dialog or panel around it.
      if (open) {
        e.preventDefault()
        e.stopPropagation()
        close()
      }
    } else if (e.ctrlKey || e.metaKey) {
      return
    } else if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        openCalendar()
      }
    } else if (text !== null && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      // While typing, these move the text cursor.
      return
    } else {
      const next = movedDay(e.key, e.shiftKey, active)
      if (next === null) return
      e.preventDefault()
      move(next)
    }
  })

  return (
    <>
      <div
        ref={rootRef}
        className={`picker${open ? ' is-open' : ''}${disabled ? ' is-disabled' : ''}`}
        onClick={() => {
          if (disabled) return
          inputRef.current?.focus()
          // Select the shown date, so typing replaces it.
          if (text === null) inputRef.current?.select()
          if (!open) openCalendar()
        }}
      >
        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          aria-haspopup="grid"
          aria-expanded={open}
          aria-controls={open ? gridId : undefined}
          aria-activedescendant={open ? `${gridId}-${active}` : undefined}
          aria-invalid={invalid || undefined}
          autoComplete="off"
          className="picker__input"
          placeholder={placeholder}
          disabled={disabled}
          value={text ?? (value ? formatDateOnlyLong(value) : '')}
          onFocus={(e) => e.target.select()}
          onChange={(e) => {
            const typed = e.target.value
            setText(typed)
            setActive(clamp(typedDate(typed) ?? (open ? active : (value ?? today))))
            setOpen(true)
          }}
          onBlur={commitText}
        />
        {value && !disabled && (
          <button
            type="button"
            className="picker__clear"
            // The keyboard way to clear is to delete the text.
            tabIndex={-1}
            aria-label="Clear"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.stopPropagation()
              choose(null)
            }}
          >
            <XIcon size={12} weight="bold" aria-hidden="true" />
          </button>
        )}
        <CalendarBlankIcon size={16} className="date-picker__icon" aria-hidden="true" />
      </div>
      {open && (
        <Popover anchor={rootRef}>
          <Calendar
            id={gridId}
            value={value}
            active={active}
            today={today}
            min={min}
            max={LATEST}
            onActive={move}
            onPick={choose}
          />
        </Popover>
      )}
    </>
  )
}
