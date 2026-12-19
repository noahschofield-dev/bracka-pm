import { UserCircleIcon } from '@phosphor-icons/react'
import type { IssueTypeIconName } from '../../../shared/hierarchy.ts'
import { ISSUE_PRIORITY_LABELS, type IssuePriority } from '../../../shared/issue.ts'
import IssueTypeIcon from '../../features/hierarchy/IssueTypeIcon'
import PriorityIcon from '../../features/issues/PriorityIcon'
import { UNASSIGNED_KEY } from './assignee'
import UserAvatar from '../UserAvatar/UserAvatar'

// The shape Syncfusion works with. `id` is the card's unique field (cardSettings.headerField).
export interface CardRecord {
  id: string
  code: string // e.g. BRK-12 (not named `key`: React reserves that prop name)
  title: string
  description: string | null
  /** The id of the board column (a status of the open project's workflow) the card is drawn in. The board's keyField. */
  columnId: string
  /** The card's own status name when that status isn't one of the board's columns (it belongs to a project on another workflow), else null. */
  foreignStatus: string | null
  /** Type name, icon and color. Null when the hierarchy couldn't be loaded. */
  typeName: string | null
  typeIcon: IssueTypeIconName | null
  typeColor: string | null
  /** The parent's key (e.g. BRK-3), or null when the issue has no parent. */
  parentCode: string | null
  /** The label of the card's depth in a free scheme (e.g. "Review"), or null. */
  depthLabel: string | null
  /** The assignee's user id, or 'unassigned'. Swimlanes group on this. */
  assigneeKey: string
  /** The assignee's name, "Unassigned", or "Unknown user". */
  assigneeName: string
  /** Initials of a known assignee. Null when unassigned or the user is unknown (the card shows "?"). */
  assigneeInitials: string | null
  /** The id of the section the card is in (in the open project), or 'unknown'. Section swimlanes group on this. */
  sectionKey: string
  /** The section's name, or "Unknown section". */
  sectionName: string
  priority: IssuePriority
  dueDate: string | null
  /** Short text such as "Due 17 Dec". */
  dueLabel: string | null
  /** Screen reader text such as "Due 17 Dec 2026, overdue". */
  dueLongLabel: string | null
  overdue: boolean
}

/** The card template for the board. */
export default function IssueCard(card: CardRecord) {
  return (
    <div className="issue-card">
      {card.parentCode && (
        <div className="issue-card__parent" aria-label={`Parent ${card.parentCode}`}>
          {card.parentCode}
        </div>
      )}
      {card.depthLabel && (
        <div className="issue-card__depth">
          {card.typeName ? `${card.depthLabel} · ${card.typeName}` : card.depthLabel}
        </div>
      )}
      <div className="issue-card__title">{card.title}</div>
      {card.foreignStatus && <div className="issue-card__status">Status: {card.foreignStatus}</div>}
      <div className="issue-card__footer">
        <span className="issue-card__meta">
          {card.typeIcon && card.typeColor && (
            <IssueTypeIcon icon={card.typeIcon} color={card.typeColor} label={card.depthLabel ? undefined : (card.typeName ?? undefined)} />
          )}
          <span className="issue-card__key">{card.code}</span>
          <PriorityIcon priority={card.priority} label={`${ISSUE_PRIORITY_LABELS[card.priority]} priority`} />
          {card.dueLabel && (
            <span className={`issue-card__due${card.overdue ? ' is-overdue' : ''}`} aria-label={card.dueLongLabel ?? undefined}>
              {card.dueLabel}
            </span>
          )}
        </span>
        {card.assigneeKey !== UNASSIGNED_KEY ? (
          <UserAvatar
            name={card.assigneeName}
            email=""
            label={`Assignee: ${card.assigneeName}`}
            text={card.assigneeInitials ?? '?'}
          />
        ) : (
          <span className="issue-card__assignee">
            <UserCircleIcon size={18} />
            Unassigned
          </span>
        )}
      </div>
    </div>
  )
}
