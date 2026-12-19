import { PlusIcon } from '@phosphor-icons/react'
import PageButton from '../../components/Buttons/PageButton'
import { canHaveChild, findType, maxDepthOf, type Hierarchy } from '../../../shared/hierarchy.ts'
import type { Issue, IssueRollup } from '../../../shared/issue.ts'
import type { Workflow } from '../../../shared/workflow.ts'
import StatusBadge from '../workflows/StatusBadge'
import { statusView } from '../workflows/workflows'
import IssueTypeIcon from '../hierarchy/IssueTypeIcon'
import { issueDepths } from './issueDepth'
import { childrenOf } from './issueForm'

interface ChildIssuesProps {
  issue: Issue
  issues: Issue[]
  hierarchy: Hierarchy | null
  /** Every workflow, for the status of each child. Null while loading or when they couldn't be loaded. */
  workflows: Workflow[] | null
  rollup: IssueRollup | null
  onOpenIssue: (id: string) => void
  onAddChild: (parentId: string) => void
  /** Hides "Add child issue" (an archived project is read-only). */
  readOnly?: boolean
}

/** Direct children with roll-up progress, and the "Add child issue" button. */
export default function ChildIssues({ issue, issues, hierarchy, workflows, rollup, onOpenIssue, onAddChild, readOnly = false }: ChildIssuesProps) {
  const children = childrenOf(issues, issue.id)
  // The depth only matters with a max depth, so it's only worked out then.
  const depth = hierarchy && maxDepthOf(hierarchy) !== null ? (issueDepths(issues).get(issue.id) ?? 0) : 0
  const canAdd = !readOnly && hierarchy !== null && canHaveChild(hierarchy, issue.typeId, depth)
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
            const status = statusView(workflows, child)
            return (
              <li key={child.id} className="issue-children__row">
                {type && <IssueTypeIcon icon={type.icon} color={type.color} label={type.name} />}
                <button type="button" className="issue-children__key" onClick={() => onOpenIssue(child.id)}>
                  {child.key}
                </button>
                <span className="issue-children__title">{child.title}</span>
                <span className="issue-children__status">
                  <StatusBadge name={status.name} color={status.color} />
                </span>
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
