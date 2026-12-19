import { useId, useRef, useState } from 'react'
import { CaretDownIcon, XIcon } from '@phosphor-icons/react'
import useNativeKeyDown from '../../hooks/useNativeKeyDown'
import Popover from '../Popover/Popover'
import OptionList from './OptionList'
import { nextIndex, optionId, type PickerOption } from './options'
import './Select.scss'

interface ComboboxProps {
  id: string
  /** The chosen option, or null. It doesn't have to be in the search results. */
  selected: PickerOption | null
  /** The options to show for a search text ('' gives the starting list). */
  search: (text: string) => PickerOption[]
  onChange: (value: string | null) => void
  /** Shown when nothing is chosen. With `allowClear` it's also the first option, which clears the value. */
  placeholder: string
  allowClear?: boolean
  emptyText?: string
  disabled?: boolean
}

// The value of the option that clears. Never a real id.
const CLEAR = ''

const textOf = (option: PickerOption) => (option.prefix ? `${option.prefix} ${option.label}` : option.label)

/** Pick one option from a list that can be searched by typing. */
export default function Combobox({
  id,
  selected,
  search,
  onChange,
  placeholder,
  allowClear,
  emptyText,
  disabled,
}: ComboboxProps) {
  const listId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [isOpen, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  /** What was typed, or null while the box shows the chosen option. */
  const [query, setQuery] = useState<string | null>(null)
  const open = isOpen && !disabled
  const value = selected?.value ?? null

  function optionsFor(text: string): PickerOption[] {
    const found = search(text)
    return allowClear && text.trim() === '' ? [{ value: CLEAR, label: placeholder }, ...found] : found
  }
  const options = open ? optionsFor(query ?? '') : []

  function openList() {
    setActive(Math.max(optionsFor('').findIndex((o) => o.value === (value ?? CLEAR)), 0))
    setOpen(true)
  }

  function close() {
    setOpen(false)
    setQuery(null)
  }

  function choose(next: string | null) {
    close()
    if (next !== value) onChange(next)
  }

  function pick(option: PickerOption | undefined) {
    if (option) choose(option.value === CLEAR ? null : option.value)
  }

  useNativeKeyDown(inputRef, (e) => {
    if (e.ctrlKey || e.metaKey || e.isComposing) return
    if (e.key === 'Enter') {
      // Never submits the form around it.
      e.preventDefault()
      if (open) pick(options[active])
      else openList()
    } else if (e.key === 'Escape') {
      // Only the list closes, not the dialog or panel around it.
      if (open) {
        e.preventDefault()
        e.stopPropagation()
        close()
      }
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (open) setActive(nextIndex(e.key, active, options.length))
      else openList()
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
          // Select the shown name, so typing replaces it.
          if (query === null) inputRef.current?.select()
          if (!open) openList()
        }}
      >
        {query === null && selected?.icon}
        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-activedescendant={open && options[active] ? optionId(listId, active) : undefined}
          autoComplete="off"
          spellCheck={false}
          className="picker__input"
          placeholder={placeholder}
          disabled={disabled}
          value={query ?? (selected ? textOf(selected) : '')}
          onFocus={(e) => e.target.select()}
          onChange={(e) => {
            setQuery(e.target.value)
            setActive(0)
            setOpen(true)
          }}
          onBlur={() => {
            // Deleting the text clears the value. Any other unfinished search is dropped.
            if (allowClear && query?.trim() === '') choose(null)
            else close()
          }}
        />
        {allowClear && selected && !disabled && (
          <button
            type="button"
            className="picker__clear"
            // The keyboard way to clear is the first option in the list.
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
        <CaretDownIcon size={14} className="picker__caret" aria-hidden="true" />
      </div>
      {open && (
        <Popover anchor={rootRef}>
          <OptionList
            id={listId}
            labelledBy={id}
            options={options}
            selected={[value ?? CLEAR]}
            active={active}
            onActive={setActive}
            onPick={pick}
            emptyText={emptyText}
          />
        </Popover>
      )}
    </>
  )
}
