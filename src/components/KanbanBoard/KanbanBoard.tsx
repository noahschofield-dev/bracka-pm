import { useEffect, useMemo, useRef } from 'react'
import {
  ColumnDirective,
  ColumnsDirective,
  KanbanComponent,
  type ActionEventArgs,
  type CardClickEventArgs,
  type HeaderArgs,
  type SwimlaneSettingsModel,
} from '@syncfusion/ej2-react-kanban'
import '@syncfusion/ej2-material3-theme/styles/kanban/index.css'
import { todayDateOnly } from '../../../shared/dates.ts'
import { ISSUE_STATUS_LABELS, ISSUE_STATUSES, type Issue, type IssueStatus } from '../../../shared/issue.ts'
import type { Hierarchy } from '../../../shared/hierarchy.ts'
import type { UserSummary } from '../../../shared/user.ts'
import { UNASSIGNED_KEY } from './assignee'
import { buildCardRecords } from './cardRecords'
import IssueCard, { type CardRecord } from './IssueCard'
import './KanbanBoard.scss'

interface KanbanBoardProps {
  issues: Issue[]
  /** The issue types, for card icons. Null when it couldn't be loaded (cards then show no icon). */
  hierarchy: Hierarchy | null
  /** For assignee names and initials. Null when the people couldn't be loaded. */
  users: UserSummary[] | null
  /** 'assignee' shows one swimlane per assignee. */
  groupBy: 'none' | 'assignee'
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

const SWIMLANES: SwimlaneSettingsModel = {
  keyField: 'assigneeKey',
  textField: 'assigneeName',
  allowDragAndDrop: false, // dragging a card between lanes must never reassign it
  showEmptyRow: false,
  sortComparer: sortLanes,
}

export default function KanbanBoard({
  issues,
  hierarchy,
  users,
  groupBy,
  onMoveIssue,
  onOpenIssue,
  readOnly = false,
}: KanbanBoardProps) {
  const cards = useMemo<CardRecord[]>(
    () => buildCardRecords(issues, hierarchy, users, todayDateOnly()),
    [issues, hierarchy, users],
  )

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

  // Syncfusion may not redraw when swimlanes are switched on or off, so refresh after the change.
  const groupByRef = useRef(groupBy)
  useEffect(() => {
    if (groupByRef.current === groupBy) return
    groupByRef.current = groupBy
    boardRef.current?.refresh()
  }, [groupBy])

  function onActionComplete(args: ActionEventArgs) {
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
        ref={boardRef}
        id="issue-board"
        keyField="status"
        dataSource={cards}
        height="100%"
        allowDragAndDrop={!readOnly}
        {...(groupBy === 'assignee' ? { swimlaneSettings: SWIMLANES } : {})}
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
