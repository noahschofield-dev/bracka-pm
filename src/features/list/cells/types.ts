import type { ListIssueRow, ListRow } from '../listRows'
import type { ListStore } from '../listStore'

/** What every cell component takes. Cells read shared state from the store, not from context. */
export interface CellProps {
  row: ListRow
  store: ListStore
}

export interface IssueCellProps {
  row: ListIssueRow
  store: ListStore
}
