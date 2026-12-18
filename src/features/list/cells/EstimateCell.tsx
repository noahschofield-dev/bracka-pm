import { useRef, useState } from 'react'
import { ESTIMATE_ERROR, parseEstimate } from '../../issues/issueForm'
import CellDisplay from './CellDisplay'
import CellEditor from './CellEditor'
import { cellKey, useIsEditing } from './cellUtils'
import type { CellProps, IssueCellProps } from './types'

export default function EstimateCell({ row, store }: CellProps) {
  if (row.kind !== 'issue') return null
  return <IssueEstimate row={row} store={store} />
}

function IssueEstimate({ row, store }: IssueCellProps) {
  const editing = useIsEditing(row, store, 'estimate')
  if (!editing) {
    return (
      <span className="list-cell__with-rollup">
        <CellDisplay
          row={row}
          store={store}
          column="estimate"
          valueText={row.estimate === null ? 'none' : String(row.estimate)}
        >
          <span className="list-cell__text">{row.estimate === null ? '–' : row.estimate}</span>
        </CellDisplay>
        {row.estimateRollup !== null && (
          <span className="list-cell__rollup">
            Σ <span className="visually-hidden">child issues total </span>
            {row.estimateRollup}
          </span>
        )}
      </span>
    )
  }
  return <EstimateEditor row={row} store={store} />
}

function EstimateEditor({ row, store }: IssueCellProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [invalid, setInvalid] = useState(false)
  const id = `list-estimate-${row.id}`

  function commit() {
    const { actions } = store.get()
    const parsed = parseEstimate(inputRef.current?.value ?? '')
    if ('error' in parsed) {
      setInvalid(true)
      actions.showError(ESTIMATE_ERROR)
      return
    }
    actions.stopEdit()
    if (parsed.value !== row.estimate) void actions.updateIssue(row.id, { estimate: parsed.value }, 'estimate')
  }

  return (
    <CellEditor
      id={id}
      label={`Estimate of ${row.code}`}
      commitOnEnter
      onCommit={commit}
      onBlurOutside={commit}
      onCancel={() => store.get().actions.stopEdit()}
      returnFocusTo={cellKey(row.id, 'estimate')}
    >
      <input
        ref={inputRef}
        id={id}
        type="number"
        className="form-control list-cell__input"
        min={0}
        max={9999}
        step={1}
        inputMode="numeric"
        defaultValue={row.estimate ?? ''}
        aria-invalid={invalid || undefined}
      />
    </CellEditor>
  )
}
