import { ISSUE_STATUSES, ISSUE_STATUS_LABELS, type IssueStatus } from '../../../../shared/issue.ts'
import { OptionSelect } from '../../issues/fields'
import CellDisplay from './CellDisplay'
import CellEditor from './CellEditor'
import { cellKey, focusCell, useIsEditing } from './cellUtils'
import type { CellProps, IssueCellProps } from './types'

const OPTIONS = ISSUE_STATUSES.map((value) => ({ value, label: ISSUE_STATUS_LABELS[value] }))

export default function StatusCell({ row, store }: CellProps) {
  if (row.kind !== 'issue') return null
  return <IssueStatus row={row} store={store} />
}

function IssueStatus({ row, store }: IssueCellProps) {
  const editing = useIsEditing(row, store, 'status')
  if (!editing) {
    const label = ISSUE_STATUS_LABELS[row.status]
    return (
      <CellDisplay row={row} store={store} column="status" valueText={label}>
        <span className="list-cell__text">{label}</span>
      </CellDisplay>
    )
  }
  const id = `list-status-${row.id}`
  function choose(status: IssueStatus) {
    const { actions } = store.get()
    actions.stopEdit()
    focusCell(cellKey(row.id, 'status'))
    if (status !== row.status) void actions.updateIssue(row.id, { status }, 'status')
  }
  return (
    <CellEditor id={id} label={`Status of ${row.code}`} onCancel={() => store.get().actions.stopEdit()} returnFocusTo={cellKey(row.id, 'status')}>
      <OptionSelect id={id} options={OPTIONS} value={row.status} onChange={choose} />
    </CellEditor>
  )
}
