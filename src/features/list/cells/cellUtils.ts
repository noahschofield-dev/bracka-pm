import type { ListColumnId } from '../listColumns'
import type { ListRow } from '../listRows'
import { useListStore, type ListStore } from '../listStore'

/** The `data-cell-key` of an editable cell: '<rowId>:<column>'. */
export const cellKey = (rowId: string, column: ListColumnId) => `${rowId}:${column}`

/** Moves focus to a cell's display button once it has rendered again (after an editor closes). */
export function focusCell(key: string) {
  requestAnimationFrame(() => {
    document.querySelector<HTMLElement>(`[data-cell-key="${CSS.escape(key)}"]`)?.focus()
  })
}

/** True while this cell's editor is open. */
export function useIsEditing(row: ListRow, store: ListStore, column: ListColumnId): boolean {
  return useListStore(store, (s) => s.editing?.rowId === row.id && s.editing.column === column)
}
