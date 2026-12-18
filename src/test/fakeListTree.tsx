// A plain <table> stand-in for src/features/list/ListTree.tsx (the Syncfusion TreeGrid, which
// doesn't run in jsdom). It renders each row's cells with the REAL cell components, through the
// same { row, store } contract, and hides rows under collapsed parents like the grid does.
//   vi.mock('../features/list/ListTree', async () => await import('../test/fakeListTree'))
// Tests drive drops and expansion with fakeTree (fakeListTreeControls.ts), and read the props the page passed.
import { useEffect, useImperativeHandle, type Ref } from 'react'
import AssigneeCell from '../features/list/cells/AssigneeCell'
import DateCell from '../features/list/cells/DateCell'
import EstimateCell from '../features/list/cells/EstimateCell'
import LabelsCell from '../features/list/cells/LabelsCell'
import PriorityCell from '../features/list/cells/PriorityCell'
import { KeyCell, ProgressCell, TimestampCell, TypeCell } from '../features/list/cells/ReadOnlyCells'
import RowActionsMenu from '../features/list/cells/RowActionsMenu'
import { SelectAllHeader, SelectCell } from '../features/list/cells/SelectCell'
import StatusCell from '../features/list/cells/StatusCell'
import SummaryCell from '../features/list/cells/SummaryCell'
import { LIST_COLUMNS, visibleColumnIds, type ListColumnId } from '../features/list/listColumns'
import type { ListRow } from '../features/list/listRows'
import { fakeTree, setLatestTreeProps } from './fakeListTreeControls'
import type { ListTreeHandle, ListTreeProps } from '../features/list/ListTree'

export type { ListTreeHandle }

function renderCell(id: ListColumnId, row: ListRow, store: ListTreeProps['store']) {
  switch (id) {
    case 'key': return <KeyCell row={row} store={store} />
    case 'type': return <TypeCell row={row} store={store} />
    case 'summary': return <SummaryCell row={row} store={store} />
    case 'status': return <StatusCell row={row} store={store} />
    case 'assignee': return <AssigneeCell row={row} store={store} />
    case 'priority': return <PriorityCell row={row} store={store} />
    case 'startDate': return <DateCell row={row} store={store} column="startDate" />
    case 'dueDate': return <DateCell row={row} store={store} column="dueDate" />
    case 'estimate': return <EstimateCell row={row} store={store} />
    case 'progress': return <ProgressCell row={row} store={store} />
    case 'labels': return <LabelsCell row={row} store={store} />
    case 'createdAt': return <TimestampCell row={row} store={store} column="createdAt" />
    case 'updatedAt': return <TimestampCell row={row} store={store} column="updatedAt" />
  }
}

export default function FakeListTree(props: ListTreeProps & { ref?: Ref<ListTreeHandle> }) {
  useEffect(() => setLatestTreeProps(props))
  const { rows, columns, store, ref } = props

  useImperativeHandle(ref, () => ({
    expandAll: () => {
      fakeTree.expandAllCalls += 1
    },
    collapseAll: () => {
      fakeTree.collapseAllCalls += 1
    },
    focusRowAction: (id) => {
      // Like the real tree: after the next render.
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(id)}"]`)?.focus())
    },
  }))

  // A row shows when every ancestor row is expanded.
  const byId = new Map(rows.map((r) => [r.id, r]))
  const shown = (row: ListRow): boolean => {
    for (let parent = row.treeParentId ? byId.get(row.treeParentId) : undefined; parent; parent = parent.treeParentId ? byId.get(parent.treeParentId) : undefined) {
      if (!parent.expanded) return false
    }
    return true
  }
  const visible = visibleColumnIds(columns)

  return (
    <table aria-label="Issue list">
      <thead>
        <tr>
          <th><SelectAllHeader store={store} /></th>
          {visible.map((id) => (
            <th key={id}>{LIST_COLUMNS[id].header}</th>
          ))}
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>
        {rows.filter(shown).map((row) => (
          <tr key={row.id} data-row={row.id} data-testid={`row-${row.id}`}>
            <td>
              {row.kind === 'issue' && (
                <>
                  <SelectCell row={row} store={store} />
                  {rows.some((r) => r.treeParentId === row.id && r.kind === 'issue') && (
                    <button
                      type="button"
                      aria-expanded={row.expanded}
                      aria-label={`${row.expanded ? 'Collapse' : 'Expand'} ${row.code}`}
                      onClick={() => props.onExpandedChange(row.id, !row.expanded)}
                    />
                  )}
                </>
              )}
            </td>
            {visible.map((id) => (
              <td key={id}>{renderCell(id, row, store)}</td>
            ))}
            <td>{row.kind === 'issue' && <RowActionsMenu row={row} store={store} />}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
