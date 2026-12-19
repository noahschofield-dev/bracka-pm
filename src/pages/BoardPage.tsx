import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { ColumnsIcon, PlusIcon, RowsIcon } from '@phosphor-icons/react'
import PageButton from '../components/Buttons/PageButton'
import KanbanBoard from '../components/KanbanBoard/KanbanBoard'
import PageHeader from '../components/PageHeader/PageHeader'
import { listedSchemes, schemeOfType } from '../features/hierarchy/schemes'
import ConvertIssueModal, { type ConvertChange } from '../features/issues/ConvertIssueModal'
import { planPromote } from '../features/issues/conversions'
import CreateIssueModal from '../features/issues/CreateIssueModal'
import IssueDetailsPanel from '../features/issues/IssueDetailsPanel'
import MoveToProjectModal from '../features/issues/MoveToProjectModal'
import { useCurrentProject, useProjects } from '../features/projects/projectsContext'
import { useIssueLookups } from '../features/issues/useIssueLookups'
import { useIssues } from '../features/issues/useIssues'
import { dropRefusal, noMatchingStatusMessage, workflowById } from '../features/workflows/workflows'
import { useKeyboardShortcut } from '../hooks/useKeyboardShortcut'
import { findType } from '../../shared/hierarchy.ts'
import type { Issue, MoveToProjectBody } from '../../shared/issue.ts'
import { computeRollups } from '../../shared/rollup.ts'
import { readGroupBy, writeGroupBy, type GroupBy } from './boardPrefs'
import './BoardPage.scss'

export default function BoardPage() {
  const project = useCurrentProject()
  const { projects } = useProjects()
  const { schemes, hierarchyError, workflows, workflowsError, reloadWorkflows, users, usersError, labels, addLabels, currentUser } =
    useIssueLookups()
  const {
    issues,
    loading,
    error,
    setError,
    addIssue,
    updateIssue,
    moveIssueStatus,
    moveIssue,
    promoteIssue,
    moveToProject,
    addToProject,
    removeFromProject,
    setSection,
  } = useIssues(project.id, workflows)
  // An archived project can be read but not changed.
  const readOnly = project.archivedAt !== null
  // The board's columns: the project's own workflow.
  const boardWorkflow = workflowById(workflows, project.workflowId)
  const [groupBy, setGroupBy] = useState<GroupBy>(readGroupBy)
  const [createOpen, setCreateOpen] = useState(false)
  // Changing the key remounts the dialog, so every open starts from a fresh form.
  const [createKey, setCreateKey] = useState(0)
  // Set when the dialog was opened with "Add child issue".
  const [createParentId, setCreateParentId] = useState<string | null>(null)
  // The issue shown in the docked details panel. The id is kept after closing so the
  // contents don't vanish while the panel slides shut.
  const [detailsId, setDetailsId] = useState<string | null>(null)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [moveId, setMoveId] = useState<string | null>(null)
  const [moveOpen, setMoveOpen] = useState(false)
  // The "Make subtask of…" / "Promote" dialog.
  const [convertId, setConvertId] = useState<string | null>(null)
  const [convertKind, setConvertKind] = useState<'subtask' | 'promote'>('subtask')
  const [convertOpen, setConvertOpen] = useState(false)
  // Shown after an issue is created in, or moved to, another project.
  const [notice, setNotice] = useState<{ text: string; to: string } | null>(null)
  const boardRef = useRef<HTMLDivElement>(null)
  const [focusBoard, setFocusBoard] = useState(0)

  // After a move the issue is gone from this board, so focus goes to the board itself (once the dialog has closed).
  useEffect(() => {
    if (focusBoard > 0) boardRef.current?.focus()
  }, [focusBoard])

  const rollups = useMemo(() => computeRollups(issues), [issues])
  // The schemes the board needs: the project's, plus any used by items added from other projects.
  const hierarchies = useMemo(() => listedSchemes(schemes, issues, project.schemeId), [schemes, issues, project.schemeId])
  const detailsIssue = issues.find((issue) => issue.id === detailsId) ?? null

  function openCreate(parentId: string | null) {
    setCreateParentId(parentId)
    setCreateKey((key) => key + 1)
    setCreateOpen(true)
  }

  function onCreated(issue: Issue, { keepOpen }: { keepOpen: boolean }) {
    addIssue(issue)
    addLabels(issue.labels)
    // An issue under an item that was added here from another project is shown on this board too.
    const shownHere = issue.projectId === project.id || issues.some((other) => other.id === issue.parentId)
    if (!shownHere) {
      const target = projects.find((p) => p.id === issue.projectId)
      if (target) setNotice({ text: `${issue.key} was created in ${target.name}.`, to: `/p/${target.key}/board` })
    }
    if (!keepOpen) setCreateOpen(false)
  }

  function openMakeSubtask(id: string) {
    setConvertId(id)
    setConvertKind('subtask')
    setConvertOpen(true)
  }

  /** Says what changed, in the board's notice (the issue stays open in the panel). */
  function reportConversion(before: Issue, saved: Issue) {
    const parent = saved.parentId ? issues.find((issue) => issue.id === saved.parentId) : undefined
    let text = saved.parentId ? `${saved.key} is now under ${parent?.key ?? 'its new parent'}.` : `${saved.key} is now at the top level.`
    if (before.typeId !== saved.typeId) {
      const name = findType(schemeOfType(schemes, saved.typeId) ?? { levels: [] }, saved.typeId)?.type.name
      if (name) text += ` Its type is now ${name}.`
    }
    setNotice({ text, to: '' })
  }

  /** Promote from the panel: at once when the type fits, through the dialog when it must change. Never rejects. */
  async function onPromote(id: string) {
    const issue = issues.find((other) => other.id === id)
    const issueHierarchy = issue ? schemeOfType(schemes, issue.typeId) : null
    if (!issue || !issueHierarchy) return
    const plan = planPromote(issues, issueHierarchy, issue)
    if (plan.kind === 'refused') {
      setError(plan.reason)
    } else if (plan.kind === 'now') {
      setError(null)
      try {
        reportConversion(issue, await promoteIssue(id, {}))
      } catch (err) {
        setError(`Couldn't promote ${issue.key}: ${err instanceof Error ? err.message : 'Unknown error'}`)
      }
    } else {
      setConvertId(id)
      setConvertKind('promote')
      setConvertOpen(true)
    }
  }

  async function onConvert(change: ConvertChange) {
    const before = issues.find((issue) => issue.id === convertId)
    if (!convertId || !before) return
    const typeBody = change.typeId ? { typeId: change.typeId } : {}
    const saved =
      change.parentId !== undefined
        ? await moveIssue(convertId, { parentId: change.parentId, ...typeBody })
        : convertKind === 'promote'
          ? await promoteIssue(convertId, typeBody)
          : await updateIssue(convertId, { typeId: change.typeId })
    setConvertOpen(false)
    reportConversion(before, saved)
  }

  function openMoveToProject(id: string) {
    setMoveId(id)
    setMoveOpen(true)
  }

  async function onMoveToProject(body: MoveToProjectBody) {
    const before = issues.find((issue) => issue.id === moveId)
    if (!moveId || !before) return
    const { issue: moved } = await moveToProject(moveId, body)
    const target = projects.find((p) => p.id === moved.projectId)
    setMoveOpen(false)
    setDetailsOpen(false)
    setNotice({
      text: `${before.key} is now ${moved.key}${target ? ` in ${target.name}` : ''}.`,
      to: target ? `/p/${target.key}/board` : '',
    })
    setFocusBoard((tick) => tick + 1)
  }

  /** The two groupings are mutually exclusive: pressing the active one turns grouping off. */
  function toggleGroupBy(kind: 'assignee' | 'section') {
    const next: GroupBy = groupBy === kind ? 'none' : kind
    setGroupBy(next)
    writeGroupBy(next)
  }

  /** Removing an issue from the open project takes it off this board: close the panel and say where it still is. */
  async function onRemoveFromProject(id: string, projectId: string) {
    const before = issues.find((issue) => issue.id === id)
    const saved = await removeFromProject(id, projectId)
    if (projectId !== project.id || !before) return
    const home = projects.find((p) => p.id === saved.projectId)
    setDetailsOpen(false)
    setNotice({
      text: `${before.key} was removed from ${project.name}.${home ? ` It's still in ${home.name}.` : ''}`,
      to: home ? `/p/${home.key}/board` : '',
    })
    setFocusBoard((tick) => tick + 1)
  }

  async function onUpdate(id: string, changes: Parameters<typeof updateIssue>[1]) {
    try {
      const saved = await updateIssue(id, changes)
      if (changes.labels) addLabels(saved.labels)
      return saved
    } catch (err) {
      // A refused status change may mean this page's workflow rules are out of date.
      if (changes.statusId !== undefined) void reloadWorkflows()
      throw err
    }
  }

  /** A drop the card's own workflow can't take: the card went back, so say why. The rules may be out of date, so reload them. */
  function onMoveRefused(id: string, columnId: string) {
    const issue = issues.find((other) => other.id === id)
    if (!issue || !boardWorkflow) return
    // If the page's rules no longer refuse the drop (they were out of date), still say the card was refused.
    setError(dropRefusal(issue, columnId, workflows, boardWorkflow) ?? noMatchingStatusMessage(issue, columnId, workflows, boardWorkflow))
    void reloadWorkflows()
  }

  function openDetails(id: string) {
    setDetailsId(id)
    setDetailsOpen(true)
  }

  useKeyboardShortcut('c', () => openCreate(null), { enabled: !createOpen && !readOnly })

  return (
    <div className="board-page">
      <PageHeader
        title={`${project.name} board`}
        actions={
          <>
            <PageButton
              title="Group by assignee"
              variant="secondary"
              icon={<RowsIcon size={14} />}
              aria-pressed={groupBy === 'assignee'}
              onClick={() => toggleGroupBy('assignee')}
            />
            <PageButton
              title="Group by section"
              variant="secondary"
              icon={<ColumnsIcon size={14} />}
              aria-pressed={groupBy === 'section'}
              onClick={() => toggleGroupBy('section')}
            />
            {!readOnly && (
              <PageButton title="Create issue" icon={<PlusIcon size={14} weight="bold" />} onClick={() => openCreate(null)} />
            )}
          </>
        }
      />
      {error && <p className="board-page__error" role="alert">{error}</p>}
      {hierarchyError && (
        <p className="board-page__error" role="alert">Could not load issue types: {hierarchyError}</p>
      )}
      {usersError && <p className="board-page__error" role="alert">Could not load people: {usersError}</p>}
      {notice && (
        <p className="board-page__notice" role="status">
          <span>{notice.text}</span>
          {notice.to && <Link to={notice.to}>Open that board</Link>}
          <PageButton title="Dismiss" variant="tertiary" onClick={() => setNotice(null)} />
        </p>
      )}
      <div ref={boardRef} className="board-page__board" tabIndex={-1}>
        {loading || (!workflows && !workflowsError) ? (
          <p className="board-page__status">Loading…</p>
        ) : !boardWorkflow || !workflows ? (
          <div className="board-page__error" role="alert">
            <p>Could not load the board's columns: {workflowsError ?? "the project's workflow wasn't found."}</p>
            <PageButton title="Try again" variant="secondary" onClick={() => void reloadWorkflows()} />
          </div>
        ) : (
          <KanbanBoard
            issues={issues}
            hierarchies={hierarchies}
            users={users}
            groupBy={groupBy}
            projectId={project.id}
            sections={project.sections}
            workflow={boardWorkflow}
            workflows={workflows}
            onMoveRefused={onMoveRefused}
            onMoveIssue={(id, statusId) => {
              setError(null)
              // The status may be gone (deleted by someone else): then the columns are out of date too.
              void moveIssueStatus(id, statusId).then((ok) => {
                if (!ok) void reloadWorkflows()
              })
            }}
            onOpenIssue={openDetails}
            readOnly={readOnly}
          />
        )}
      </div>
      <CreateIssueModal
        key={createKey}
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={onCreated}
        schemes={schemes}
        projects={projects}
        project={project}
        issues={issues}
        users={users}
        labels={labels}
        currentUser={currentUser}
        parentId={createParentId}
      />
      <IssueDetailsPanel
        open={detailsOpen}
        issue={detailsIssue}
        issues={issues}
        hierarchy={detailsIssue ? schemeOfType(schemes, detailsIssue.typeId) : null}
        workflows={workflows}
        workflowsLoading={!workflows && !workflowsError}
        users={users}
        labels={labels}
        currentUser={currentUser}
        rollups={rollups}
        onClose={() => setDetailsOpen(false)}
        onUpdate={onUpdate}
        onOpenIssue={openDetails}
        onAddChild={(parentId) => openCreate(parentId)}
        onMoveToProject={openMoveToProject}
        onMakeSubtask={openMakeSubtask}
        onPromote={onPromote}
        readOnly={readOnly}
        placement={{
          projects,
          currentProject: project,
          onAdd: addToProject,
          onRemove: onRemoveFromProject,
          onSetSection: setSection,
        }}
      />
      <ConvertIssueModal
        open={convertOpen}
        kind={convertKind}
        issue={issues.find((issue) => issue.id === convertId) ?? null}
        issues={issues}
        hierarchy={
          issues.find((issue) => issue.id === convertId)
            ? schemeOfType(schemes, issues.find((issue) => issue.id === convertId)!.typeId)
            : null
        }
        onClose={() => setConvertOpen(false)}
        onSubmit={onConvert}
      />
      <MoveToProjectModal
        open={moveOpen}
        issue={issues.find((issue) => issue.id === moveId) ?? null}
        issues={issues}
        projects={projects}
        schemes={schemes}
        workflows={workflows}
        workflowsLoading={!workflows && !workflowsError}
        onClose={() => setMoveOpen(false)}
        onMove={onMoveToProject}
      />
    </div>
  )
}
