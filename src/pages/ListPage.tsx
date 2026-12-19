import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import PageButton from '../components/Buttons/PageButton'
import PageHeader from '../components/PageHeader/PageHeader'
import { listedSchemes, schemeById, schemeOfType } from '../features/hierarchy/schemes'
import { listedWorkflows } from '../features/workflows/workflows'
import { findType } from '../../shared/hierarchy.ts'
import BulkBar from '../features/list/BulkBar'
import BulkEditModal from '../features/list/BulkEditModal'
import { createIssue } from '../features/issues/api'
import MoveToProjectModal from '../features/issues/MoveToProjectModal'
import { useCurrentProject, useProjects } from '../features/projects/projectsContext'
import { useIssueLookups } from '../features/issues/useIssueLookups'
import { useIssues } from '../features/issues/useIssues'
import ListToolbar from '../features/list/ListToolbar'
import ListTree, { type ListTreeHandle } from '../features/list/ListTree'
import ConvertIssueModal, { type ConvertChange, type ConvertKind } from '../features/issues/ConvertIssueModal'
import { planPromote } from '../features/issues/conversions'
import {
  DEFAULT_COLUMN_STATE,
  setColumnOrder,
  setColumnWidth,
  type ListColumnId,
  type ListColumnState,
} from '../features/list/listColumns'
import { planDrop, planMoveStep, type DropPosition } from '../features/list/listDrop'
import { readColumnState, readExpanded, writeColumnState, writeExpanded } from '../features/list/listPrefs'
import { EMPTY_LIST_QUERY, parseListQuery, serializeListQuery, type ListQuery } from '../features/list/listQuery'
import { buildListRows, siblingNeighbours, visibleMatchIds, type ListRow } from '../features/list/listRows'
import {
  createListStore,
  useListStore,
  type ListCellActions,
  type ListStore,
} from '../features/list/listStore'
import { useSession } from '../lib/auth-client'
import { todayDateOnly } from '../../shared/dates.ts'
import {
  BULK_ISSUES_MAX,
  type BulkIssueUpdate,
  type Issue,
  type IssueUpdate,
  type MoveIssueBody,
  type MoveToProjectBody,
} from '../../shared/issue.ts'
import { computeRollups } from '../../shared/rollup.ts'
import '../features/list/list.scss'
import './ListPage.scss'

const errorText = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback)

/** The actions that need the page's current state. The store's actions call these through a ref. */
type PageHandlers = Pick<
  ListCellActions,
  | 'updateIssue'
  | 'toggleSelectAll'
  | 'submitQuickAdd'
  | 'moveStep'
  | 'openMoveTo'
  | 'promote'
  | 'openChangeType'
  | 'openMoveToProject'
  | 'addChild'
  | 'showError'
>

/** The actions cells call. The ones that only touch the store are done here; the rest go to the page. */
function makeActions(store: ListStore, handlers: { current: PageHandlers | null }): ListCellActions {
  const page = () => handlers.current!
  return {
    updateIssue: (id, changes, column) => page().updateIssue(id, changes, column),
    toggleSelected(id) {
      const next = new Set(store.get().selectedIds)
      if (!next.delete(id)) next.add(id)
      store.set({ selectedIds: next })
    },
    toggleSelectAll: () => page().toggleSelectAll(),
    startEdit: (rowId, column) => store.set({ editing: { rowId, column } }),
    stopEdit: () => store.set({ editing: null }),
    openQuickAdd: (rowId) => store.set({ quickAdd: { rowId, text: '', saving: false }, editing: null }),
    setQuickAddText(text) {
      const current = store.get().quickAdd
      if (current) store.set({ quickAdd: { ...current, text } })
    },
    closeQuickAdd: () => store.set({ quickAdd: null }),
    submitQuickAdd: () => page().submitQuickAdd(),
    moveStep: (id, direction) => page().moveStep(id, direction),
    openMoveTo: (id) => page().openMoveTo(id),
    promote: (id) => page().promote(id),
    openChangeType: (id) => page().openChangeType(id),
    openMoveToProject: (id) => page().openMoveToProject(id),
    addChild: (parentId) => page().addChild(parentId),
    showError: (message) => page().showError(message),
  }
}

const NO_OP = () => {}
const NO_ACTIONS: ListCellActions = {
  updateIssue: async () => {},
  toggleSelected: NO_OP,
  toggleSelectAll: NO_OP,
  startEdit: NO_OP,
  stopEdit: NO_OP,
  openQuickAdd: NO_OP,
  setQuickAddText: NO_OP,
  closeQuickAdd: NO_OP,
  submitQuickAdd: async () => {},
  moveStep: NO_OP,
  openMoveTo: NO_OP,
  promote: NO_OP,
  openChangeType: NO_OP,
  openMoveToProject: NO_OP,
  addChild: NO_OP,
  showError: NO_OP,
}

type MoveHow = 'up' | 'down' | 'drop' | 'menu' | 'modal' | 'promote'

export default function ListPage() {
  const project = useCurrentProject()
  const { projects } = useProjects()
  const { schemes, hierarchyError, workflows, workflowsError, reloadWorkflows, users, usersError, labels, addLabels, currentUser } = useIssueLookups()
  const { issues, loading, error, reload, addIssue, updateIssue, moveIssue, promoteIssue, moveToProject, bulkUpdate } =
    useIssues(project.id, workflows)
  // An archived project can be read but not changed.
  const readOnly = project.archivedAt !== null
  const { data: session } = useSession()
  const currentUserId = session?.user?.id ?? null
  const [searchParams, setSearchParams] = useSearchParams()
  const query = useMemo(() => parseListQuery(searchParams), [searchParams])
  const treeRef = useRef<ListTreeHandle>(null)
  const handlersRef = useRef<PageHandlers | null>(null)

  // ---- Preferences (per user, in localStorage). They load once we know who the user is.
  const [columns, setColumns] = useState<ListColumnState>(DEFAULT_COLUMN_STATE)
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(() => new Set())
  const [prefsUserId, setPrefsUserId] = useState<string | null>(null)
  if (currentUserId !== null && currentUserId !== prefsUserId) {
    setPrefsUserId(currentUserId)
    setColumns(readColumnState(currentUserId))
    setExpandedIds(readExpanded(currentUserId, project.id))
  }

  // ---- Page state
  // Issues edited, moved or created here stay visible until the search, filters or sort change.
  const [pinnedIds, setPinnedIds] = useState<ReadonlySet<string>>(() => new Set())
  const [queryKey, setQueryKey] = useState(searchParams.toString())
  if (searchParams.toString() !== queryKey) {
    setQueryKey(searchParams.toString())
    setPinnedIds(new Set())
  }
  // Parents where "Add child issue" was chosen: they get an add row even with no children yet.
  const [addingUnder, setAddingUnder] = useState<ReadonlySet<string>>(() => new Set())
  const [moveId, setMoveId] = useState<string | null>(null)
  const [moveKind, setMoveKind] = useState<ConvertKind>('subtask')
  const [moveOpen, setMoveOpen] = useState(false)
  const [moveProjectId, setMoveProjectId] = useState<string | null>(null)
  const [moveProjectOpen, setMoveProjectOpen] = useState(false)
  const [focusTree, setFocusTree] = useState(0)
  const treeBoxRef = useRef<HTMLDivElement>(null)
  const [bulkOpen, setBulkOpen] = useState(false)
  const [alert, setAlert] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const today = todayDateOnly()

  // ---- The rows
  const rollups = useMemo(() => computeRollups(issues), [issues])
  // The schemes the list needs: the project's, plus any used by items added from other projects.
  const hierarchies = useMemo(() => listedSchemes(schemes, issues, project.schemeId), [schemes, issues, project.schemeId])
  // What the cells read (only whether it is loaded): the open project's scheme.
  const hierarchy = useMemo(() => schemeById(schemes, project.schemeId), [schemes, project.schemeId])
  // The workflows the list needs: the project's, plus any used by items added from other projects.
  const listed = useMemo(() => listedWorkflows(workflows, issues, project.workflowId), [workflows, issues, project.workflowId])
  const { rows, matchIds, filtered } = useMemo(
    () =>
      buildListRows({
        projectId: project.id,
        issues,
        hierarchies,
        users,
        workflows: listed,
        rollups,
        query,
        currentUserId,
        today,
        expandedIds,
        pinnedIds,
        addingUnder,
      }),
    [project.id, issues, hierarchies, users, listed, rollups, query, currentUserId, today, expandedIds, pinnedIds, addingUnder],
  )
  const issuesById = useMemo(() => new Map(issues.map((issue) => [issue.id, issue])), [issues])
  const neighbours = useMemo(() => siblingNeighbours(rows), [rows])
  const visibleIds = useMemo(() => visibleMatchIds(rows, matchIds), [rows, matchIds])
  const sortActive = query.sort !== null
  // Archived: no "add" rows, and nothing can be dragged.
  const shownRows = useMemo(() => (readOnly ? rows.filter((row) => row.kind === 'issue') : rows), [readOnly, rows])

  // ---- The cell store: what cells read. Selection, editing, quick add and saving live only here.
  const [store] = useState(() =>
    createListStore({
      issuesById: new Map(),
      hierarchy: null,
      workflows: null,
      users: null,
      labels: [],
      currentUser: null,
      selectedIds: new Set(),
      selectAll: 'none',
      editing: null,
      savingCells: new Set(),
      quickAdd: null,
      sortActive: false,
      readOnly: false,
      moving: false,
      neighbours: new Map(),
      actions: NO_ACTIONS,
    }),
  )
  useEffect(() => {
    store.set({ actions: makeActions(store, handlersRef) })
  }, [store])
  const selectedIds = useListStore(store, (s) => s.selectedIds)
  const selectedVisible = visibleIds.filter((id) => selectedIds.has(id)).length
  const selectAll = visibleIds.length > 0 && selectedVisible === visibleIds.length ? 'all' : selectedVisible > 0 ? 'some' : 'none'

  useEffect(() => {
    store.set({ issuesById, hierarchy, workflows, workflowsLoading: !workflows && !workflowsError, users, labels, currentUser, sortActive, readOnly, neighbours, selectAll })
  }, [store, issuesById, hierarchy, workflows, workflowsError, users, labels, currentUser, sortActive, readOnly, neighbours, selectAll])

  // After a move the row is gone, so focus goes to the tree (once the dialog has closed).
  useEffect(() => {
    if (focusTree > 0) treeBoxRef.current?.focus()
  }, [focusTree])

  // A change of search or filters drops selected issues that no longer match.
  useEffect(() => {
    const current = store.get().selectedIds
    const kept = [...current].filter((id) => matchIds.has(id))
    if (kept.length !== current.size) store.set({ selectedIds: new Set(kept) })
  }, [store, matchIds])

  // ---- Saving preferences
  useEffect(() => {
    if (prefsUserId) writeColumnState(prefsUserId, columns)
  }, [prefsUserId, columns])
  useEffect(() => {
    if (!prefsUserId || loading || error) return
    // Expanded ids of issues that no longer exist are dropped.
    writeExpanded(prefsUserId, project.id, new Set([...expandedIds].filter((id) => issuesById.has(id))))
  }, [prefsUserId, project.id, expandedIds, issuesById, loading, error])

  // ---- Actions
  const codeOf = (id: string) => {
    const found = issuesById.get(id)
    return found ? found.key : 'the issue'
  }
  const pin = (...ids: string[]) => setPinnedIds((current) => new Set([...current, ...ids]))
  const expand = (id: string) => {
    if (!filtered) setExpandedIds((current) => new Set([...current, id]))
  }

  async function onUpdate(id: string, changes: IssueUpdate, column: ListColumnId) {
    const key = `${id}:${column}`
    store.set({ savingCells: new Set([...store.get().savingCells, key]) })
    pin(id)
    try {
      const saved = await updateIssue(id, changes)
      if (changes.labels) addLabels(saved.labels)
    } catch (err) {
      // A refused status change may mean this page's workflow rules are out of date.
      if (changes.statusId !== undefined) void reloadWorkflows()
      setAlert(`Couldn't save ${codeOf(id)}: ${errorText(err, 'Unknown error')}`)
    } finally {
      const next = new Set(store.get().savingCells)
      next.delete(key)
      store.set({ savingCells: next })
    }
  }

  /**
   * Runs one change that moves or retypes an issue, one at a time. `save` makes the request and returns the
   * server's copy. Returns false when the call was ignored (another is running). Throws for the dialog on failure.
   */
  async function runChange(id: string, how: MoveHow, save: (before: Issue | undefined) => Promise<Issue>): Promise<boolean> {
    if (store.get().moving) return false
    store.set({ moving: true })
    try {
      const before = issuesById.get(id)
      const saved = await save(before)
      pin(id)
      const code = codeOf(id)
      if (saved.parentId) expand(saved.parentId)
      let message: string
      if (before && before.parentId !== saved.parentId) {
        message = saved.parentId ? `Moved ${code} under ${codeOf(saved.parentId)}.` : `Moved ${code} to the top level.`
      } else if (before && before.typeId !== saved.typeId && how === 'modal' && moveKind === 'type') {
        message = `Changed ${code}.`
      } else {
        message = how === 'up' ? `Moved ${code} up.` : how === 'down' ? `Moved ${code} down.` : `Moved ${code}.`
      }
      if (before && before.typeId !== saved.typeId) {
        const name = findType(schemeOfType(schemes, saved.typeId) ?? { levels: [] }, saved.typeId)?.type.name
        if (name) message += ` Its type is now ${name}.`
      }
      setAnnouncement(message)
      if (how !== 'drop') treeRef.current?.focusRowAction(id)
      return true
    } catch (err) {
      if (how === 'modal') throw err
      setAlert(`Couldn't ${how === 'promote' ? 'promote' : 'move'} ${codeOf(id)}: ${errorText(err, 'Unknown error')}`)
      return false
    } finally {
      store.set({ moving: false })
    }
  }

  /** Returns false when the call was ignored (a move is already running). Throws for the dialog on failure. */
  function runMove(id: string, body: MoveIssueBody, how: MoveHow): Promise<boolean> {
    // An item listed here from another project is ordered in this project, not in its home project.
    return runChange(id, how, (before) =>
      moveIssue(id, before && before.projectId !== project.id ? { ...body, projectId: project.id } : body),
    )
  }

  async function submitQuickAdd() {
    const quickAdd = store.get().quickAdd
    if (!quickAdd || quickAdd.saving) return
    const title = quickAdd.text.trim()
    if (title === '') return
    store.set({ quickAdd: { ...quickAdd, saving: true } })
    const parentId = quickAdd.rowId === 'add:root' ? undefined : quickAdd.rowId.slice('add:'.length)
    try {
      // A child is created in its parent's project, which is another one for an item added here from elsewhere.
      const parent = parentId ? issuesById.get(parentId) : undefined
      const created = await createIssue({ projectId: parent?.projectId ?? project.id, title, ...(parentId ? { parentId } : {}) })
      addIssue(created)
      pin(created.id)
      store.set({ quickAdd: { rowId: quickAdd.rowId, text: '', saving: false } })
      setAnnouncement(`${created.key} created.`)
    } catch (err) {
      setAlert(`Couldn't create the issue: ${errorText(err, 'Unknown error')}`)
      const current = store.get().quickAdd
      if (current) store.set({ quickAdd: { ...current, saving: false } })
    }
  }

  function toggleSelectAll() {
    if (store.get().selectAll === 'all') {
      store.set({ selectedIds: new Set() })
      return
    }
    store.set({ selectedIds: new Set(visibleIds.slice(0, BULK_ISSUES_MAX)) })
    if (visibleIds.length > BULK_ISSUES_MAX) {
      setAnnouncement(`Selected the first ${BULK_ISSUES_MAX} issues (the most you can edit at once).`)
    }
  }

  function addChild(parentId: string) {
    setAddingUnder((current) => new Set([...current, parentId]))
    expand(parentId)
    store.set({ quickAdd: { rowId: `add:${parentId}`, text: '', saving: false }, editing: null })
  }

  function moveStep(id: string, direction: 'up' | 'down') {
    if (sortActive) return
    const body = planMoveStep(neighbours, id, direction)
    if (body) void runMove(id, body, direction)
  }

  /** The hierarchy of the dragged issue's home project (items from other projects keep their own scheme). */
  function schemeOfDragged(draggedId: string) {
    const dragged = issuesById.get(draggedId)
    return dragged ? schemeOfType(schemes, dragged.typeId) : null
  }

  function onDrop(draggedId: string, target: ListRow, position: DropPosition) {
    if (sortActive) return
    const plan = planDrop({ issues, hierarchy: schemeOfDragged(draggedId), draggedId, target, position })
    if (plan.kind === 'refused') setAlert(`Can't move ${codeOf(draggedId)} there: ${plan.reason}`)
    else if (plan.kind === 'move') void runMove(draggedId, plan.body, 'drop')
  }

  function onDragCheck(draggedId: string, target: ListRow, position: DropPosition) {
    return planDrop({ issues, hierarchy: schemeOfDragged(draggedId), draggedId, target, position }).kind !== 'refused'
  }

  async function onBulkApply(input: BulkIssueUpdate) {
    let saved: Issue[]
    try {
      saved = await bulkUpdate(input)
    } catch (err) {
      if (input.statusId !== undefined) void reloadWorkflows()
      throw err
    }
    pin(...input.ids)
    if (input.addLabels) addLabels(input.addLabels)
    setBulkOpen(false)
    setAnnouncement(`Updated ${saved.length} issue${saved.length === 1 ? '' : 's'}.`)
  }

  function openMoveTo(id: string) {
    setMoveId(id)
    setMoveKind('subtask')
    setMoveOpen(true)
  }

  function openChangeType(id: string) {
    setMoveId(id)
    setMoveKind('type')
    setMoveOpen(true)
  }

  /** Promote at once when the type fits, otherwise ask for a type, or say why it can't be done. */
  function promote(id: string) {
    const issue = issuesById.get(id)
    const issueHierarchy = issue ? schemeOfType(schemes, issue.typeId) : null
    if (!issue || !issueHierarchy || store.get().moving) return
    const plan = planPromote(issues, issueHierarchy, issue)
    if (plan.kind === 'refused') setAlert(plan.reason)
    else if (plan.kind === 'now') void runChange(id, 'promote', () => promoteIssue(id, {}))
    else {
      setMoveId(id)
      setMoveKind('promote')
      setMoveOpen(true)
    }
  }

  /** The dialog's choice: a new parent (with or without a type), or only a new type. */
  async function onConvert(change: ConvertChange) {
    if (!moveId) return
    const saveChange = (): Promise<Issue> =>
      change.parentId !== undefined
        ? moveIssue(moveId, { parentId: change.parentId, ...(change.typeId ? { typeId: change.typeId } : {}) })
        : moveKind === 'promote'
          ? promoteIssue(moveId, change.typeId ? { typeId: change.typeId } : {})
          : updateIssue(moveId, { typeId: change.typeId })
    if (await runChange(moveId, 'modal', saveChange)) setMoveOpen(false)
  }

  function openMoveToProject(id: string) {
    setMoveProjectId(id)
    setMoveProjectOpen(true)
  }

  async function onMoveToProject(body: MoveToProjectBody) {
    const before = moveProjectId ? issuesById.get(moveProjectId) : undefined
    if (!moveProjectId || !before) return
    const { issue: moved, movedIds } = await moveToProject(moveProjectId, body)
    const target = projects.find((p) => p.id === moved.projectId)
    // An item that is still in this project (it was one of its extra items) keeps its expansion and selection.
    const stays = moved.projectId === project.id || moved.extraProjects.some((p) => p.projectId === project.id)
    if (!stays) {
      const gone = new Set(movedIds)
      setExpandedIds((current) => new Set([...current].filter((id) => !gone.has(id))))
      store.set({ selectedIds: new Set([...store.get().selectedIds].filter((id) => !gone.has(id))) })
    }
    setMoveProjectOpen(false)
    setAnnouncement(`${before.key} is now ${moved.key}${target ? ` in ${target.name}` : ''}.`)
    setFocusTree((tick) => tick + 1)
  }

  function showError(message: string) {
    setAlert(message)
  }

  // The store's actions call the newest of these.
  useEffect(() => {
    handlersRef.current = {
      updateIssue: onUpdate,
      toggleSelectAll,
      submitQuickAdd,
      moveStep,
      openMoveTo,
      promote,
      openChangeType,
      openMoveToProject,
      addChild,
      showError,
    }
  })

  // ---- Search, filters and expansion
  function changeQuery(next: ListQuery) {
    setSearchParams(serializeListQuery(next), { replace: true })
  }

  function onExpandedChange(id: string, expanded: boolean) {
    // While searching or filtering every shown parent is open, whatever was stored.
    if (filtered) return
    setExpandedIds((current) => {
      const next = new Set(current)
      if (expanded) next.add(id)
      else next.delete(id)
      return next
    })
  }

  function expandAll() {
    setExpandedIds(new Set(issues.flatMap((issue) => (issue.parentId ? [issue.parentId] : []))))
    treeRef.current?.expandAll()
  }

  function collapseAll() {
    setExpandedIds(new Set())
    treeRef.current?.collapseAll()
  }

  const moveIssueRow = moveId ? (issuesById.get(moveId) ?? null) : null
  const bulkIds = [...selectedIds]

  return (
    <div className="list-page">
      <PageHeader title={`${project.name} list`} />
      <ListToolbar
        query={query}
        onChange={changeQuery}
        hierarchies={hierarchies}
        workflows={listed}
        users={users}
        labels={labels}
        currentUser={currentUser}
        filtered={filtered}
        onExpandAll={expandAll}
        onCollapseAll={collapseAll}
        columns={columns}
        onColumnsChange={setColumns}
      />
      {error && (
        <p className="list-page__error" role="alert">
          <span>Could not load issues: {error}</span>
          <PageButton title="Try again" variant="secondary" onClick={() => void reload()} />
        </p>
      )}
      {hierarchyError && <p className="list-page__error" role="alert">Could not load issue types: {hierarchyError}</p>}
      {workflowsError && <p className="list-page__error" role="alert">Could not load statuses: {workflowsError}</p>}
      {usersError && <p className="list-page__error" role="alert">Could not load people: {usersError}</p>}
      {alert && (
        <p className="list-page__error" role="alert">
          <span>{alert}</span>
          <PageButton title="Dismiss" variant="tertiary" onClick={() => setAlert(null)} />
        </p>
      )}
      {selectedIds.size > 0 && (
        <BulkBar
          count={selectedIds.size}
          onEdit={() => setBulkOpen(true)}
          onClear={() => store.set({ selectedIds: new Set() })}
        />
      )}
      <div ref={treeBoxRef} className="list-page__tree" tabIndex={-1}>
        {loading ? (
          <p className="list-page__status" role="status">Loading…</p>
        ) : filtered && matchIds.size === 0 ? (
          <div className="list-page__no-match">
            <p className="list-page__status">No issues match your search and filters.</p>
            <PageButton
              title="Clear filters"
              variant="secondary"
              onClick={() => changeQuery({ ...EMPTY_LIST_QUERY, sort: query.sort, dir: query.dir })}
            />
          </div>
        ) : (
          <>
            {issues.length === 0 && !filtered && (
              <p className="list-page__empty">
                {readOnly ? 'No issues in this project.' : 'No issues yet. Use "Add issue" below to create one.'}
              </p>
            )}
            <ListTree
              ref={treeRef}
              rows={shownRows}
              columns={columns}
              store={store}
              sortActive={sortActive || readOnly}
              onExpandedChange={onExpandedChange}
              onDrop={onDrop}
              onDragCheck={onDragCheck}
              onColumnOrderChange={(order) => setColumns((current) => setColumnOrder(current, order))}
              onColumnResize={(id, width) => setColumns((current) => setColumnWidth(current, id, width))}
            />
          </>
        )}
      </div>
      <div className="visually-hidden" role="status">{announcement}</div>
      <ConvertIssueModal
        open={moveOpen}
        kind={moveKind}
        issue={moveIssueRow}
        issues={issues}
        hierarchy={moveIssueRow ? schemeOfType(schemes, moveIssueRow.typeId) : null}
        onClose={() => setMoveOpen(false)}
        onSubmit={onConvert}
      />
      <MoveToProjectModal
        open={moveProjectOpen}
        issue={moveProjectId ? (issuesById.get(moveProjectId) ?? null) : null}
        issues={issues}
        projects={projects}
        schemes={schemes}
        workflows={workflows}
        workflowsLoading={!workflows && !workflowsError}
        onClose={() => setMoveProjectOpen(false)}
        onMove={onMoveToProject}
      />
      <BulkEditModal
        open={bulkOpen}
        ids={bulkIds}
        issues={issues}
        workflows={workflows}
        workflowsLoading={!workflows && !workflowsError}
        users={users}
        labels={labels}
        onClose={() => setBulkOpen(false)}
        onApply={onBulkApply}
      />
    </div>
  )
}
