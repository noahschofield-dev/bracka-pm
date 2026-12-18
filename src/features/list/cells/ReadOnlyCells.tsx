import { toDateOnly } from '../../../../shared/dates.ts'
import { formatDateOnlyLong } from '../../../lib/dates'
import IssueTypeIcon from '../../hierarchy/IssueTypeIcon'
import type { CellProps } from './types'

export function KeyCell({ row }: CellProps) {
  if (row.kind !== 'issue') return null
  return <span className={row.isContext ? 'list-cell__key is-context' : 'list-cell__key'}>{row.code}</span>
}

export function TypeCell({ row }: CellProps) {
  if (row.kind !== 'issue') return null
  return (
    <span className={row.isContext ? 'list-cell__type is-context' : 'list-cell__type'}>
      {row.typeIcon && row.typeColor && <IssueTypeIcon icon={row.typeIcon} color={row.typeColor} />}
      <span className="list-cell__text">{row.typeName ?? 'Unknown type'}</span>
    </span>
  )
}

/** "3/8" with a bar. Empty for an issue with no children. */
export function ProgressCell({ row }: CellProps) {
  if (row.kind !== 'issue' || !row.progress) return null
  const { done, total } = row.progress
  return (
    <span className="list-cell__progress">
      <span className="list-cell__progress-text">
        {done}/{total}
      </span>
      <span
        className="list-cell__bar"
        role="progressbar"
        aria-label={`Progress of ${row.code}`}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        aria-valuetext={`${done} of ${total} done`}
      >
        <span className="list-cell__bar-fill" style={{ width: `${total === 0 ? 0 : Math.round((done / total) * 100)}%` }} />
      </span>
    </span>
  )
}

/** Created and Updated. */
export function TimestampCell({ row, column }: CellProps & { column: 'createdAt' | 'updatedAt' }) {
  if (row.kind !== 'issue') return null
  const date = new Date(row[column])
  return <span className="list-cell__text">{Number.isNaN(date.getTime()) ? '–' : formatDateOnlyLong(toDateOnly(date))}</span>
}
