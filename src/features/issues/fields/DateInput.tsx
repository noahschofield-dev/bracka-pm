import DatePicker from '../../../components/DatePicker/DatePicker'

export interface DateInputProps {
  id: string
  /** 'YYYY-MM-DD' or null. */
  value: string | null
  onChange: (value: string | null) => void
  min?: string | null
  disabled?: boolean
}

/** Date-only picker (start and due dates). */
export default function DateInput(props: DateInputProps) {
  return <DatePicker {...props} />
}
