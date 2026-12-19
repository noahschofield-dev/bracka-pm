// Changing the hierarchy scheme a project uses. The caller runs these inside withHierarchyLock.
import { asc, eq, sql } from 'drizzle-orm'
import type { TypeMap, TypeUsage } from '../../shared/hierarchy.ts'
import { hierarchyLevel, issue, issueType, project } from '../db/schema.ts'
import type { Executor } from '../hierarchy/queries.ts'
import { HierarchyRuleError, ruleError, type Tx } from '../hierarchy/rules.ts'
import { checkTypeMapping, loadScheme } from '../hierarchy/schemes.ts'
import { archivedMessage } from './rules.ts'

/** The types the project's own issues use, with counts, ordered by level and then type position. */
export async function projectTypeUsage(executor: Executor, projectId: string): Promise<TypeUsage[]> {
  return executor
    .select({ typeId: issueType.id, name: issueType.name, count: sql<number>`count(*)::int` })
    .from(issue)
    .innerJoin(issueType, eq(issueType.id, issue.typeId))
    .innerJoin(hierarchyLevel, eq(hierarchyLevel.id, issueType.levelId))
    .where(eq(issue.projectId, projectId))
    .groupBy(issueType.id, issueType.name, hierarchyLevel.position, issueType.position)
    .orderBy(asc(hierarchyLevel.position), asc(issueType.position))
}

/**
 * Switches a project to another scheme, replacing the type of every one of its issues in one
 * statement. Refused (nothing written) when a type isn't mapped or a parent link would break.
 */
export async function switchProjectScheme(
  tx: Tx,
  projectId: string,
  input: { schemeId: string; typeMap?: TypeMap },
): Promise<void> {
  const [current] = await tx.select().from(project).where(eq(project.id, projectId))
  if (!current) throw new HierarchyRuleError('Not found', { status: 404 })
  if (current.archivedAt) throw ruleError(archivedMessage(current.name))
  const target = await loadScheme(tx, input.schemeId)
  if (!target) throw ruleError('Scheme not found', 'schemeId')
  if (current.schemeId === target.id) return

  const usage = await projectTypeUsage(tx, projectId)
  const mapping = await checkTypeMapping(tx, {
    usage,
    childWhere: sql`c.project_id = ${projectId}::uuid`,
    depthScope: { within: sql`i.project_id = ${projectId}::uuid`, rootDepth: 0 },
    target,
    typeMap: input.typeMap,
    action: `Can't switch ${current.name} to "${target.name}"`,
  })

  if (mapping.size > 0) {
    // Lock in id order, like the bulk edit, so the two can't deadlock.
    await tx.select({ id: issue.id }).from(issue).where(eq(issue.projectId, projectId)).orderBy(asc(issue.id)).for('update')
    const values = sql.join(
      [...mapping].map(([oldId, newId]) => sql`(${oldId}::uuid, ${newId}::uuid)`),
      sql`, `,
    )
    // updated_at is left alone: this isn't an edit of the issue.
    await tx.execute(sql`
      update issue
      set type_id = m.new_id
      from (values ${values}) as m(old_id, new_id)
      where issue.project_id = ${projectId}::uuid and issue.type_id = m.old_id
    `)
  }
  await tx.update(project).set({ schemeId: target.id, updatedAt: new Date() }).where(eq(project.id, projectId))
}
