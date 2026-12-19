import { useId, useRef, useState } from 'react'
import { CaretDownIcon } from '@phosphor-icons/react'
import useNativeKeyDown from '../../hooks/useNativeKeyDown'
import Popover from '../Popover/Popover'
import OptionList from './OptionList'
import { nextIndex, optionId, type PickerOption } from './options'
import './Select.scss'

interface SelectProps<T extends string> {
  /** Goes on the button, so `<label htmlFor={id}>` names it. */
  id: string
  options: PickerOption<T>[]
  /** The chosen values (one at most unless `multiple`). */
  selected: T[]
  /** An option was chosen. With `multiple` it may be one that's already selected (to clear it). */
  onPick: (value: T) => void
  multiple?: boolean
  placeholder?: string
  disabled?: boolean
}

const TYPEAHEAD_MS = 600

/** A dropdown of fixed choices. For a list people need to search, use Combobox. */
export default function Select<T extends string>({
  id,
  options,
  selected,
  onPick,
  multiple,
  placeholder,
  disabled,
}: SelectProps<T>) {
  const listId = useId()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const typed = useRef({ text: '', at: 0 })
  const [isOpen, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const open = isOpen && !disabled
  const chosen = options.filter((o) => selected.includes(o.value))

  function openList() {
    setActive(Math.max(options.findIndex((o) => selected.includes(o.value)), 0))
    setOpen(true)
  }

  function pick(option: PickerOption<T> | undefined) {
    if (!option) return
    if (!multiple) setOpen(false)
    if (multiple || !selected.includes(option.value)) onPick(option.value)
  }

  /** Jumps to the first option that starts with what was typed. */
  function typeahead(key: string, at: number) {
    const recent = at - typed.current.at < TYPEAHEAD_MS
    const text = (recent ? typed.current.text : '') + key.toLowerCase()
    typed.current = { text, at }
    const index = options.findIndex((o) => o.label.toLowerCase().startsWith(text))
    if (!open) openList()
    if (index >= 0) setActive(index)
  }

  useNativeKeyDown(buttonRef, (e) => {
    if (e.ctrlKey || e.metaKey) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      if (open) pick(options[active])
      else openList()
    } else if (e.key === 'Escape') {
      // Only the list closes, not the dialog or panel around it.
      if (open) {
        e.preventDefault()
        e.stopPropagation()
        setOpen(false)
      }
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (open) setActive(nextIndex(e.key, active, options.length))
      else openList()
    } else if (open && (e.key === 'Home' || e.key === 'End')) {
      e.preventDefault()
      setActive(e.key === 'Home' ? 0 : Math.max(options.length - 1, 0))
    } else if (e.key.length === 1 && !e.altKey) {
      typeahead(e.key, e.timeStamp)
    }
  })

  return (
    <>
      <button
        ref={buttonRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && options[active] ? optionId(listId, active) : undefined}
        className={`picker${open ? ' is-open' : ''}`}
        disabled={disabled}
        onClick={() => {
          // Safari doesn't focus a clicked button, and closing relies on blur.
          buttonRef.current?.focus()
          if (open) setOpen(false)
          else openList()
        }}
        onKeyUp={(e) => {
          // Firefox clicks a button when Space is released.
          if (e.key === ' ') e.preventDefault()
        }}
        onBlur={() => setOpen(false)}
      >
        {!multiple && chosen[0]?.icon}
        <span className={`picker__value${chosen.length === 0 ? ' is-placeholder' : ''}`}>
          {chosen.length === 0 ? placeholder : chosen.map((o) => o.label).join(', ')}
        </span>
        <CaretDownIcon size={14} className="picker__caret" aria-hidden="true" />
      </button>
      {open && (
        <Popover anchor={buttonRef}>
          <OptionList
            id={listId}
            labelledBy={id}
            options={options}
            selected={selected}
            active={active}
            onActive={setActive}
            onPick={pick}
            multiple={multiple}
          />
        </Popover>
      )}
    </>
  )
}
