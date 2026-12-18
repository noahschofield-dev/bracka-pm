import { isOverdue } from '../../../shared/dates.ts'
import type { Hierarchy, IssueType } from '../../../shared/hierarchy.ts'
import { issueKey, type Issue } from '../../../shared/issue.ts'
import { userInitials, type UserSummary } from '../../../shared/user.ts'
import { formatDateOnly, formatDateOnlyLong } from '../../lib/dates'
import { UNASSIGNED_KEY } from './assignee'
import type { CardRecord } from './IssueCard'

/** Turns issues into the records the Kanban board and its card template work with. */
export function buildCardRecords(
  issues: Issue[],
  hierarchy: Hierarchy | null,
  users: UserSummary[] | null,
  today: string,
): CardRecord[] {
  const typesById = new Map<string, IssueType>(
    (hierarchy?.levels ?? []).flatMap((level) => level.types.map((type) => [type.id, type] as const)),
  )
  const numbersById = new Map(issues.map((i) => [i.id, i.number]))
  const usersById = new Map((users ?? []).map((u) => [u.id, u]))

  return issues.map((i) => {
    const type = typesById.get(i.typeId)
    const parentNumber = i.parentId ? numbersById.get(i.parentId) : undefined
    const assignee = i.assigneeId ? usersById.get(i.assigneeId) : undefined
    const overdue = isOverdue(i.dueDate, i.status, today)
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
      assigneeKey: i.assigneeId ?? UNASSIGNED_KEY,
      assigneeName: i.assigneeId === null ? 'Unassigned' : (assignee?.name ?? 'Unknown user'),
      assigneeInitials: assignee ? userInitials(assignee.name, assignee.email) : null,
      priority: i.priority,
      dueDate: i.dueDate,
      dueLabel: i.dueDate ? `Due ${formatDateOnly(i.dueDate, today)}` : null,
      dueLongLabel: i.dueDate ? `Due ${formatDateOnlyLong(i.dueDate)}${overdue ? ', overdue' : ''}` : null,
      overdue,
    }
  })
}
