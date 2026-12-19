import { CaretDoubleLeftIcon, CaretDoubleRightIcon, CaretLeftIcon, CaretRightIcon } from '@phosphor-icons/react'
import { parseDateOnly } from '../../../shared/dates.ts'
import { addMonths, monthWeeks } from './dateMath'

interface CalendarProps {
  /** The grid's id. Each day's id is `<id>-<date>`. */
  id: string
  value: string | null
  /** The highlighted day. Its month is the one shown. */
  active: string
  today: string
  min: string
  max: string
  onActive: (date: string) => void
  onPick: (date: string | null) => void
}

const monthTitle = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' })
const fullDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'full' })
const weekdayShort = new Intl.DateTimeFormat(undefined, { weekday: 'short' })
const weekdayLong = new Intl.DateTimeFormat(undefined, { weekday: 'long' })

/** The month view in DatePicker's popover. The text box keeps focus and handles the keyboard. */
export default function Calendar({ id, value, active, today, min, max, onActive, onPick }: CalendarProps) {
  const weeks = monthWeeks(active)
  const month = active.slice(0, 7)
  const atStart = month <= min.slice(0, 7)
  const atEnd = month >= max.slice(0, 7)

  const step = (label: string, months: number, Icon: typeof CaretLeftIcon) => (
    <button
      type="button"
      tabIndex={-1}
      className="calendar__step"
      aria-label={label}
      disabled={months < 0 ? atStart : atEnd}
      onClick={() => onActive(addMonths(active, months))}
    >
      <Icon size={14} weight="bold" aria-hidden="true" />
    </button>
  )

  return (
    <div className="calendar">
      <div className="calendar__header">
        {step('Previous year', -12, CaretDoubleLeftIcon)}
        {step('Previous month', -1, CaretLeftIcon)}
        <span className="calendar__title" aria-live="polite">
          {monthTitle.format(parseDateOnly(active))}
        </span>
        {step('Next month', 1, CaretRightIcon)}
        {step('Next year', 12, CaretDoubleRightIcon)}
      </div>
      <table id={id} role="grid" className="calendar__grid" aria-label="Calendar">
        <thead>
          <tr>
            {weeks[0].map((date) => (
              <th key={date} scope="col" abbr={weekdayLong.format(parseDateOnly(date))}>
                {weekdayShort.format(parseDateOnly(date)).slice(0, 2)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week) => (
            <tr key={week[0]}>
              {week.map((date) => {
                const disabled = date < min || date > max
                const classes = [
                  'calendar__day',
                  date === active && 'is-active',
                  date === value && 'is-selected',
                  date === today && 'is-today',
                  date.slice(0, 7) !== month && 'is-outside',
                ]
                return (
                  <td
                    key={date}
                    id={`${id}-${date}`}
                    role="gridcell"
                    aria-label={fullDate.format(parseDateOnly(date))}
                    aria-selected={date === value}
                    aria-disabled={disabled || undefined}
                    aria-current={date === today ? 'date' : undefined}
                    className={classes.filter(Boolean).join(' ')}
                    onClick={() => {
                      if (!disabled) onPick(date)
                    }}
                  >
                    {Number(date.slice(8))}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="calendar__footer">
        <button type="button" tabIndex={-1} className="calendar__action" disabled={today < min} onClick={() => onPick(today)}>
          Today
        </button>
        {value && (
          <button type="button" tabIndex={-1} className="calendar__action" onClick={() => onPick(null)}>
            Clear
          </button>
        )}
      </div>
    </div>
  )
}
