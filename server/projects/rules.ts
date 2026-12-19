// Project rules: archived projects are read-only, keys are unique (current and retired),
// numbers are handed out from the project's counter, and a subtree can move between projects.
// Callers run these inside withHierarchyLock where the spec says so.
import { and, asc, eq, inArray, isNotNull, ne, sql, type SQL } from 'drizzle-orm'
import type { MoveToProjectBody } from '../../shared/issue.ts'
import { issueKey } from '../../shared/issue.ts'
import { hierarchyLevel, issue, issueKeyAlias, issueProject, issueType, project, projectKeyAlias, workflowStatus } from '../db/schema.ts'
import type { Executor } from '../hierarchy/queries.ts'
import { HierarchyRuleError, type Tx } from '../hierarchy/rules.ts'
import { checkTypeMapping, loadScheme } from '../hierarchy/schemes.ts'
import type { WorkflowStatus } from '../../shared/workflow.ts'
import { checkStatusMapping, loadWorkflow, replaceStatuses } from '../workflows/workflows.ts'
import { firstSectionId } from './sections.ts'

export const archivedMessage = (name: string) => `${name} is archived, so it can't be changed. Restore it first.`

function ruleError(message: string, field?: string): HierarchyRuleError {
  return new HierarchyRuleError(message, { field })
}

/** The project must exist and not be archived. `field` names the request field in the error. */
export async function assertProjectActive(executor: Executor, projectId: string, field?: string): Promise<void> {
  const [found] = await executor
    .select({ name: project.name, archivedAt: project.archivedAt })
    .from(project)
    .where(eq(project.id, projectId))
  if (!found) throw ruleError('Project not found', field)
  if (found.archivedAt) throw ruleError(archivedMessage(found.name), field)
}

/** Refuses when any of these issues is in an archived project. Ids that don't exist are ignored. */
export async function assertIssuesWritable(executor: Executor, ids: string[]): Promise<void> {
  if (ids.length === 0) return
  const [archived] = await executor
    .select({ name: project.name })
    .from(issue)
    .innerJoin(project, eq(project.id, issue.projectId))
    .where(and(inArray(issue.id, ids), isNotNull(project.archivedAt)))
    .limit(1)
  if (archived) throw ruleError(archivedMessage(archived.name))
}

/** I7: a key can't be the current or retired key of another project. `key` is already upper case. */
export async function assertKeyAvailable(executor: Executor, key: string, projectId?: string): Promise<void> {
  const [current] = await executor
    .select({ name: project.name })
    .from(project)
    .where(projectId ? and(eq(project.key, key), ne(project.id, projectId)) : eq(project.key, key))
  if (current) throw ruleError(`The key "${key}" is already used by ${current.name}.`, 'key')

  const [retired] = await executor
    .select({ name: project.name })
    .from(projectKeyAlias)
    .innerJoin(project, eq(project.id, projectKeyAlias.projectId))
    .where(
      projectId
        ? and(eq(projectKeyAlias.key, key), ne(projectKeyAlias.projectId, projectId))
        : eq(projectKeyAlias.key, key),
    )
  if (retired) {
    throw ruleError(
      `The key "${key}" used to belong to ${retired.name}, and its old links still use it. Choose another key.`,
      'key',
    )
  }
}

/**
 * Reserves `count` numbers in the project and returns the first. One UPDATE, so it takes the
 * project's row lock and rolls back with the transaction. It leaves `updated_at` alone.
 */
export async function allocateNumbers(executor: Executor, projectId: string, count: number): Promise<number> {
  const [row] = await executor
    .update(project)
    .set({ nextNumber: sql`${project.nextNumber} + ${count}` })
    .where(eq(project.id, projectId))
    .returning({ nextNumber: project.nextNumber })
  if (!row) throw ruleError('Project not found', 'projectId')
  return row.nextNumber - count
}

/**
 * Moves an issue and all its descendants to another project, in the caller's transaction (which
 * holds the hierarchy lock). Returns the moved ids, root first. Ranks don't change.
 */
export async function moveSubtreeToProject(tx: Tx, id: string, body: MoveToProjectBody): Promise<string[]> {
  const [current] = await tx
    .select({
      id: issue.id,
      number: issue.number,
      parentId: issue.parentId,
      depth: issue.depth,
      projectId: issue.projectId,
      projectKey: project.key,
      projectName: project.name,
      schemeId: project.schemeId,
      workflowId: project.workflowId,
      archivedAt: project.archivedAt,
    })
    .from(issue)
    .innerJoin(project, eq(project.id, issue.projectId))
    .where(eq(issue.id, id))
  if (!current) throw new HierarchyRuleError('Not found', { status: 404 })
  if (current.archivedAt) throw ruleError(archivedMessage(current.projectName))

  const [target] = await tx.select().from(project).where(eq(project.id, body.projectId))
  if (!target) throw ruleError('Project not found', 'projectId')
  if (target.archivedAt) throw ruleError(archivedMessage(target.name), 'projectId')

  const key = issueKey(current.projectKey, current.number)
  if (target.id === current.projectId) throw ruleError(`${key} is already in ${current.projectName}.`, 'projectId')

  if (current.parentId && body.detach !== true) {
    const [parent] = await tx
      .select({ number: issue.number })
      .from(issue)
      .where(eq(issue.id, current.parentId))
    const parentKey = parent ? issueKey(current.projectKey, parent.number) : 'its parent'
    throw ruleError(
      `${key} is under ${parentKey}, which stays in ${current.projectName}. Moving it removes that link.`,
      'detach',
    )
  }

  // The whole subtree (read through `path`), ordered by depth and then rank so the root gets the lowest number.
  const tree = await tx.execute<{ id: string }>(sql`
    select i.id
    from issue i
    where i.id = ${id}::uuid or i.path @> array[${id}::uuid]
    order by i.depth, i.rank collate "C", i.id
  `)
  const ids = tree.rows.map((row) => row.id)

  // Another scheme: every type in the subtree must be mapped. The root's own parent link is cut by
  // the move, so it isn't checked.
  let typeValues: SQL | null = null
  if (target.schemeId !== current.schemeId) {
    const targetScheme = await loadScheme(tx, target.schemeId)
    if (!targetScheme) throw new Error('A project has no scheme')
    const usage = await tx
      .select({ typeId: issueType.id, name: issueType.name, count: sql<number>`count(*)::int` })
      .from(issue)
      .innerJoin(issueType, eq(issueType.id, issue.typeId))
      .innerJoin(hierarchyLevel, eq(hierarchyLevel.id, issueType.levelId))
      .where(inArray(issue.id, ids))
      .groupBy(issueType.id, issueType.name, hierarchyLevel.position, issueType.position)
      .orderBy(asc(hierarchyLevel.position), asc(issueType.position))
    const subtree = sql.join(
      ids.map((issueId) => sql`${issueId}::uuid`),
      sql`, `,
    )
    const mapping = await checkTypeMapping(tx, {
      usage,
      childWhere: sql`c.id <> ${id}::uuid and c.id in (${subtree})`,
      depthScope: { within: sql`i.id = ${id}::uuid or i.path @> array[${id}::uuid]`, rootDepth: current.depth },
      target: targetScheme,
      typeMap: body.typeMap,
      action: `Can't move ${key} to ${target.name}`,
    })
    typeValues = sql.join(
      [...mapping].map(([oldId, newId]) => sql`(${oldId}::uuid, ${newId}::uuid)`),
      sql`, `,
    )
  }

  // Another workflow: every status in the subtree must be mapped. With the same workflow the
  // statuses and completed dates stay as they are.
  let statusMapping: Map<string, WorkflowStatus> | null = null
  if (target.workflowId !== current.workflowId) {
    const targetWorkflow = await loadWorkflow(tx, target.workflowId)
    if (!targetWorkflow) throw new Error('A project has no workflow')
    const used = await tx
      .select({ statusId: workflowStatus.id, name: workflowStatus.name, category: workflowStatus.category, count: sql<number>`count(*)::int` })
      .from(issue)
      .innerJoin(workflowStatus, eq(workflowStatus.id, issue.statusId))
      .where(inArray(issue.id, ids))
      .groupBy(workflowStatus.id, workflowStatus.name, workflowStatus.category, workflowStatus.position)
      .orderBy(asc(workflowStatus.position))
    statusMapping = checkStatusMapping({ usage: used, target: targetWorkflow, statusMap: body.statusMap })
  }

  // Lock in id order, like the bulk edit, so the two can't deadlock.
  await tx.select({ id: issue.id }).from(issue).where(inArray(issue.id, ids)).orderBy(asc(issue.id)).for('update')

  const oldNumbers = await tx
    .select({ id: issue.id, number: issue.number })
    .from(issue)
    .where(inArray(issue.id, ids))
  await tx.insert(issueKeyAlias).values(
    oldNumbers.map((row) => ({ projectId: current.projectId, number: row.number, issueId: row.id })),
  )

  // The root's section and rank in the target. If it was already an extra item there, that
  // placement becomes its home placement. Memberships in other projects stay.
  let sectionId: string
  let takenRank: string | null = null
  const [placement] = await tx
    .select({ sectionId: issueProject.sectionId, rank: issueProject.rank })
    .from(issueProject)
    .where(and(eq(issueProject.issueId, id), eq(issueProject.projectId, target.id)))
  if (placement) {
    await tx.delete(issueProject).where(and(eq(issueProject.issueId, id), eq(issueProject.projectId, target.id)))
    sectionId = placement.sectionId
    takenRank = placement.rank
  } else {
    sectionId = await firstSectionId(tx, target.id)
  }

  const first = await allocateNumbers(tx, target.id, ids.length)
  const values = sql.join(
    ids.map((issueId, index) => sql`(${issueId}::uuid, ${first + index}::int)`),
    sql`, `,
  )
  await tx.execute(sql`
    update issue
    set project_id = ${target.id}::uuid,
        number = v.number,
        updated_at = now(),
        type_id = ${
          typeValues
            ? sql`coalesce((select m.new_id from (values ${typeValues}) as m(old_id, new_id) where m.old_id = issue.type_id), issue.type_id)`
            : sql`issue.type_id`
        },
        parent_id = case when issue.id = ${id}::uuid then null else issue.parent_id end,
        path = issue.path[(${current.depth}::int + 1):],
        depth = issue.depth - ${current.depth}::int,
        section_id = case when issue.id = ${id}::uuid then ${sectionId}::uuid else issue.section_id end,
        rank = case when issue.id = ${id}::uuid and ${takenRank}::text is not null then ${takenRank}::text else issue.rank end
    from (values ${values}) as v(id, number)
    where issue.id = v.id
  `)
  if (statusMapping) {
    const moved = sql.join(
      ids.map((issueId) => sql`${issueId}::uuid`),
      sql`, `,
    )
    await replaceStatuses(tx, sql`issue.id in (${moved})`, statusMapping)
  }
  return ids
}
