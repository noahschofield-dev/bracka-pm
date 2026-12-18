import { useEffect, useRef } from 'react'
import { PlusIcon } from '@phosphor-icons/react'
import type { ListAddRow } from '../listRows'
import { useListStore, type ListStore } from '../listStore'
import CellEditor from './CellEditor'

export default function QuickAddCell({ row, store }: { row: ListAddRow; store: ListStore }) {
  const quickAdd = useListStore(store, (s) => (s.quickAdd?.rowId === row.id ? s.quickAdd : null))
  if (!quickAdd) {
    return (
      <button
        type="button"
        className="list-cell__add"
        data-cell-activate
        aria-label={row.parentCode ? `Add issue under ${row.parentCode}` : 'Add top-level issue'}
        onClick={() => store.get().actions.openQuickAdd(row.id)}
      >
        <PlusIcon size={14} weight="bold" aria-hidden="true" />
        <span>Add issue</span>
      </button>
    )
  }
  return <QuickAddInput row={row} store={store} text={quickAdd.text} saving={quickAdd.saving} />
}

function QuickAddInput({
  row,
  store,
  text,
  saving,
}: {
  row: ListAddRow
  store: ListStore
  text: string
  saving: boolean
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const id = `list-quick-add-${row.id}`

  // After a save the input is enabled again: put the cursor back so the next issue can be typed.
  useEffect(() => {
    if (!saving) inputRef.current?.focus()
  }, [saving])

  return (
    <CellEditor
      id={id}
      label={row.parentCode ? `Summary of the new issue under ${row.parentCode}` : 'Summary of the new top-level issue'}
      commitOnEnter
      onCommit={() => void store.get().actions.submitQuickAdd()}
      onCancel={() => store.get().actions.closeQuickAdd()}
      // Leaving an empty input closes it. Leaving one with text keeps it open.
      onBlurOutside={() => {
        const current = store.get().quickAdd
        if (current && current.rowId === row.id && current.text.trim() === '' && !current.saving) {
          store.get().actions.closeQuickAdd()
        }
      }}
    >
      <input
        ref={inputRef}
        id={id}
        className="form-control list-cell__input"
        maxLength={200}
        placeholder="What needs to be done?"
        value={text}
        disabled={saving}
        onChange={(e) => store.get().actions.setQuickAddText(e.target.value)}
      />
    </CellEditor>
  )
}
