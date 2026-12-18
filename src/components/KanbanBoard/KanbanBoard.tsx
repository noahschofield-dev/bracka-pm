import { useEffect, useMemo, useRef } from 'react'
import {
  ColumnDirective,
  ColumnsDirective,
  KanbanComponent,
  type ActionEventArgs,
  type CardClickEventArgs,
} from '@syncfusion/ej2-react-kanban'
import '@syncfusion/ej2-material3-theme/styles/kanban/index.css'
import {
  ISSUE_STATUS_LABELS,
  ISSUE_STATUSES,
  issueKey,
  type Issue,
  type IssueStatus,
} from '../../../shared/issue.ts'
import type { Hierarchy, IssueType } from '../../../shared/hierarchy.ts'
import IssueCard, { type CardRecord } from './IssueCard'
import './KanbanBoard.scss'

interface KanbanBoardProps {
  issues: Issue[]
  /** The issue types, for card icons. Null when it couldn't be loaded (cards then show no icon). */
  hierarchy: Hierarchy | null
  /** Called after the user drags a card into another column. */
  onMoveIssue: (issueId: string, status: IssueStatus) => void
  /** Called when a card is clicked. */
  onOpenIssue: (issueId: string) => void
}

export default function KanbanBoard({ issues, hierarchy, onMoveIssue, onOpenIssue }: KanbanBoardProps) {
  const cards = useMemo<CardRecord[]>(() => {
    const typesById = new Map<string, IssueType>(
      (hierarchy?.levels ?? []).flatMap((level) => level.types.map((type) => [type.id, type] as const)),
    )
    const numbersById = new Map(issues.map((i) => [i.id, i.number]))
    return issues.map((i) => {
      const type = typesById.get(i.typeId)
      const parentNumber = i.parentId ? numbersById.get(i.parentId) : undefined
      return {
        id: i.id,
        code: issueKey(i.number),
        title: i.title,
        description: i.description,
        status: i.status,
        typeName: type?.name ?? null,
        typeIcon: type?.icon ?? null,
        typeColor: type?.color ?? null,
        parentCode: parentNumber === undefined ? null : issueKey(parentNumber),
      }
    })
  }, [issues, hierarchy])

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
