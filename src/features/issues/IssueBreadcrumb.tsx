import { findType, type Hierarchy } from '../../../shared/hierarchy.ts'
import { issueKey, type Issue } from '../../../shared/issue.ts'
import IssueTypeIcon from '../hierarchy/IssueTypeIcon'

interface IssueBreadcrumbProps {
  /** Root first. */
  ancestors: Issue[]
  hierarchy: Hierarchy | null
  onOpenIssue: (id: string) => void
}

/** The chain of parents above an issue. Renders nothing for an issue without a parent. */
export default function IssueBreadcrumb({ ancestors, hierarchy, onOpenIssue }: IssueBreadcrumbProps) {
  if (ancestors.length === 0) return null
  return (
    <nav aria-label="Parent issues" className="issue-breadcrumb">
      <ol>
        {ancestors.map((ancestor) => {
          const type = hierarchy ? findType(hierarchy, ancestor.typeId)?.type : undefined
          return (
            <li key={ancestor.id}>
              <button type="button" title={ancestor.title} onClick={() => onOpenIssue(ancestor.id)}>
                {type && <IssueTypeIcon icon={type.icon} color={type.color} />}
                {issueKey(ancestor.number)}
              </button>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
