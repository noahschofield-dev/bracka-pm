import { PlusIcon } from '@phosphor-icons/react'
import PageButton from '../../components/Buttons/PageButton'
import { findType, typesOnLevelBelow, type Hierarchy } from '../../../shared/hierarchy.ts'
import { ISSUE_STATUS_LABELS, type Issue, type IssueRollup } from '../../../shared/issue.ts'
import IssueTypeIcon from '../hierarchy/IssueTypeIcon'
import { childrenOf } from './issueForm'

interface ChildIssuesProps {
  issue: Issue
  issues: Issue[]
  hierarchy: Hierarchy | null
  rollup: IssueRollup | null
  onOpenIssue: (id: string) => void
  onAddChild: (parentId: string) => void
  /** Hides "Add child issue" (an archived project is read-only). */
  readOnly?: boolean
}

/** Direct children with roll-up progress, and the "Add child issue" button. */
export default function ChildIssues({ issue, issues, hierarchy, rollup, onOpenIssue, onAddChild, readOnly = false }: ChildIssuesProps) {
  const children = childrenOf(issues, issue.id)
  const canAdd = !readOnly && hierarchy !== null && typesOnLevelBelow(hierarchy, issue.typeId).length > 0
  const progress = rollup ? `${rollup.done} of ${rollup.total} done` : null

  return (
    <section className="issue-details__section" aria-labelledby="issue-details-children-heading">
      <h4 id="issue-details-children-heading" className="issue-details__label">Child issues</h4>
      {rollup && progress && (
        <div className="issue-progress">
          <p className="issue-progress__text">{progress}</p>
          <div
            className="issue-progress__bar"
            role="progressbar"
            aria-label="Progress"
            aria-valuemin={0}
            aria-valuemax={rollup.total}
            aria-valuenow={rollup.done}
            aria-valuetext={progress}
          >
            <div
              className="issue-progress__fill"
              style={{ width: `${rollup.total === 0 ? 0 : (rollup.done / rollup.total) * 100}%` }}
            />
          </div>
          {rollup.estimate !== null && <p className="issue-progress__text">Estimate: {rollup.estimate}</p>}
        </div>
      )}
      {children.length === 0 ? (
        <p className="issue-details__text is-empty">No child issues yet.</p>
      ) : (
        <ul className="issue-children">
          {children.map((child) => {
            const type = hierarchy ? findType(hierarchy, child.typeId)?.type : undefined
            return (
              <li key={child.id} className="issue-children__row">
                {type && <IssueTypeIcon icon={type.icon} color={type.color} label={type.name} />}
                <button type="button" className="issue-children__key" onClick={() => onOpenIssue(child.id)}>
                  {child.key}
                </button>
                <span className="issue-children__title">{child.title}</span>
                <span className="issue-children__status">{ISSUE_STATUS_LABELS[child.status]}</span>
              </li>
            )
          })}
        </ul>
      )}
      {canAdd && (
        <PageButton
          title="Add child issue"
          variant="secondary"
          icon={<PlusIcon size={14} weight="bold" />}
          onClick={() => onAddChild(issue.id)}
        />
      )}
    </section>
  )
}
