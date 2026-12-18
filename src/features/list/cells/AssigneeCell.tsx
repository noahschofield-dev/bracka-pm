import UserAvatar from '../../../components/UserAvatar/UserAvatar'
import { UserPicker } from '../../issues/fields'
import CellDisplay from './CellDisplay'
import CellEditor from './CellEditor'
import { cellKey, focusCell, useIsEditing } from './cellUtils'
import { useListStore } from '../listStore'
import type { CellProps, IssueCellProps } from './types'

export default function AssigneeCell({ row, store }: CellProps) {
  if (row.kind !== 'issue') return null
  return <IssueAssignee row={row} store={store} />
}

function IssueAssignee({ row, store }: IssueCellProps) {
  const editing = useIsEditing(row, store, 'assignee')
  const users = useListStore(store, (s) => s.users)
  if (!editing) {
    const user = row.assigneeId === null ? null : users?.find((u) => u.id === row.assigneeId)
    return (
      <CellDisplay
        row={row}
        store={store}
        column="assignee"
        valueText={row.assigneeName}
        disabled={users === null}
        title={users === null ? "People couldn't be loaded" : row.assigneeName}
      >
        {row.assigneeId !== null && (
          <UserAvatar
            name={user?.name ?? ''}
            email={user?.email ?? ''}
            label={`Assignee: ${row.assigneeName}`}
            size={20}
            text={user ? undefined : '?'}
          />
        )}
        <span className={row.assigneeId === null ? 'list-cell__text list-cell__muted' : 'list-cell__text'}>
          {row.assigneeName}
        </span>
      </CellDisplay>
    )
  }
  const id = `list-assignee-${row.id}`
  function choose(assigneeId: string | null) {
    const { actions } = store.get()
    actions.stopEdit()
    focusCell(cellKey(row.id, 'assignee'))
    if (assigneeId !== row.assigneeId) void actions.updateIssue(row.id, { assigneeId }, 'assignee')
  }
  return (
    <CellEditor id={id} label={`Assignee of ${row.code}`} onCancel={() => store.get().actions.stopEdit()} returnFocusTo={cellKey(row.id, 'assignee')}>
      <UserPicker id={id} users={users ?? []} value={row.assigneeId} onChange={choose} allowClear placeholder="Unassigned" />
    </CellEditor>
  )
}
