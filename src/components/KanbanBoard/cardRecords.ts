import { isOverdue } from '../../../shared/dates.ts'
import { depthLabelAt, modeOf, type Hierarchy, type IssueType } from '../../../shared/hierarchy.ts'
import type { Issue } from '../../../shared/issue.ts'
import type { ProjectSection } from '../../../shared/project.ts'
import { userInitials, type UserSummary } from '../../../shared/user.ts'
import { findStatus, type Workflow } from '../../../shared/workflow.ts'
import { formatDateOnly, formatDateOnlyLong } from '../../lib/dates'
import { issueDepths } from '../../features/issues/issueDepth'
import { sectionIdsByIssue } from '../../features/projects/placement'
import { columnFor, statusView } from '../../features/workflows/workflows'
import { UNASSIGNED_KEY } from './assignee'
import type { CardRecord } from './IssueCard'

/** The swimlane key of a card whose section isn't among the project's sections. */
export const UNKNOWN_SECTION_KEY = 'unknown'

/** Turns issues into the records the Kanban board and its card template work with. */
export function buildCardRecords(
  issues: Issue[],
  /** The hierarchies of every scheme the issues use. Null when they couldn't be loaded (cards then show no icon). */
  hierarchies: readonly Hierarchy[] | null,
  users: UserSummary[] | null,
  today: string,
  /**
   * The open project, its sections (each card's section is the one it has in this project) and its workflow
   * (the board's columns). `workflows` is every workflow, for items that belong to a project on another one.
   */
  project: { projectId: string; sections: ProjectSection[]; workflow: Workflow; workflows: Workflow[] | null },
): CardRecord[] {
  const typesById = new Map<string, IssueType>(
    (hierarchies ?? []).flatMap((hierarchy) =>
      hierarchy.levels.flatMap((level) => level.types.map((type) => [type.id, type] as const)),
    ),
  )
  // Type ids are unique across schemes, so a card's labels come from its own type's scheme.
  const labelled = (hierarchies ?? []).filter((h) => modeOf(h) === 'free' && (h.depthLabels?.length ?? 0) > 0)
  const schemeByType = new Map<string, Hierarchy>(
    labelled.flatMap((hierarchy) => hierarchy.levels.flatMap((level) => level.types.map((type) => [type.id, hierarchy] as const))),
  )
  const depths = labelled.length > 0 ? issueDepths(issues) : null
  const keysById = new Map(issues.map((i) => [i.id, i.key]))
  const usersById = new Map((users ?? []).map((u) => [u.id, u]))
  const sectionsById = new Map(project.sections.map((s) => [s.id, s]))
  const sectionOf = sectionIdsByIssue(issues, project.projectId)

  return issues.map((i) => {
    const type = typesById.get(i.typeId)
    const parentKey = i.parentId ? keysById.get(i.parentId) : undefined
    const assignee = i.assigneeId ? usersById.get(i.assigneeId) : undefined
    const overdue = isOverdue(i.dueDate, i.statusCategory, today)
    const section = sectionsById.get(sectionOf.get(i.id) ?? '')
    const labelScheme = schemeByType.get(i.typeId)
    const depthLabel = labelScheme && depths ? depthLabelAt(labelScheme, depths.get(i.id) ?? 0) : null
    return {
      id: i.id,
      code: i.key,
      title: i.title,
      description: i.description,
      columnId: columnFor(i, project.workflows, project.workflow),
      foreignStatus: findStatus(project.workflow, i.statusId) ? null : statusView(project.workflows, i).name,
      typeName: type?.name ?? null,
      typeIcon: type?.icon ?? null,
      typeColor: type?.color ?? null,
      parentCode: parentKey ?? null,
      depthLabel,
      assigneeKey: i.assigneeId ?? UNASSIGNED_KEY,
      assigneeName: i.assigneeId === null ? 'Unassigned' : (assignee?.name ?? 'Unknown user'),
      assigneeInitials: assignee ? userInitials(assignee.name, assignee.email) : null,
      sectionKey: section ? section.id : UNKNOWN_SECTION_KEY,
      sectionName: section ? section.name : 'Unknown section',
      priority: i.priority,
      dueDate: i.dueDate,
      dueLabel: i.dueDate ? `Due ${formatDateOnly(i.dueDate, today)}` : null,
      dueLongLabel: i.dueDate ? `Due ${formatDateOnlyLong(i.dueDate)}${overdue ? ', overdue' : ''}` : null,
      overdue,
    }
  })
}
