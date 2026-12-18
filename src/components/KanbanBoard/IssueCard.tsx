import { UserCircleIcon } from '@phosphor-icons/react'
import type { IssueTypeIconName } from '../../../shared/hierarchy.ts'
import type { IssueStatus } from '../../../shared/issue.ts'
import IssueTypeIcon from '../../features/hierarchy/IssueTypeIcon'

// The shape Syncfusion works with. `id` is the card's unique field (cardSettings.headerField).
export interface CardRecord {
  id: string
  code: string // e.g. BRK-12 (not named `key`: React reserves that prop name)
  title: string
  description: string | null
  status: IssueStatus
  /** Type name, icon and color. Null when the hierarchy couldn't be loaded. */
  typeName: string | null
  typeIcon: IssueTypeIconName | null
  typeColor: string | null
  /** The parent's key (e.g. BRK-3), or null when the issue has no parent. */
  parentCode: string | null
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
      <div className="issue-card__title">{card.title}</div>
      <div className="issue-card__footer">
        <span className="issue-card__meta">
          {card.typeIcon && card.typeColor && (
            <IssueTypeIcon icon={card.typeIcon} color={card.typeColor} label={card.typeName ?? undefined} />
          )}
          <span className="issue-card__key">{card.code}</span>
        </span>
        <span className="issue-card__assignee">
          <UserCircleIcon size={18} />
          Unassigned
        </span>
      </div>
    </div>
  )
}
