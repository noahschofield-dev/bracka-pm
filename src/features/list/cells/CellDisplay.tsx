import type { ReactNode } from 'react'
import { LIST_COLUMNS, type ListColumnId } from '../listColumns'
import type { ListIssueRow } from '../listRows'
import { useListStore, type ListStore } from '../listStore'
import { cellKey } from './cellUtils'

interface CellDisplayProps {
  row: ListIssueRow
  store: ListStore
  column: ListColumnId
  /** The value as text, for the accessible name. */
  valueText: string
  /** Hover text, e.g. the full summary. */
  title?: string
  /** Disabled for a reason other than saving (explained by `title`). */
  disabled?: boolean
  className?: string
  children: ReactNode
}

/** The read mode of an editable cell: a button that opens the editor. */
export default function CellDisplay({
  row,
  store,
  column,
  valueText,
  title,
  disabled,
  className,
  children,
}: CellDisplayProps) {
  const key = cellKey(row.id, column)
  const saving = useListStore(store, (s) => s.savingCells.has(key))
  const readOnly = useListStore(store, (s) => s.readOnly)
  const header = LIST_COLUMNS[column].header.toLowerCase()
  const classes = ['list-cell__display', row.isContext ? 'is-context' : '', className].filter(Boolean).join(' ')
  return (
    <button
      type="button"
      className={classes}
      data-cell-activate
      data-cell-key={key}
      aria-label={`Edit ${header} for ${row.code}, currently ${valueText}`}
      title={title}
      disabled={saving || disabled || readOnly}
      onClick={() => store.get().actions.startEdit(row.id, column)}
    >
      {children}
    </button>
  )
}
