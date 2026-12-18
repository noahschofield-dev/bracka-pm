import { useState } from 'react'
import PageButton from '../../components/Buttons/PageButton'
import type { HierarchyConflicts } from '../../../shared/hierarchy.ts'
import { issueKey } from '../../../shared/issue.ts'
import './ConflictAlert.scss'

interface ConflictAlertProps {
  message: string
  conflicts?: HierarchyConflicts
  onDismiss: () => void
}

/** A refused hierarchy change: the message, and a "Show me" list of the issues in the way. */
export default function ConflictAlert({ message, conflicts, onDismiss }: ConflictAlertProps) {
  const [open, setOpen] = useState(false)
  const hidden = conflicts ? conflicts.count - conflicts.issues.length : 0

  return (
    <div className="conflict-alert" role="alert">
      <p className="conflict-alert__message">{message}</p>
      <div className="conflict-alert__actions">
        {conflicts && conflicts.count > 0 && (
          <PageButton
            variant="secondary"
            title={`Show me (${conflicts.count})`}
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
          />
        )}
        <PageButton variant="tertiary" title="Dismiss" onClick={onDismiss} />
      </div>
      {open && conflicts && (
        <ul className="conflict-alert__list" aria-label="Affected issues">
          {conflicts.issues.map((issue) => (
            <li key={issue.id}>
              {issueKey(issue.number)} {issue.title}
            </li>
          ))}
          {hidden > 0 && <li className="conflict-alert__more">and {hidden} more</li>}
        </ul>
      )}
    </div>
  )
}
