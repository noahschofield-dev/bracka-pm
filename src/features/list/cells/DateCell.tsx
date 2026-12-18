import { formatDateOnly } from '../../../lib/dates'
import { DateInput } from '../../issues/fields'
import { dateOrderError } from '../../issues/issueForm'
import type { ListColumnId } from '../listColumns'
import CellDisplay from './CellDisplay'
import CellEditor from './CellEditor'
import { cellKey, focusCell, useIsEditing } from './cellUtils'
import type { CellProps, IssueCellProps } from './types'

type DateColumn = Extract<ListColumnId, 'startDate' | 'dueDate'>

export default function DateCell({ row, store, column }: CellProps & { column: DateColumn }) {
  if (row.kind !== 'issue') return null
  return <IssueDate row={row} store={store} column={column} />
}

function IssueDate({ row, store, column }: IssueCellProps & { column: DateColumn }) {
  const editing = useIsEditing(row, store, column)
  const value = row[column]
  const overdue = column === 'dueDate' && row.overdue
  const word = column === 'startDate' ? 'Start date' : 'Due date'
  if (!editing) {
    const text = value ? formatDateOnly(value) : '–'
    return (
      <CellDisplay row={row} store={store} column={column} valueText={value ? text : 'none'} className={overdue ? 'is-overdue' : undefined}>
        <span className="list-cell__text" aria-hidden={value ? undefined : true}>
          {text}
        </span>
        {overdue && <span className="visually-hidden">, overdue</span>}
      </CellDisplay>
    )
  }
  const id = `list-${column}-${row.id}`
  function choose(next: string | null) {
    const { actions, issuesById } = store.get()
    actions.stopEdit()
    focusCell(cellKey(row.id, column))
    if (next === value) return
    const current = issuesById.get(row.id)
    const start = column === 'startDate' ? next : (current?.startDate ?? row.startDate)
    const due = column === 'dueDate' ? next : (current?.dueDate ?? row.dueDate)
    const error = dateOrderError(start, due)
    if (error) {
      actions.showError(error)
      return
    }
    void actions.updateIssue(row.id, column === 'startDate' ? { startDate: next } : { dueDate: next }, column)
  }
  return (
    <CellEditor id={id} label={`${word} of ${row.code}`} onCancel={() => store.get().actions.stopEdit()} returnFocusTo={cellKey(row.id, column)}>
      <DateInput id={id} value={value} onChange={choose} min={column === 'dueDate' ? row.startDate : null} />
    </CellEditor>
  )
}
