import { useId, useRef, useState } from 'react'
import { XIcon } from '@phosphor-icons/react'
import useNativeKeyDown from '../../hooks/useNativeKeyDown'
import Popover from '../Popover/Popover'
import OptionList from './OptionList'
import { nextIndex, optionId, type PickerOption } from './options'
import './Select.scss'

interface TagInputProps {
  id: string
  value: string[]
  suggestions: string[]
  /** Called with the full list when focus leaves the control, or on Enter in the empty box. Not for every tag. */
  onChange: (value: string[]) => void
  placeholder?: string
  maxLength?: number
  disabled?: boolean
}

const clean = (text: string) => text.trim().replace(/\s+/g, ' ')
const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** Adds a name unless it's empty or already there (in any case). */
function withTag(tags: string[], raw: string): string[] {
  const name = clean(raw)
  return name === '' || tags.some((tag) => sameName(tag, name)) ? tags : [...tags, name]
}

/** Names as chips. Type a new one and press Enter, or pick an existing one. */
export default function TagInput({ id, value, suggestions, onChange, placeholder, maxLength, disabled }: TagInputProps) {
  const listId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [isOpen, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [text, setText] = useState('')
  /** Edits that haven't been reported yet, or null when there are none. */
  const [draft, setDraft] = useState<string[] | null>(null)
  const tags = draft ?? value
  const open = isOpen && !disabled

  const name = clean(text)
  const isAdded = (wanted: string) => tags.some((tag) => sameName(tag, wanted))
  const matches = suggestions.filter((s) => s.toLowerCase().includes(name.toLowerCase()) && !isAdded(s))
  const exact = matches.find((s) => sameName(s, name))
  const options: PickerOption[] = matches.filter((s) => s !== exact).map((s) => ({ value: s, label: s }))
  // What was typed comes first, so Enter always adds exactly that.
  if (exact) options.unshift({ value: exact, label: exact })
  else if (name !== '' && !isAdded(name)) options.unshift({ value: name, label: `Add “${name}”` })

  function openList() {
    setActive(0)
    setOpen(true)
  }

  function reset() {
    setOpen(false)
    setText('')
  }

  function add(next: string) {
    setDraft(withTag(tags, next))
    reset()
  }

  function remove(tag: string) {
    setDraft(tags.filter((t) => t !== tag))
  }

  /** Reports the tags, including text that was typed but not added yet. */
  function commit() {
    const next = withTag(tags, exact ?? text)
    reset()
    setDraft(null)
    if (next !== value) onChange(next)
  }

  useNativeKeyDown(inputRef, (e) => {
    if (e.isComposing) return
    if (e.key === 'Enter') {
      if (e.ctrlKey || e.metaKey) {
        // The dialog's submit shortcut: hand over the tags first, then let it through.
        commit()
        return
      }
      e.preventDefault()
      if (open && options[active]) add(options[active].value)
      else if (name !== '') reset()
      else commit()
    } else if (e.key === 'Escape') {
      if (open) {
        // Only the list closes, not the dialog or panel around it.
        e.preventDefault()
        e.stopPropagation()
        reset()
      } else {
        setDraft(null)
      }
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (open) setActive(nextIndex(e.key, active, options.length))
      else openList()
    } else if (e.key === 'Backspace' && text === '' && tags.length > 0) {
      remove(tags[tags.length - 1])
    }
  })

  return (
    <>
      <div
        ref={rootRef}
        className={`picker picker--tags${open ? ' is-open' : ''}${disabled ? ' is-disabled' : ''}`}
        onClick={() => {
          if (disabled) return
          inputRef.current?.focus()
          if (!open) openList()
        }}
      >
        {tags.map((tag) => (
          <span key={tag} className="picker__tag">
            <span className="picker__tag-name">{tag}</span>
            {!disabled && (
              <button
                type="button"
                className="picker__tag-remove"
                // The keyboard way to remove is Backspace in the empty box.
                tabIndex={-1}
                aria-label={`Remove ${tag}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation()
                  // The change is reported when focus leaves, so make sure it's here.
                  inputRef.current?.focus()
                  remove(tag)
                }}
              >
                <XIcon size={10} weight="bold" aria-hidden="true" />
              </button>
            )}
          </span>
        ))}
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
          className="picker__input"
          placeholder={tags.length === 0 ? placeholder : undefined}
          maxLength={maxLength}
          disabled={disabled}
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            openList()
          }}
          onBlur={commit}
        />
      </div>
      {open && (
        <Popover anchor={rootRef}>
          <OptionList
            id={listId}
            labelledBy={id}
            options={options}
            selected={[]}
            active={active}
            onActive={setActive}
            onPick={(option) => add(option.value)}
            emptyText={name === '' ? 'Type a name to add it' : 'Already added'}
          />
        </Popover>
      )}
    </>
  )
}
