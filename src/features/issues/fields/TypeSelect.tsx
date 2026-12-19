import { useMemo } from 'react'
import type { Hierarchy } from '../../../../shared/hierarchy.ts'
import Select from '../../../components/Select/Select'
import IssueTypeIcon from '../../hierarchy/IssueTypeIcon'

export interface TypeSelectProps {
  id: string
  hierarchy: Hierarchy
  value: string
  onChange: (typeId: string) => void
  /** Limits the choices to these types. */
  typeIds?: string[]
  disabled?: boolean
}

/** Type picker, grouped by level. */
export default function TypeSelect({ id, hierarchy, value, onChange, typeIds, disabled }: TypeSelectProps) {
  const options = useMemo(
    () =>
      hierarchy.levels.flatMap((level) =>
        level.types
          .filter((t) => !typeIds || typeIds.includes(t.id))
          .map((t) => ({
            value: t.id,
            label: t.name,
            group: level.name,
            icon: <IssueTypeIcon icon={t.icon} color={t.color} />,
          })),
      ),
    [hierarchy, typeIds],
  )
  return <Select id={id} options={options} selected={[value]} onPick={onChange} disabled={disabled} />
}
