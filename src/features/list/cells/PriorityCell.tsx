import { ISSUE_PRIORITIES, ISSUE_PRIORITY_LABELS, type IssuePriority } from '../../../../shared/issue.ts'
import PriorityIcon from '../../issues/PriorityIcon'
import { OptionSelect } from '../../issues/fields'
import CellDisplay from './CellDisplay'
import CellEditor from './CellEditor'
import { cellKey, focusCell, useIsEditing } from './cellUtils'
import type { CellProps, IssueCellProps } from './types'

const OPTIONS = ISSUE_PRIORITIES.map((value) => ({
  value,
  label: ISSUE_PRIORITY_LABELS[value],
  icon: <PriorityIcon priority={value} />,
}))

export default function PriorityCell({ row, store }: CellProps) {
  if (row.kind !== 'issue') return null
  return <IssuePriorityCell row={row} store={store} />
}

function IssuePriorityCell({ row, store }: IssueCellProps) {
  const editing = useIsEditing(row, store, 'priority')
  if (!editing) {
    const label = ISSUE_PRIORITY_LABELS[row.priority]
    return (
      <CellDisplay row={row} store={store} column="priority" valueText={label}>
        <PriorityIcon priority={row.priority} />
        <span className="list-cell__text">{label}</span>
      </CellDisplay>
    )
  }
  const id = `list-priority-${row.id}`
  function choose(priority: IssuePriority) {
    const { actions } = store.get()
    actions.stopEdit()
    focusCell(cellKey(row.id, 'priority'))
    if (priority !== row.priority) void actions.updateIssue(row.id, { priority }, 'priority')
  }
  return (
    <CellEditor id={id} label={`Priority of ${row.code}`} onCancel={() => store.get().actions.stopEdit()} returnFocusTo={cellKey(row.id, 'priority')}>
      <OptionSelect id={id} options={OPTIONS} value={row.priority} onChange={choose} />
    </CellEditor>
  )
}
