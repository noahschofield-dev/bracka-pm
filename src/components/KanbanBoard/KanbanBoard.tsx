import { useEffect, useMemo, useRef } from 'react'
import {
  ColumnDirective,
  ColumnsDirective,
  KanbanComponent,
  type ActionEventArgs,
  type CardClickEventArgs,
  type HeaderArgs,
  type QueryCellInfoEventArgs,
  type SwimlaneSettingsModel,
} from '@syncfusion/ej2-react-kanban'
import '@syncfusion/ej2-material3-theme/styles/kanban/index.css'
import { todayDateOnly } from '../../../shared/dates.ts'
import { ISSUE_STATUS_LABELS, ISSUE_STATUSES, type Issue, type IssueStatus } from '../../../shared/issue.ts'
import type { Hierarchy } from '../../../shared/hierarchy.ts'
import type { ProjectSection } from '../../../shared/project.ts'
import type { UserSummary } from '../../../shared/user.ts'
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
  /** Called after the user drags a card into another column. */
  onMoveIssue: (issueId: string, status: IssueStatus) => void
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
  onMoveIssue,
  onOpenIssue,
  readOnly = false,
}: KanbanBoardProps) {
  const cards = useMemo<CardRecord[]>(
    () => buildCardRecords(issues, hierarchies, users, todayDateOnly(), { projectId, sections }),
    [issues, hierarchies, users, projectId, sections],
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

  const counts = useMemo(() => {
    const result: Record<IssueStatus, number> = { todo: 0, in_progress: 0, done: 0 }
    issues.forEach((issue) => { result[issue.status] += 1 })
    return result
  }, [issues])

  // Syncfusion does not re-render header templates after a drag, so refresh the board when the counts change.
  // The header template is created once, so it reads the latest counts from a ref.
  const boardRef = useRef<KanbanComponent>(null)
  const countsRef = useRef(counts)
  useEffect(() => {
    if (countsRef.current === counts) return
    countsRef.current = counts
    boardRef.current?.refresh()
  }, [counts])

  function onQueryCellInfo(args: QueryCellInfoEventArgs) {
    if (args.requestType === 'swimlaneRow') nameLaneToggle(args.element, args.data?.[0]?.textField)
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
    args.changedRecords?.forEach((record) => onMoveIssue(record.id, record.status))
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
    <div className="kanban-board">
      <KanbanComponent
        // A new board for each kind of lane: Syncfusion doesn't reliably redraw when they change.
        key={groupBy}
        ref={boardRef}
        id="issue-board"
        keyField="status"
        dataSource={cards}
        height="100%"
        allowDragAndDrop={!readOnly}
        {...(swimlanes ? { swimlaneSettings: swimlanes } : {})}
        queryCellInfo={onQueryCellInfo}
        cardSettings={{ headerField: 'id', contentField: 'title', template: IssueCard }}
        actionComplete={onActionComplete}
        cardClick={onCardClick}
        cardDoubleClick={onCardDoubleClick}
      >
        <ColumnsDirective>
          {ISSUE_STATUSES.map((status) => (
            <ColumnDirective
              key={status}
              headerText={ISSUE_STATUS_LABELS[status]}
              keyField={status}
              allowToggle={false}
              showItemCount={false}
              template={() => (
                <div className="column-header">
                  <span className="column-header__title">{ISSUE_STATUS_LABELS[status]}</span>
                  <span className="column-header__count">{countsRef.current[status]}</span>
                </div>
              )}
            />
          ))}
        </ColumnsDirective>
      </KanbanComponent>
    </div>
  )
}
