import { useEffect, useRef } from 'react'
import { useListStore, type ListStore } from '../listStore'
import type { CellProps, IssueCellProps } from './types'

export function SelectCell({ row, store }: CellProps) {
  if (row.kind !== 'issue') return null
  return <IssueSelect row={row} store={store} />
}

function IssueSelect({ row, store }: IssueCellProps) {
  const selected = useListStore(store, (s) => s.selectedIds.has(row.id))
  const readOnly = useListStore(store, (s) => s.readOnly)
  return (
    <input
      type="checkbox"
      className="list-cell__select"
      data-cell-activate
      aria-label={`Select ${row.code}`}
      checked={selected}
      disabled={readOnly}
      onChange={() => store.get().actions.toggleSelected(row.id)}
    />
  )
}

/** The header of the select column: select (or clear) every shown matching issue. */
export function SelectAllHeader({ store }: { store: ListStore }) {
  const mode = useListStore(store, (s) => s.selectAll)
  const readOnly = useListStore(store, (s) => s.readOnly)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = mode === 'some'
  }, [mode])
  return (
    <input
      ref={ref}
      type="checkbox"
      className="list-cell__select"
      aria-label="Select all shown issues"
      checked={mode === 'all'}
      disabled={readOnly}
      onChange={() => store.get().actions.toggleSelectAll()}
    />
  )
}
