import { useMemo } from 'react'
import StatusBadge, { StatusDot } from '../../workflows/StatusBadge'
import { allowedStatuses } from '../../../../shared/workflow.ts'
import { workflowOfStatus } from '../../workflows/workflows'
import { OptionSelect } from '../../issues/fields'
import { useListStore } from '../listStore'
import CellDisplay from './CellDisplay'
import CellEditor from './CellEditor'
import { cellKey, focusCell, useIsEditing } from './cellUtils'
import type { CellProps, IssueCellProps } from './types'

export default function StatusCell({ row, store }: CellProps) {
  if (row.kind !== 'issue') return null
  return <IssueStatus row={row} store={store} />
}

function IssueStatus({ row, store }: IssueCellProps) {
  const editing = useIsEditing(row, store, 'status')
  const workflows = useListStore(store, (s) => s.workflows)
  const loading = useListStore(store, (s) => s.workflowsLoading ?? false)
  // The choices are the statuses of the row's own workflow (which may not be the open project's) that
  // its transitions allow from the current status, the current status included.
  const options = useMemo(() => {
    const own = workflowOfStatus(workflows, row.statusId)
    return (
      own && allowedStatuses(own, [row.statusId]).map((status) => ({
        value: status.id,
        label: status.name,
        icon: <StatusDot color={status.color} />,
      }))
    ) || null
  }, [workflows, row.statusId])
  if (!editing || !options) {
    return (
      <CellDisplay row={row} store={store} column="status" valueText={row.statusName}
        disabled={!options}
        title={options ? undefined : loading ? 'Loading statuses…' : "Statuses couldn't be loaded"}
      >
        <StatusBadge name={row.statusName} color={row.statusColor} />
      </CellDisplay>
    )
  }
  const id = `list-status-${row.id}`
  function choose(statusId: string) {
    const { actions } = store.get()
    actions.stopEdit()
    focusCell(cellKey(row.id, 'status'))
    if (statusId !== row.statusId) void actions.updateIssue(row.id, { statusId }, 'status')
  }
  return (
    <CellEditor id={id} label={`Status of ${row.code}`} onCancel={() => store.get().actions.stopEdit()} returnFocusTo={cellKey(row.id, 'status')}>
      <OptionSelect id={id} options={options} value={row.statusId} onChange={choose} />
    </CellEditor>
  )
}
