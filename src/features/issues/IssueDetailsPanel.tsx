import { UserCircleIcon } from '@phosphor-icons/react'
import SidePanel from '../../components/SidePanel/SidePanel'
import { ISSUE_STATUS_LABELS, issueKey, type Issue } from '../../../shared/issue.ts'
import './IssueDetailsPanel.scss'

interface IssueDetailsPanelProps {
  open: boolean
  /** Kept while the panel slides closed so its contents don't disappear mid-animation. */
  issue: Issue | null
  onClose: () => void
}

const formatDate = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

/** Read-only details for one issue, docked beside the board. Editing is not built yet. */
export default function IssueDetailsPanel({ open, issue, onClose }: IssueDetailsPanelProps) {
  return (
    <SidePanel open={open} onClose={onClose} title={issue ? issueKey(issue.number) : 'Issue'}>
      {issue && (
        <div className="issue-details">
          <h3 className="issue-details__title">{issue.title}</h3>
          <dl className="issue-details__fields">
            <dt>Status</dt>
            <dd>{ISSUE_STATUS_LABELS[issue.status]}</dd>
            <dt>Assignee</dt>
            <dd className="issue-details__assignee">
              <UserCircleIcon size={18} />
              Unassigned
            </dd>
            <dt>Created</dt>
            <dd>{formatDate(issue.createdAt)}</dd>
            <dt>Updated</dt>
            <dd>{formatDate(issue.updatedAt)}</dd>
          </dl>
          <h4 className="issue-details__label">Description</h4>
          <p className={issue.description ? 'issue-details__text' : 'issue-details__text is-empty'}>
            {issue.description || 'No description'}
          </p>
        </div>
      )}
    </SidePanel>
  )
}
