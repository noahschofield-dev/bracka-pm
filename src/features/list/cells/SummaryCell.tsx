import { useRef, useState } from 'react'
import CellDisplay from './CellDisplay'
import CellEditor from './CellEditor'
import QuickAddCell from './QuickAddCell'
import { cellKey, useIsEditing } from './cellUtils'
import type { CellProps, IssueCellProps } from './types'

export default function SummaryCell({ row, store }: CellProps) {
  if (row.kind === 'add') return <QuickAddCell row={row} store={store} />
  return <IssueSummary row={row} store={store} />
}

function IssueSummary({ row, store }: IssueCellProps) {
  const editing = useIsEditing(row, store, 'summary')
  if (!editing) {
    return (
      <CellDisplay row={row} store={store} column="summary" valueText={row.title} title={row.title}>
        <span className="list-cell__text">{row.title}</span>
        {row.isContext && <span className="visually-hidden"> (shown for context)</span>}
      </CellDisplay>
    )
  }
  return <SummaryEditor row={row} store={store} />
}

function SummaryEditor({ row, store }: IssueCellProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [invalid, setInvalid] = useState(false)
  const id = `list-summary-${row.id}`

  function commit() {
    const { actions } = store.get()
    const value = (inputRef.current?.value ?? row.title).trim()
    if (value === '') {
      setInvalid(true)
      actions.showError('Summary is required')
      return
    }
    actions.stopEdit()
    if (value !== row.title) void actions.updateIssue(row.id, { title: value }, 'summary')
  }

  return (
    <CellEditor
      id={id}
      label={`Summary of ${row.code}`}
      commitOnEnter
      onCommit={commit}
      onBlurOutside={commit}
      onCancel={() => store.get().actions.stopEdit()}
      returnFocusTo={cellKey(row.id, 'summary')}
    >
      <input
        ref={inputRef}
        id={id}
        className="form-control list-cell__input"
        maxLength={200}
        defaultValue={row.title}
        aria-invalid={invalid || undefined}
      />
    </CellEditor>
  )
}
