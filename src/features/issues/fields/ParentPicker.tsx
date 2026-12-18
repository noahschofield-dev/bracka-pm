import { useEffect, useMemo, useRef } from 'react'
import { ComboBoxComponent, type FilteringEventArgs } from '@syncfusion/ej2-react-dropdowns'
import '@syncfusion/ej2-material3-theme/styles/combo-box/index.css'
import { issueKey } from '../../../../shared/issue.ts'
import IssueTypeIcon from '../../hierarchy/IssueTypeIcon'
import { filterParentOptions, type ParentOption } from '../issueForm'
import { nameFromLabel, useEscapeGuard } from './escapeGuard'
import './fields.scss'

export interface ParentPickerProps {
  id: string
  options: ParentOption[]
  value: string | null
  onChange: (id: string | null) => void
  disabled?: boolean
}

interface ParentItem extends ParentOption {
  text: string
}

const toItem = (o: ParentOption): ParentItem => ({ ...o, text: `${issueKey(o.number)} ${o.title}` })

/** Searchable parent picker. Matches the key or the title. */
export default function ParentPicker({ id, options, value, onChange, disabled }: ParentPickerProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const guard = useEscapeGuard()
  const initial = useMemo(() => {
    const shown = filterParentOptions(options, '')
    const selected = value ? options.find((o) => o.id === value) : undefined
    if (selected && !shown.some((o) => o.id === selected.id)) shown.push(selected)
    return shown.map(toItem)
  }, [options, value])
  useEffect(() => nameFromLabel(rootRef.current, id))

  function onFiltering(e: FilteringEventArgs) {
    e.preventDefaultAction = true
    e.updateData(filterParentOptions(options, e.text).map(toItem) as unknown as { [key: string]: object }[])
  }

  return (
    <div ref={rootRef} className="issue-field" {...guard}>
      <ComboBoxComponent
        id={id}
        cssClass="issue-field"
        dataSource={initial as unknown as { [key: string]: object }[]}
        fields={{ text: 'text', value: 'id' }}
        value={value}
        placeholder="None"
        allowCustom={false}
        allowFiltering
        showClearButton
        enabled={!disabled}
        popupHeight="260px"
        noRecordsTemplate="No matching issues"
        filtering={onFiltering}
        itemTemplate={(item: ParentItem) => (
          <span className="issue-field__option">
            <IssueTypeIcon icon={item.typeIcon} color={item.typeColor} label={item.typeName} />
            <span className="issue-field__key">{issueKey(item.number)}</span>
            <span className="issue-field__title">{item.title}</span>
          </span>
        )}
        change={(e) => {
          if (e.isInteracted) onChange(typeof e.value === 'string' ? e.value : null)
        }}
        created={() => nameFromLabel(rootRef.current, id)}
      />
    </div>
  )
}
