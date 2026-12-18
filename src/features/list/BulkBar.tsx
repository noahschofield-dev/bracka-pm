import { PencilSimpleIcon } from '@phosphor-icons/react'
import PageButton from '../../components/Buttons/PageButton'
import { BULK_ISSUES_MAX } from '../../../shared/issue.ts'

interface BulkBarProps {
  count: number
  onEdit: () => void
  onClear: () => void
}

/** Shown while rows are selected: how many, and the ways to act on them. */
export default function BulkBar({ count, onEdit, onClear }: BulkBarProps) {
  const tooMany = count > BULK_ISSUES_MAX
  return (
    <div className="list-bulk-bar" role="region" aria-label="Bulk actions">
      <span className="list-bulk-bar__count">{count} selected</span>
      <PageButton
        title="Edit issues"
        icon={<PencilSimpleIcon size={14} />}
        onClick={onEdit}
        disabled={tooMany}
      />
      <PageButton title="Clear selection" variant="tertiary" onClick={onClear} />
      {tooMany && <span className="list-bulk-bar__hint">Select at most {BULK_ISSUES_MAX} issues to edit them together.</span>}
    </div>
  )
}
