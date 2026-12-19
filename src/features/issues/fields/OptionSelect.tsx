import type { ReactNode } from 'react'
import Select from '../../../components/Select/Select'

export interface OptionSelectProps<T extends string> {
  id: string
  options: { value: T; label: string; icon?: ReactNode }[]
  value: T
  onChange: (value: T) => void
  disabled?: boolean
}

/** A short list of fixed choices (status, priority). */
export default function OptionSelect<T extends string>({ value, onChange, ...rest }: OptionSelectProps<T>) {
  return <Select {...rest} selected={[value]} onPick={onChange} />
}
