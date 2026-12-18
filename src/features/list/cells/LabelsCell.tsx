import { LabelsInput } from '../../issues/fields'
import { useListStore } from '../listStore'
import CellDisplay from './CellDisplay'
import CellEditor from './CellEditor'
import { cellKey, focusCell, useIsEditing } from './cellUtils'
import type { CellProps, IssueCellProps } from './types'

/** Trimmed, whitespace collapsed, empties dropped, duplicates (any case) removed. */
function cleanLabels(names: string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of names) {
    const name = raw.trim().replace(/\s+/g, ' ')
    if (name === '' || seen.has(name.toLowerCase())) continue
    seen.add(name.toLowerCase())
    result.push(name)
  }
  return result
}

export default function LabelsCell({ row, store }: CellProps) {
  if (row.kind !== 'issue') return null
  return <IssueLabels row={row} store={store} />
}

function IssueLabels({ row, store }: IssueCellProps) {
  const editing = useIsEditing(row, store, 'labels')
  const suggestions = useListStore(store, (s) => s.labels)
  if (!editing) {
    const text = row.labels.join(', ')
    return (
      <CellDisplay row={row} store={store} column="labels" valueText={text || 'none'} title={text || undefined}>
        <span className="list-cell__text">{text || '–'}</span>
      </CellDisplay>
    )
  }
  const id = `list-labels-${row.id}`
  function change(next: string[]) {
    const { actions } = store.get()
    const labels = cleanLabels(next)
    const before = new Set(row.labels.map((name) => name.toLowerCase()))
    const same = labels.length === before.size && labels.every((name) => before.has(name.toLowerCase()))
    actions.stopEdit()
    focusCell(cellKey(row.id, 'labels'))
    if (!same) void actions.updateIssue(row.id, { labels }, 'labels')
  }
  return (
    <CellEditor id={id} label={`Labels of ${row.code}`} onCancel={() => store.get().actions.stopEdit()} returnFocusTo={cellKey(row.id, 'labels')}>
      <LabelsInput id={id} value={row.labels} suggestions={suggestions} onChange={change} />
    </CellEditor>
  )
}
