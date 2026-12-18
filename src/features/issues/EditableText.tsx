import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import './EditableText.scss'

interface EditableTextProps {
  id: string
  /** The input's accessible name. */
  label: string
  value: string
  /** How the value looks while not editing. Default 'span'. */
  displayAs?: 'h3' | 'span'
  type?: 'text' | 'number'
  maxLength?: number
  /** Returns an error message, or null when the value is fine. */
  validate: (value: string) => string | null
  /** Rejects with an Error to show its message and keep the input open. */
  onSave: (value: string) => Promise<void>
  /** Shown while the value is empty. */
  emptyText?: string
  disabled?: boolean
}

/** Text that turns into an input when clicked. Enter or blur saves, Escape cancels. */
export default function EditableText({
  id,
  label,
  value,
  displayAs = 'span',
  type = 'text',
  maxLength,
  validate,
  onSave,
  emptyText = 'None',
  disabled,
}: EditableTextProps) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const errorId = useId()
  const finishing = useRef(false)

  useEffect(() => {
    if (editing) inputRef.current?.focus()
  }, [editing])

  // Show another issue's value after the panel switches issues.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset when the value changes underneath
    if (!editing) setDraft(value)
  }, [value, editing])

  function start() {
    if (disabled) return
    setDraft(value)
    setError(null)
    finishing.current = false
    setEditing(true)
  }

  function cancel() {
    finishing.current = true
    setDraft(value)
    setError(null)
    setEditing(false)
  }

  async function commit() {
    if (finishing.current || saving) return
    const next = draft.trim()
    const problem = validate(next)
    if (problem) {
      setError(problem)
      return
    }
    if (next === value) {
      cancel()
      return
    }
    setSaving(true)
    try {
      await onSave(next)
      finishing.current = true
      setError(null)
      setEditing(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save')
    } finally {
      setSaving(false)
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault()
      void commit()
    } else if (e.key === 'Escape') {
      e.stopPropagation() // keep the panel open
      cancel()
    }
  }

  const Display = displayAs
  const shown = value === '' ? emptyText : value

  return (
    <div className={`editable-text editable-text--${displayAs}`}>
      {editing ? (
        <input
          ref={inputRef}
          id={id}
          className="form-control editable-text__input"
          aria-label={label}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          type={type}
          {...(type === 'number' ? { min: 0, step: 1, inputMode: 'numeric' as const } : {})}
          maxLength={maxLength}
          value={draft}
          disabled={saving}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={() => void commit()}
        />
      ) : (
        <Display className="editable-text__display">
          <button
            id={id}
            type="button"
            className={`editable-text__button${value === '' ? ' is-empty' : ''}`}
            aria-label={`Edit ${label.toLowerCase()}: ${shown}`}
            disabled={disabled}
            onClick={start}
          >
            {shown}
          </button>
        </Display>
      )}
      {error && (
        <p id={errorId} className="form-field__error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
