import { useEffect, useMemo, useRef } from 'react'
import { ComboBoxComponent } from '@syncfusion/ej2-react-dropdowns'
import '@syncfusion/ej2-material3-theme/styles/combo-box/index.css'
import type { UserSummary } from '../../../../shared/user.ts'
import { nameFromLabel, useEscapeGuard } from './escapeGuard'
import './fields.scss'

export interface UserPickerProps {
  id: string
  users: UserSummary[]
  value: string | null
  onChange: (id: string | null) => void
  allowClear: boolean
  placeholder: string
  disabled?: boolean
}

/** Searchable user picker (matches name or email). */
export default function UserPicker({ id, users, value, onChange, allowClear, placeholder, disabled }: UserPickerProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const guard = useEscapeGuard()
  const items = useMemo(() => {
    const list = users.map((u) => ({ id: u.id, text: `${u.name} ${u.email}`, name: u.name, email: u.email }))
    // A user that isn't in the list (deleted, or the list failed to load) still needs a name.
    if (value && !users.some((u) => u.id === value)) list.push({ id: value, text: 'Unknown user', name: 'Unknown user', email: '' })
    return list
  }, [users, value])
  useEffect(() => nameFromLabel(rootRef.current, id))

  return (
    <div ref={rootRef} className="issue-field" {...guard}>
      <ComboBoxComponent
        id={id}
        cssClass="issue-field"
        dataSource={items as unknown as { [key: string]: object }[]}
        fields={{ text: 'text', value: 'id' }}
        value={value}
        placeholder={placeholder}
        allowCustom={false}
        allowFiltering
        filterType="Contains"
        showClearButton={allowClear}
        enabled={!disabled}
        popupHeight="260px"
        noRecordsTemplate="No matching people"
        itemTemplate={(item: { name: string; email: string }) => (
          <span className="issue-field__option">
            <span className="issue-field__title">{item.name}</span>
            {item.email && <span className="issue-field__muted">{item.email}</span>}
          </span>
        )}
        valueTemplate={(item: { name: string }) => <span>{item.name}</span>}
        change={(e) => {
          if (!e.isInteracted) return
          if (typeof e.value === 'string') onChange(e.value)
          else if (allowClear) onChange(null)
        }}
        created={() => nameFromLabel(rootRef.current, id)}
      />
    </div>
  )
}
