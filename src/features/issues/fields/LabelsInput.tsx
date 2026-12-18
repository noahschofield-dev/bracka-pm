import { useEffect, useMemo, useRef } from 'react'
import { MultiSelectComponent } from '@syncfusion/ej2-react-dropdowns'
import '@syncfusion/ej2-material3-theme/styles/multi-select/index.css'
import { nameFromLabel, useEscapeGuard } from './escapeGuard'
import './fields.scss'

export interface LabelsInputProps {
  id: string
  value: string[]
  suggestions: string[]
  onChange: (value: string[]) => void
  disabled?: boolean
}

/** Labels as chips. Type a new label and press Enter, or pick an existing one. */
export default function LabelsInput({ id, value, suggestions, onChange, disabled }: LabelsInputProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const guard = useEscapeGuard()
  const options = useMemo(() => {
    const seen = new Set<string>()
    return [...suggestions, ...value].filter((name) => {
      const key = name.toLowerCase()
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  }, [suggestions, value])
  useEffect(() => nameFromLabel(rootRef.current, id))

  return (
    <div ref={rootRef} className="issue-field" {...guard}>
      <MultiSelectComponent
        id={id}
        cssClass="issue-field"
        dataSource={options}
        value={value}
        mode="Box"
        allowCustomValue
        allowFiltering
        showDropDownIcon={false}
        placeholder={value.length === 0 ? 'Add labels' : undefined}
        enabled={!disabled}
        popupHeight="220px"
        noRecordsTemplate="Press Enter to add this label"
        change={(e) => {
          if (e.isInteracted === false) return
          onChange(((e.value as string[] | null) ?? []).map(String))
        }}
        created={() => nameFromLabel(rootRef.current, id)}
      />
    </div>
  )
}
