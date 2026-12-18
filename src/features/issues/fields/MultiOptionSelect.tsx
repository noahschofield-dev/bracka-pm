import { useEffect, useRef, type ReactNode } from 'react'
import { CheckBoxSelection, Inject, MultiSelectComponent } from '@syncfusion/ej2-react-dropdowns'
import '@syncfusion/ej2-material3-theme/styles/multi-select/index.css'
import { nameFromLabel, useEscapeGuard } from './escapeGuard'
import './fields.scss'

export interface MultiOptionSelectProps<T extends string> {
  id: string
  options: { value: T; label: string; icon?: ReactNode }[]
  value: T[]
  onChange: (value: T[]) => void
  placeholder: string
  disabled?: boolean
}

/** Pick any number of fixed choices from a checkbox list (the list page's filters). */
export default function MultiOptionSelect<T extends string>({
  id,
  options,
  value,
  onChange,
  placeholder,
  disabled,
}: MultiOptionSelectProps<T>) {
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
      <MultiSelectComponent
        id={id}
        cssClass="issue-field"
        mode="CheckBox"
        dataSource={options.map((o) => ({ value: o.value, label: o.label })) as unknown as { [key: string]: object }[]}
        fields={{ text: 'label', value: 'value' }}
        value={value}
        placeholder={value.length === 0 ? placeholder : undefined}
        showSelectAll={false}
        showDropDownIcon
        allowFiltering={false}
        changeOnBlur={false}
        enabled={!disabled}
        popupHeight="260px"
        itemTemplate={template}
        change={(e) => {
          if (e.isInteracted === false) return
          onChange(((e.value as string[] | null) ?? []) as T[])
        }}
        created={() => nameFromLabel(rootRef.current, id)}
      >
        <Inject services={[CheckBoxSelection]} />
      </MultiSelectComponent>
    </div>
  )
}
