import { useEffect, useMemo, useRef } from 'react'
import { DropDownListComponent } from '@syncfusion/ej2-react-dropdowns'
import '@syncfusion/ej2-material3-theme/styles/drop-down-list/index.css'
import type { Hierarchy } from '../../../../shared/hierarchy.ts'
import IssueTypeIcon from '../../hierarchy/IssueTypeIcon'
import { nameFromLabel, useEscapeGuard } from './escapeGuard'
import './fields.scss'

interface TypeItem {
  id: string
  name: string
  level: string
  icon: string
  color: string
}

export interface TypeSelectProps {
  id: string
  hierarchy: Hierarchy
  value: string
  onChange: (typeId: string) => void
  /** Limits the choices to these types. */
  typeIds?: string[]
  disabled?: boolean
}

const template = (item: TypeItem) => (
  <span className="issue-field__option">
    <IssueTypeIcon icon={item.icon} color={item.color} />
    {item.name}
  </span>
)

/** Type picker, grouped by level. */
export default function TypeSelect({ id, hierarchy, value, onChange, typeIds, disabled }: TypeSelectProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const guard = useEscapeGuard()
  const items = useMemo<TypeItem[]>(
    () =>
      hierarchy.levels.flatMap((level) =>
        level.types
          .filter((t) => !typeIds || typeIds.includes(t.id))
          .map((t) => ({ id: t.id, name: t.name, level: level.name, icon: t.icon, color: t.color })),
      ),
    [hierarchy, typeIds],
  )
  useEffect(() => nameFromLabel(rootRef.current, id))

  return (
    <div ref={rootRef} className="issue-field" {...guard}>
      <DropDownListComponent
        id={id}
        cssClass="issue-field"
        dataSource={items as unknown as { [key: string]: object }[]}
        fields={{ text: 'name', value: 'id', groupBy: 'level' }}
        value={value}
        itemTemplate={template}
        valueTemplate={template}
        enabled={!disabled}
        popupHeight="260px"
        change={(e) => {
          if (e.isInteracted && typeof e.value === 'string') onChange(e.value)
        }}
        created={() => nameFromLabel(rootRef.current, id)}
      />
    </div>
  )
}
