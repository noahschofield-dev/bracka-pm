import type { ReactNode } from 'react'
import Select from '../../../components/Select/Select'

export interface MultiOptionSelectProps<T extends string> {
  id: string
  options: { value: T; label: string; icon?: ReactNode }[]
  value: T[]
  onChange: (value: T[]) => void
  placeholder: string
  disabled?: boolean
}

/** Pick any number of fixed choices from a checkbox list (the list page's filters). */
export default function MultiOptionSelect<T extends string>({ value, onChange, ...rest }: MultiOptionSelectProps<T>) {
  return (
    <Select
      {...rest}
      multiple
      selected={value}
      onPick={(picked) => onChange(value.includes(picked) ? value.filter((v) => v !== picked) : [...value, picked])}
    />
  )
}
