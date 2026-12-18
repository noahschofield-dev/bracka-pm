import { useEffect, useId, useRef, useState } from 'react'
import { ArrowLeftIcon, ArrowRightIcon, ColumnsIcon } from '@phosphor-icons/react'
import PageButton from '../../components/Buttons/PageButton'
import {
  DEFAULT_COLUMN_STATE,
  LIST_COLUMNS,
  moveColumn,
  setColumnVisible,
  type ListColumnState,
} from './listColumns'

interface ColumnsMenuProps {
  columns: ListColumnState
  onChange: (state: ListColumnState) => void
}

/** A "Columns" button with a small panel: show, hide and reorder columns, or reset them. */
export default function ColumnsMenu({ columns, onChange }: ColumnsMenuProps) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelId = useId()

  // A press outside closes the panel.
  useEffect(() => {
    if (!open) return
    function onPress(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onPress)
    return () => document.removeEventListener('mousedown', onPress)
  }, [open])

  function close() {
    setOpen(false)
    buttonRef.current?.focus()
  }

  const hidden = new Set(columns.hidden)
  return (
    <div
      ref={rootRef}
      className="list-columns"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation()
          close()
        }
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        className="page-button page-button--secondary"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((current) => !current)}
      >
        <ColumnsIcon size={14} aria-hidden="true" />
        <span className="page-button__text">Columns</span>
      </button>
      {open && (
        <div id={panelId} className="list-columns__panel" role="dialog" aria-label="Columns">
          <ul className="list-columns__list">
            {columns.order.map((id) => {
              const def = LIST_COLUMNS[id]
              const canLeft = moveColumn(columns, id, -1) !== columns
              const canRight = moveColumn(columns, id, 1) !== columns
              return (
                <li key={id} className="list-columns__row">
                  <label className="list-columns__label">
                    <input
                      type="checkbox"
                      checked={!hidden.has(id)}
                      disabled={!def.hideable}
                      onChange={(e) => onChange(setColumnVisible(columns, id, e.target.checked))}
                    />
                    {def.header}
                  </label>
                  <button
                    type="button"
                    className="list-columns__move"
                    aria-label={`Move ${def.header} left`}
                    disabled={!canLeft}
                    onClick={() => onChange(moveColumn(columns, id, -1))}
                  >
                    <ArrowLeftIcon size={14} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="list-columns__move"
                    aria-label={`Move ${def.header} right`}
                    disabled={!canRight}
                    onClick={() => onChange(moveColumn(columns, id, 1))}
                  >
                    <ArrowRightIcon size={14} aria-hidden="true" />
                  </button>
                </li>
              )
            })}
          </ul>
          <PageButton title="Reset columns" variant="tertiary" onClick={() => onChange(DEFAULT_COLUMN_STATE)} />
        </div>
      )}
    </div>
  )
}
