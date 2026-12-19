import type { UserSummary } from '../../../../shared/user.ts'
import Combobox from '../../../components/Select/Combobox'
import type { PickerOption } from '../../../components/Select/options'

export interface UserPickerProps {
  id: string
  users: UserSummary[]
  value: string | null
  onChange: (id: string | null) => void
  allowClear: boolean
  placeholder: string
  disabled?: boolean
}

const toOption = (u: UserSummary): PickerOption => ({ value: u.id, label: u.name, detail: u.email })

/** Searchable user picker (matches name or email). */
export default function UserPicker({ users, value, ...rest }: UserPickerProps) {
  const user = users.find((u) => u.id === value)
  // A user that isn't in the list (deleted, or the list failed to load) still needs a name.
  const selected = user ? toOption(user) : value ? { value, label: 'Unknown user' } : null

  function search(text: string) {
    const query = text.trim().toLowerCase()
    return users.filter((u) => `${u.name} ${u.email}`.toLowerCase().includes(query)).map(toOption)
  }

  return <Combobox {...rest} selected={selected} search={search} emptyText="No matching people" />
}
