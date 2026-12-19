import { useEffect, useMemo, useRef } from 'react'
import {
  ColumnDirective,
  ColumnsDirective,
  KanbanComponent,
  type ActionEventArgs,
  type CardClickEventArgs,
  type DragEventArgs,
  type HeaderArgs,
  type QueryCellInfoEventArgs,
  type SwimlaneSettingsModel,
} from '@syncfusion/ej2-react-kanban'
import '@syncfusion/ej2-material3-theme/styles/kanban/index.css'
import { todayDateOnly } from '../../../shared/dates.ts'
import type { Issue } from '../../../shared/issue.ts'
import type { Hierarchy } from '../../../shared/hierarchy.ts'
import type { ProjectSection } from '../../../shared/project.ts'
import type { UserSummary } from '../../../shared/user.ts'
import type { Workflow } from '../../../shared/workflow.ts'
import { StatusDot } from '../../features/workflows/StatusBadge'
import { columnFor, dropStatus } from '../../features/workflows/workflows'
import { UNASSIGNED_KEY } from './assignee'
import { buildCardRecords, UNKNOWN_SECTION_KEY } from './cardRecords'
import IssueCard, { type CardRecord } from './IssueCard'
import SwimlaneHeader from './SwimlaneHeader'
import './KanbanBoard.scss'

interface KanbanBoardProps {
  issues: Issue[]
  /** The issue types of every scheme the issues use, for card icons. Null when they couldn't be loaded (cards then show no icon). */
  hierarchies: readonly Hierarchy[] | null
  /** For assignee names and initials. Null when the people couldn't be loaded. */
  users: UserSummary[] | null
  /** 'assignee' shows one swimlane per assignee, 'section' one per section of the project. */
  groupBy: 'none' | 'assignee' | 'section'
  /** The open project: each card's section is the one it has in this project. */
  projectId: string
  /** The open project's sections in order. */
  sections: ProjectSection[]
  /** The open project's workflow: one column per status, in order. */
  workflow: Workflow
  /** Every workflow, for items that belong to a project on another one. */
  workflows: Workflow[]
  /** Called after the user drags a card into another column, with the status to save. */
  onMoveIssue: (issueId: string, statusId: string) => void
  /** Called when a drop was refused: the card's own workflow has no status that fits the column. The card goes back. */
  onMoveRefused: (issueId: string, columnId: string) => void
  /** Called when a card is clicked. */
  onOpenIssue: (issueId: string) => void
  /** Cards can't be dragged (the project is archived). */
  readOnly?: boolean
}

/** Lanes sorted by name (case-insensitive), with Unassigned last. */
function sortLanes(lanes: HeaderArgs[]): HeaderArgs[] {
  const rank = (lane: HeaderArgs) => (lane.keyField === UNASSIGNED_KEY ? 1 : 0)
  return [...lanes].sort(
    (a, b) => rank(a) - rank(b) || a.textField.toLowerCase().localeCompare(b.textField.toLowerCase()),
  )
}

// Both kinds of lane render their name with SwimlaneHeader. Without a template Syncfusion writes the
// name with innerHTML, so a user or section name containing HTML would run as HTML. Never remove it.
const ASSIGNEE_LANES: SwimlaneSettingsModel = {
  keyField: 'assigneeKey',
  textField: 'assigneeName',
  allowDragAndDrop: false, // dragging a card between lanes must never reassign it
  showEmptyRow: false,
  template: SwimlaneHeader,
  sortComparer: sortLanes,
}

/** Section lanes in the project's section order, "Unknown section" last. */
function sectionLanes(sections: ProjectSection[]): SwimlaneSettingsModel {
  const order = new Map(sections.map((section, index) => [section.id, index]))
  const place = (lane: HeaderArgs) => order.get(String(lane.keyField)) ?? sections.length
  return {
    keyField: 'sectionKey',
    textField: 'sectionName',
    allowDragAndDrop: false, // dragging a card between lanes must never change its section
    showEmptyRow: false,
    template: SwimlaneHeader,
    sortComparer: (lanes: HeaderArgs[]) =>
      [...lanes].sort((a, b) => {
        const unknown = (lane: HeaderArgs) => (lane.keyField === UNKNOWN_SECTION_KEY ? 1 : 0)
        return unknown(a) - unknown(b) || place(a) - place(b)
      }),
  }
}

/**
 * Syncfusion names the hidden table headers and each card list after the raw column key, which is a status id
 * here. Give them the status name, as text. Only writes what differs, so it is safe to call as often as needed.
 */
function nameColumns(root: Element, names: ReadonlyMap<string, string>) {
  root.querySelectorAll<HTMLElement>('.e-content-table thead th').forEach((th) => {
    const name = names.get(th.id)
    if (name !== undefined && th.textContent !== name) th.textContent = name
  })
  root.querySelectorAll<HTMLElement>('.e-card-wrapper').forEach((list) => {
    const name = names.get(list.closest('[data-key]')?.getAttribute('data-key') ?? '')
    if (name !== undefined && list.getAttribute('aria-label') !== name) list.setAttribute('aria-label', name)
  })
}

/** Names a lane's toggle after the lane (Syncfusion names it after the raw key) and says whether it is open. */
function nameLaneToggle(row: Element, name: string | undefined) {
  const toggle = row.querySelector<HTMLElement>('.e-swimlane-row-expand, .e-swimlane-row-collapse')
  if (!toggle) return
  if (name) toggle.setAttribute('aria-label', name)
  toggle.setAttribute('aria-expanded', String(!toggle.classList.contains('e-swimlane-row-collapse')))
}

export default function KanbanBoard({
  issues,
  hierarchies,
  users,
  groupBy,
  projectId,
  sections,
  workflow,
  workflows,
  onMoveIssue,
  onMoveRefused,
  onOpenIssue,
  readOnly = false,
}: KanbanBoardProps) {
  const cards = useMemo<CardRecord[]>(
    () => buildCardRecords(issues, hierarchies, users, todayDateOnly(), { projectId, sections, workflow, workflows }),
    [issues, hierarchies, users, projectId, sections, workflow, workflows],
  )
  const swimlanes = useMemo(
    () => (groupBy === 'section' ? sectionLanes(sections) : groupBy === 'assignee' ? ASSIGNEE_LANES : null),
    [groupBy, sections],
  )
  // Lane key -> lane name, for naming the lane toggles after a lane is opened or closed.
  const laneNames = useMemo(
    () =>
      new Map(
        cards.map((card) =>
          groupBy === 'section' ? ([card.sectionKey, card.sectionName] as const) : ([card.assigneeKey, card.assigneeName] as const),
        ),
      ),
    [cards, groupBy],
  )
  const laneNamesRef = useRef(laneNames)
  useEffect(() => {
    laneNamesRef.current = laneNames
  }, [laneNames])

  // Cards per column (status id).
  const counts = useMemo(() => {
    const result: Record<string, number> = Object.fromEntries(workflow.statuses.map((status) => [status.id, 0]))
    cards.forEach((card) => { result[card.columnId] = (result[card.columnId] ?? 0) + 1 })
    return result
  }, [cards, workflow])
  // Column id -> status name, for naming the hidden table headers and card lists (see onDataBound).
  const columnNames = useMemo(() => new Map(workflow.statuses.map((status) => [status.id, status.name])), [workflow])

  // Syncfusion does not re-render header templates after a drag, so refresh the board when the counts change.
  // The header template is created once, so it reads the latest counts from a ref.
  const boardRef = useRef<KanbanComponent>(null)
  const countsRef = useRef(counts)
  useEffect(() => {
    if (countsRef.current === counts) return
    countsRef.current = counts
    boardRef.current?.refresh()
  }, [counts])

  // Column templates keep their identity while the columns are unchanged. Syncfusion's React wrapper compares
  // function props by identity, so a new function on every render makes it rebuild the board, and a rebuild
  // sets the hidden header and card list names back to the raw status id. The key is the columns' content, so
  // a refetch that returns equal columns keeps the same functions.
  const columnsKey = workflow.statuses.map((status) => `${status.id}:${status.name}:${status.color}`).join('|')
  const columnTemplates = useMemo(
    () =>
      workflow.statuses.map((status) => () => (
        <div className="column-header">
          <StatusDot color={status.color} />
          <span className="column-header__title">{status.name}</span>
          <span className="column-header__count">{countsRef.current[status.id] ?? 0}</span>
        </div>
      )),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by the columns' content, not the workflow object
    [columnsKey],
  )

  // A redraw that doesn't fire dataBound puts the raw status ids back as names. Watch the board and name them
  // again. nameColumns only writes what differs, so this settles.
  const boardKey = `${groupBy}|${columnsKey}`
  useEffect(() => {
    const root = boardRef.current?.element
    if (!root) return
    const observer = new MutationObserver(() => nameColumns(root, columnNames))
    observer.observe(root, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [boardKey, columnNames])

  function onQueryCellInfo(args: QueryCellInfoEventArgs) {
    if (args.requestType === 'swimlaneRow') nameLaneToggle(args.element, args.data?.[0]?.textField)
  }

  // The latest issues and workflows, for the drag handlers.
  const issuesRef = useRef(issues)
  const workflowsRef = useRef(workflows)
  useEffect(() => {
    issuesRef.current = issues
    workflowsRef.current = workflows
  }, [issues, workflows])

  /** The status to write for a dragged record, or null when its own workflow has no status that fits. */
  function statusFor(record: Record<string, unknown>): string | null {
    const issue = issuesRef.current.find((candidate) => candidate.id === record.id)
    return issue ? dropStatus(issue, String(record.columnId), workflowsRef.current, workflow) : null
  }

  function onDragStop(args: DragEventArgs) {
    for (const record of args.data) {
      const issue = issuesRef.current.find((candidate) => candidate.id === record.id)
      if (!issue) {
        args.cancel = true
        return
      }
      const target = String(record.columnId)
      // Dropped where it already is: nothing to save.
      if (target === columnFor(issue, workflowsRef.current, workflow)) {
        args.cancel = true
        return
      }
      if (statusFor(record) === null) {
        args.cancel = true
        onMoveRefused(issue.id, target)
        return
      }
    }
  }

  function onDataBound() {
    if (boardRef.current?.element) nameColumns(boardRef.current.element, columnNames)
  }

  function onActionComplete(args: ActionEventArgs) {
    if (args.requestType === 'rowExpandCollapse') {
      // The toggle's state changed: say so, and keep its name.
      boardRef.current?.element
        .querySelectorAll('tr.e-swimlane-row')
        .forEach((row) => nameLaneToggle(row, laneNamesRef.current.get(row.getAttribute('data-key') ?? '')))
      return
    }
    // Fired after a card is dropped in a different column.
    if (args.requestType !== 'cardChanged') return
    args.changedRecords?.forEach((record) => {
      const statusId = statusFor(record)
      if (statusId !== null) onMoveIssue(record.id, statusId)
    })
  }

  function onCardClick(args: CardClickEventArgs) {
    const card = args.data as unknown as CardRecord
    onOpenIssue(card.id)
  }

  function onCardDoubleClick(args: CardClickEventArgs) {
    // Syncfusion's built-in edit dialog does not match the app; issue details open in a SidePanel instead (see onCardClick).
    args.cancel = true
  }

  return (
    <div className="kanban-board" style={{ '--board-columns': workflow.statuses.length } as React.CSSProperties}>
      <KanbanComponent
        // A new board for each kind of lane, and when a column is added, removed, renamed or recoloured:
        // Syncfusion doesn't reliably redraw when they change.
        key={boardKey}
        ref={boardRef}
        id="issue-board"
        keyField="columnId"
        dataSource={cards}
        height="100%"
        allowDragAndDrop={!readOnly}
        {...(swimlanes ? { swimlaneSettings: swimlanes } : {})}
        queryCellInfo={onQueryCellInfo}
        cardSettings={{ headerField: 'id', contentField: 'title', template: IssueCard }}
        dragStop={onDragStop}
        dataBound={onDataBound}
        actionComplete={onActionComplete}
        cardClick={onCardClick}
        cardDoubleClick={onCardDoubleClick}
      >
        <ColumnsDirective>
          {workflow.statuses.map((status, index) => (
            <ColumnDirective
              key={status.id}
              headerText={status.name}
              keyField={status.id}
              allowToggle={false}
              showItemCount={false}
              // Keep the template on every column: without one Syncfusion writes headerText with innerHTML, and
              // a status name is text the user typed, so HTML in it would run. Never remove it.
              template={columnTemplates[index]}
            />
          ))}
        </ColumnsDirective>
      </KanbanComponent>
    </div>
  )
}
