import { useEffect, useRef } from 'react'
import { DatePickerComponent } from '@syncfusion/ej2-react-calendars'
import '@syncfusion/ej2-material3-theme/styles/datepicker/index.css'
import { parseDateOnly, toDateOnly } from '../../../../shared/dates.ts'
import { nameFromLabel, useEscapeGuard } from './escapeGuard'
import './fields.scss'

export interface DateInputProps {
  id: string
  /** 'YYYY-MM-DD' or null. */
  value: string | null
  onChange: (value: string | null) => void
  min?: string | null
  disabled?: boolean
}

const EARLIEST = new Date(1900, 0, 1)

/** Date-only picker. Converts with the local-date helpers, so the day never shifts with the time zone. */
export default function DateInput({ id, value, onChange, min, disabled }: DateInputProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const guard = useEscapeGuard()
  useEffect(() => nameFromLabel(rootRef.current, id))

  return (
    <div ref={rootRef} className="issue-field" {...guard}>
      <DatePickerComponent
        id={id}
        cssClass="issue-field"
        // null clears the picker; the typings only list undefined.
        value={(value ? parseDateOnly(value) : null) as Date | undefined}
        min={min ? parseDateOnly(min) : EARLIEST}
        format="d MMM yyyy"
        placeholder="Select a date"
        showClearButton
        enabled={!disabled}
        change={(e) => {
          if (e.isInteracted) onChange(e.value ? toDateOnly(e.value) : null)
        }}
        created={() => nameFromLabel(rootRef.current, id)}
      />
    </div>
  )
}
