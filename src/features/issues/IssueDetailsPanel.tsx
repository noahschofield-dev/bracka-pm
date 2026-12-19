import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowElbowLeftUpIcon, ArrowsLeftRightIcon, TreeStructureIcon } from '@phosphor-icons/react'
import PageButton from '../../components/Buttons/PageButton'
import SidePanel from '../../components/SidePanel/SidePanel'
import { depthLabelAt, findType, modeOf, parentTypes, type Hierarchy } from '../../../shared/hierarchy.ts'
import {
  DEFAULT_PRIORITY,
  ISSUE_PRIORITIES,
  ISSUE_PRIORITY_LABELS,
  ISSUE_TITLE_MAX,
  type Issue,
  type IssueRollup,
  type IssueUpdate,
} from '../../../shared/issue.ts'
import type { Project } from '../../../shared/project.ts'
import type { UserSummary } from '../../../shared/user.ts'
import { allowedStatuses, STATUS_CATEGORY_LABELS, type Workflow } from '../../../shared/workflow.ts'
import { StatusDot } from '../workflows/StatusBadge'
import { workflowOfStatus } from '../workflows/workflows'
import ChildIssues from './ChildIssues'
import DescriptionSection from './DescriptionSection'
import EditableText from './EditableText'
import { DateInput, LabelsInput, OptionSelect, ParentPicker, TypeSelect, UserPicker } from './fields'
import IssueBreadcrumb from './IssueBreadcrumb'
import IssueProjects from './IssueProjects'
import { issueDepths } from './issueDepth'
import { ancestorsOf, dateOrderError, parentOptions, parseEstimate } from './issueForm'
import PriorityIcon from './PriorityIcon'
import './IssueDetailsPanel.scss'

/** What the panel needs to show and change the projects an issue is in. */
export interface IssuePlacementProps {
  /** Every project, archived ones included. */
  projects: Project[]
  /** The project whose board is open. */
  currentProject: Project
  onAdd: (id: string, projectId: string) => Promise<unknown>
  onRemove: (id: string, projectId: string) => Promise<unknown>
  onSetSection: (id: string, projectId: string, sectionId: string) => Promise<unknown>
}

interface IssueDetailsPanelProps {
  open: boolean
  /** Kept while the panel slides closed so its contents don't disappear mid-animation. */
  issue: Issue | null
  issues: Issue[]
  hierarchy: Hierarchy | null
  /** Every workflow, to find the statuses of the issue's own workflow. Null while loading or when they couldn't be loaded. */
  workflows: Workflow[] | null
  /** The workflows are still loading (null with no error). */
  workflowsLoading?: boolean
  /** Null when the people couldn't be loaded. */
  users: UserSummary[] | null
  labels: string[]
  currentUser: UserSummary | null
  rollups: Map<string, IssueRollup>
  onClose: () => void
  /** Saves a change. Rejects (with an ApiError for a refusal) when it fails. */
  onUpdate: (id: string, changes: IssueUpdate) => Promise<Issue>
  onOpenIssue: (id: string) => void
  onAddChild: (parentId: string) => void
  /** Opens the "Move to another project" dialog. */
  onMoveToProject?: (id: string) => void
  /** Opens the "Make subtask of…" dialog. Without it the button isn't shown. */
  onMakeSubtask?: (id: string) => void
  /** Promotes the issue one level. Never rejects: the page shows a refusal itself. Without it the button isn't shown. */
  onPromote?: (id: string) => Promise<void>
  /** Disables every control (the open project is archived). */
  readOnly?: boolean
  /** Shows the Projects section. Without it the panel behaves as if issues were in one project only. */
  placement?: IssuePlacementProps
}

const formatDate = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

const priorityOptions = ISSUE_PRIORITIES.map((value) => ({
  value,
  label: ISSUE_PRIORITY_LABELS[value],
  icon: <PriorityIcon priority={value} />,
}))

/** Details for one issue, docked beside the board. Every field is edited in place and saved at once. */
export default function IssueDetailsPanel({
  open,
  issue,
  issues,
  hierarchy,
  workflows,
  workflowsLoading = false,
  users,
  labels,
  currentUser,
  rollups,
  onClose,
  onUpdate,
  onOpenIssue,
  onAddChild,
  onMoveToProject,
  onMakeSubtask,
  onPromote,
  readOnly: openProjectReadOnly = false,
  placement,
}: IssueDetailsPanelProps) {
  const [saving, setSaving] = useState<Record<string, boolean>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const issueId = issue?.id ?? null
  const [promoting, setPromoting] = useState(false)
  const [promotedTick, setPromotedTick] = useState(0)
  const handledTick = useRef(0)
  const makeSubtaskRef = useRef<HTMLButtonElement>(null)

  // After a promote the Promote button disappears when the issue reaches the top level: focus moves
  // to "Make subtask of…" so it isn't lost.
  useEffect(() => {
    if (promotedTick === 0 || handledTick.current === promotedTick || !issue) return
    handledTick.current = promotedTick
    if (!issue.parentId) makeSubtaskRef.current?.focus()
  }, [promotedTick, issue])

  async function promote(id: string) {
    if (!onPromote || promoting) return
    setPromoting(true)
    try {
      await onPromote(id)
      setPromotedTick((tick) => tick + 1)
    } finally {
      setPromoting(false)
    }
  }

  // Errors belong to one issue: clear them when another is opened.
  useEffect(() => {
    setErrors({})
  }, [issueId])

  const ancestors = useMemo(() => (issue ? ancestorsOf(issues, issue.id) : []), [issues, issue])
  const parentChoices = useMemo(
    () => (issue && hierarchy ? parentOptions(issues, hierarchy, issue.typeId, issue.projectId, issue.id) : []),
    [issues, hierarchy, issue],
  )

  // "Review · Task": the label of the item's depth (free schemes only) and its type.
  const depthText = useMemo(() => {
    if (!issue || !hierarchy || modeOf(hierarchy) !== 'free' || !hierarchy.depthLabels?.length) return null
    const label = depthLabelAt(hierarchy, issueDepths(issues).get(issue.id) ?? 0)
    if (label === null) return null
    const typeName = findType(hierarchy, issue.typeId)?.type.name
    return typeName ? `${label} · ${typeName}` : label
  }, [issues, hierarchy, issue])

  /** Saves one field. Errors show under that field; the control is disabled meanwhile. */
  async function save(field: string, changes: IssueUpdate, showError = true) {
    if (!issue) return
    setSaving((s) => ({ ...s, [field]: true }))
    setErrors((e) => {
      const { [field]: _removed, ...rest } = e
      void _removed
      return rest
    })
    try {
      await onUpdate(issue.id, changes)
    } catch (err) {
      if (showError) setErrors((e) => ({ ...e, [field]: err instanceof Error ? err.message : 'Could not save' }))
      throw err
    } finally {
      setSaving((s) => ({ ...s, [field]: false }))
    }
  }

  /** Same as save, for controls that have no place to show a rejection themselves. */
  const saveQuietly = (field: string, changes: IssueUpdate) => {
    void save(field, changes).catch(() => undefined)
  }

  function saveDate(field: 'startDate' | 'dueDate', value: string | null) {
    if (!issue) return
    const start = field === 'startDate' ? value : issue.startDate
    const due = field === 'dueDate' ? value : issue.dueDate
    const problem = dateOrderError(start, due)
    if (problem) {
      setErrors((e) => ({ ...e, [field]: problem }))
      return
    }
    saveQuietly(field, { [field]: value })
  }

  // An item listed here from another project is edited here too, unless its home project is archived.
  const homeProject = issue && placement ? placement.projects.find((p) => p.id === issue.projectId) : undefined
  const homeArchived = homeProject?.archivedAt != null
  const readOnly = openProjectReadOnly || homeArchived
  // The right parent choices aren't loaded for an item whose home is another project.
  const foreign = !!issue && !!placement && issue.projectId !== placement.currentProject.id

  // The statuses to choose from are those of the issue's own workflow (which may not be the open project's)
  // that its transitions allow from the current status, the current status included.
  const statusChoices = useMemo(() => {
    const own = issue ? workflowOfStatus(workflows, issue.statusId) : null
    if (!own || !issue) return null
    return allowedStatuses(own, [issue.statusId]).map((status) => ({ value: status.id, label: status.name, icon: <StatusDot color={status.color} /> }))
  }, [workflows, issue])

  const peopleReady = users !== null
  const userList = users ?? []
  const topLevel = issue && hierarchy ? parentTypes(hierarchy, issue.typeId).length === 0 : false

  const field = (name: string, label: string, control: ReactNode, htmlFor: string) => (
    <>
      <dt><label htmlFor={htmlFor}>{label}</label></dt>
      <dd>
        {control}
        {errors[name] && <p className="form-field__error" role="alert">{errors[name]}</p>}
      </dd>
    </>
  )

  return (
    <SidePanel open={open} onClose={onClose} title={issue ? issue.key : 'Issue'}>
      {issue && (
        <div className="issue-details" key={issue.id}>
          <IssueBreadcrumb ancestors={ancestors} hierarchy={hierarchy} onOpenIssue={onOpenIssue} />

          {depthText && <p className="issue-details__depth">{depthText}</p>}

          <EditableText
            id="issue-details-title"
            label="Summary"
            displayAs="h3"
            value={issue.title}
            maxLength={ISSUE_TITLE_MAX}
            validate={(v) => (v === '' ? 'Summary is required' : null)}
            disabled={readOnly}
            onSave={async (v) => {
              await save('title', { title: v }, false)
            }}
          />

          {homeArchived && homeProject && !openProjectReadOnly && (
            <p className="issue-details__muted" role="status">
              {homeProject.name} is archived, so this item can&apos;t be edited.
            </p>
          )}

          <dl className="issue-details__fields">
            {hierarchy &&
              field(
                'typeId',
                'Type',
                <TypeSelect
                  id="issue-details-type"
                  hierarchy={hierarchy}
                  value={issue.typeId}
                  onChange={(typeId) => saveQuietly('typeId', { typeId })}
                  disabled={readOnly || saving.typeId}
                />,
                'issue-details-type',
              )}
            {field(
              'statusId',
              'Status',
              statusChoices ? (
                <>
                  <OptionSelect
                    id="issue-details-status"
                    options={statusChoices}
                    value={issue.statusId}
                    onChange={(statusId) => saveQuietly('statusId', { statusId })}
                    disabled={readOnly || saving.statusId}
                  />
                  {!readOnly && statusChoices.length === 1 && (
                    <p className="issue-details__muted">This workflow doesn&apos;t allow moving on from this status.</p>
                  )}
                </>
              ) : (
                <>
                  <span id="issue-details-status">{STATUS_CATEGORY_LABELS[issue.statusCategory]}</span>
                  <p className="issue-details__muted">{workflowsLoading ? 'Loading statuses…' : "Statuses couldn't be loaded."}</p>
                </>
              ),
              'issue-details-status',
            )}
            {field(
              'parentId',
              'Parent',
              topLevel ? (
                <p className="issue-details__muted">Top-level issues have no parent.</p>
              ) : (
                <>
                  <ParentPicker
                    id="issue-details-parent"
                    options={parentChoices}
                    value={issue.parentId}
                    onChange={(parentId) => saveQuietly('parentId', { parentId })}
                    disabled={readOnly || foreign || saving.parentId || !hierarchy}
                  />
                  {foreign && homeProject && (
                    <p className="issue-details__muted">
                      Open {issue.key} in {homeProject.name} to change its parent.
                    </p>
                  )}
                </>
              ),
              'issue-details-parent',
            )}
            {field(
              'assigneeId',
              'Assignee',
              <>
                <UserPicker
                  id="issue-details-assignee"
                  users={userList}
                  value={issue.assigneeId}
                  onChange={(assigneeId) => saveQuietly('assigneeId', { assigneeId })}
                  allowClear
                  placeholder="Unassigned"
                  disabled={readOnly || saving.assigneeId || !peopleReady}
                />
                {!readOnly && currentUser && peopleReady && issue.assigneeId !== currentUser.id && (
                  <button
                    type="button"
                    className="issue-link-button"
                    onClick={() => saveQuietly('assigneeId', { assigneeId: currentUser.id })}
                  >
                    Assign to me
                  </button>
                )}
              </>,
              'issue-details-assignee',
            )}
            {field(
              'reporterId',
              'Reporter',
              <UserPicker
                id="issue-details-reporter"
                users={userList}
                value={issue.reporterId}
                onChange={(reporterId) => reporterId && saveQuietly('reporterId', { reporterId })}
                allowClear={false}
                placeholder="No reporter"
                disabled={readOnly || saving.reporterId || !peopleReady}
              />,
              'issue-details-reporter',
            )}
            {field(
              'priority',
              'Priority',
              <OptionSelect
                id="issue-details-priority"
                options={priorityOptions}
                value={issue.priority ?? DEFAULT_PRIORITY}
                onChange={(priority) => saveQuietly('priority', { priority })}
                disabled={readOnly || saving.priority}
              />,
              'issue-details-priority',
            )}
            {field(
              'startDate',
              'Start date',
              <DateInput
                id="issue-details-start-date"
                value={issue.startDate}
                onChange={(v) => saveDate('startDate', v)}
                disabled={readOnly || saving.startDate}
              />,
              'issue-details-start-date',
            )}
            {field(
              'dueDate',
              'Due date',
              <DateInput
                id="issue-details-due-date"
                value={issue.dueDate}
                min={issue.startDate}
                onChange={(v) => saveDate('dueDate', v)}
                disabled={readOnly || saving.dueDate}
              />,
              'issue-details-due-date',
            )}
            {field(
              'labels',
              'Labels',
              <LabelsInput
                id="issue-details-labels"
                value={issue.labels}
                suggestions={labels}
                onChange={(next) => {
                  const same = next.length === issue.labels.length && next.every((v, i) => v === issue.labels[i])
                  if (!same) saveQuietly('labels', { labels: next })
                }}
                disabled={readOnly || saving.labels}
              />,
              'issue-details-labels',
            )}
            {field(
              'estimate',
              'Estimate',
              <EditableText
                id="issue-details-estimate"
                label="Estimate"
                type="number"
                value={issue.estimate === null ? '' : String(issue.estimate)}
                validate={(v) => {
                  const parsed = parseEstimate(v)
                  return 'error' in parsed ? parsed.error : null
                }}
                onSave={async (v) => {
                  const parsed = parseEstimate(v)
                  if ('error' in parsed) throw new Error(parsed.error)
                  await save('estimate', { estimate: parsed.value }, false)
                }}
                disabled={readOnly || saving.estimate}
              />,
              'issue-details-estimate',
            )}
            {issue.completedAt && (
              <>
                <dt>Completed</dt>
                <dd>{formatDate(issue.completedAt)}</dd>
              </>
            )}
            <dt>Created</dt>
            <dd>{formatDate(issue.createdAt)}</dd>
            <dt>Updated</dt>
            <dd>{formatDate(issue.updatedAt)}</dd>
          </dl>

          <DescriptionSection
            readOnly={readOnly}
            description={issue.description}
            descriptionFormat={issue.descriptionFormat}
            onSave={async (changes) => {
              await save('description', changes, false)
            }}
          />

          {placement && (
            <IssueProjects
              issue={issue}
              issues={issues}
              projects={placement.projects}
              currentProject={placement.currentProject}
              readOnly={openProjectReadOnly}
              onAdd={(projectId) => placement.onAdd(issue.id, projectId)}
              onRemove={(projectId) => placement.onRemove(issue.id, projectId)}
              onSetSection={(projectId, sectionId) => placement.onSetSection(issue.id, projectId, sectionId)}
              onOpenIssue={onOpenIssue}
            />
          )}

          <ChildIssues
            issue={issue}
            issues={issues}
            hierarchy={hierarchy}
            workflows={workflows}
            rollup={rollups.get(issue.id) ?? null}
            onOpenIssue={onOpenIssue}
            onAddChild={onAddChild}
            readOnly={readOnly}
          />

          {!readOnly && (onMakeSubtask || onPromote || onMoveToProject) && (
            <div className="issue-details__actions">
              {onMakeSubtask && (
                <PageButton
                  ref={makeSubtaskRef}
                  title="Make subtask of…"
                  variant="secondary"
                  icon={<TreeStructureIcon size={14} />}
                  disabled={foreign || !hierarchy}
                  onClick={() => onMakeSubtask(issue.id)}
                />
              )}
              {onPromote && issue.parentId && (
                <PageButton
                  title="Promote"
                  variant="secondary"
                  icon={<ArrowElbowLeftUpIcon size={14} />}
                  disabled={foreign || !hierarchy || promoting}
                  onClick={() => void promote(issue.id)}
                />
              )}
              {onMoveToProject && (
                <PageButton
                  title="Move to another project…"
                  variant="secondary"
                  icon={<ArrowsLeftRightIcon size={14} />}
                  onClick={() => onMoveToProject(issue.id)}
                />
              )}
            </div>
          )}
        </div>
      )}
    </SidePanel>
  )
}
