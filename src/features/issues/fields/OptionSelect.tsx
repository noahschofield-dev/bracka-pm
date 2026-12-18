import { useEffect, useRef, type ReactNode } from 'react'
import { DropDownListComponent } from '@syncfusion/ej2-react-dropdowns'
import '@syncfusion/ej2-material3-theme/styles/drop-down-list/index.css'
import { nameFromLabel, useEscapeGuard } from './escapeGuard'
import './fields.scss'

export interface OptionSelectProps<T extends string> {
  id: string
  options: { value: T; label: string; icon?: ReactNode }[]
  value: T
  onChange: (value: T) => void
  disabled?: boolean
}

/** A short list of fixed choices (status, priority). */
export default function OptionSelect<T extends string>({ id, options, value, onChange, disabled }: OptionSelectProps<T>) {
  const rootRef = useRef<HTMLDivElement>(null)
  const guard = useEscapeGuard()
  useEffect(() => nameFromLabel(rootRef.current, id))
  const byValue = new Map(options.map((o) => [o.value, o]))
  const template = (item: { value: T }) => {
    const option = byValue.get(item.value)
    return (
      <span className="issue-field__option">
        {option?.icon}
        {option?.label}
      </span>
    )
  }

  return (
    <div ref={rootRef} className="issue-field" {...guard}>
      <DropDownListComponent
        id={id}
        cssClass="issue-field"
        dataSource={options.map((o) => ({ value: o.value, label: o.label })) as unknown as { [key: string]: object }[]}
        fields={{ text: 'label', value: 'value' }}
        value={value}
        itemTemplate={template}
        valueTemplate={template}
        enabled={!disabled}
        change={(e) => {
          if (e.isInteracted && typeof e.value === 'string') onChange(e.value as T)
        }}
        created={() => nameFromLabel(rootRef.current, id)}
      />
    </div>
  )
}
