import Combobox from '../../../components/Select/Combobox'
import type { PickerOption } from '../../../components/Select/options'
import IssueTypeIcon from '../../hierarchy/IssueTypeIcon'
import { filterParentOptions, type ParentOption } from '../issueForm'

export interface ParentPickerProps {
  id: string
  options: ParentOption[]
  value: string | null
  onChange: (id: string | null) => void
  disabled?: boolean
}

const toOption = (o: ParentOption): PickerOption => ({
  value: o.id,
  prefix: o.key,
  label: o.title,
  icon: <IssueTypeIcon icon={o.typeIcon} color={o.typeColor} label={o.typeName} />,
})

/** Searchable parent picker. Matches the key or the title. */
export default function ParentPicker({ id, options, value, onChange, disabled }: ParentPickerProps) {
  const selected = options.find((o) => o.id === value)

  function search(text: string) {
    const shown = filterParentOptions(options, text)
    // The starting list is capped, but always includes the current parent.
    if (text.trim() === '' && selected && !shown.includes(selected)) shown.push(selected)
    return shown.map(toOption)
  }

  return (
    <Combobox
      id={id}
      selected={selected ? toOption(selected) : null}
      search={search}
      onChange={onChange}
      placeholder="None"
      allowClear
      emptyText="No matching issues"
      disabled={disabled}
    />
  )
}
