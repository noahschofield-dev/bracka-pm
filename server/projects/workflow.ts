// Changing the workflow a project uses. The caller runs these inside withHierarchyLock.
import { asc, eq, sql } from 'drizzle-orm'
import type { StatusMap, StatusUsage } from '../../shared/workflow.ts'
import { issue, project, workflowStatus } from '../db/schema.ts'
import type { Executor } from '../hierarchy/queries.ts'
import { HierarchyRuleError, ruleError, type Tx } from '../hierarchy/rules.ts'
import { checkStatusMapping, loadWorkflow, replaceStatuses } from '../workflows/workflows.ts'
import { archivedMessage } from './rules.ts'

/** The statuses the project's own issues use (not its extra items), with counts, in status order. */
export async function projectStatusUsage(executor: Executor, projectId: string): Promise<StatusUsage[]> {
  return executor
    .select({ statusId: workflowStatus.id, name: workflowStatus.name, category: workflowStatus.category, count: sql<number>`count(*)::int` })
    .from(issue)
    .innerJoin(workflowStatus, eq(workflowStatus.id, issue.statusId))
    .where(eq(issue.projectId, projectId))
    .groupBy(workflowStatus.id, workflowStatus.name, workflowStatus.category, workflowStatus.position)
    .orderBy(asc(workflowStatus.position))
}

/**
 * Switches a project to another workflow, replacing the status of every one of its own issues in
 * one statement. Refused (nothing written) when a status in use isn't mapped. Extra items from
 * other projects keep their status.
 */
export async function switchProjectWorkflow(
  tx: Tx,
  projectId: string,
  input: { workflowId: string; statusMap?: StatusMap },
): Promise<void> {
  const [current] = await tx.select().from(project).where(eq(project.id, projectId))
  if (!current) throw new HierarchyRuleError('Not found', { status: 404 })
  if (current.archivedAt) throw ruleError(archivedMessage(current.name))
  const target = await loadWorkflow(tx, input.workflowId)
  if (!target) throw ruleError('Workflow not found', 'workflowId')
  if (current.workflowId === target.id) return

  const usage = await projectStatusUsage(tx, projectId)
  const mapping = checkStatusMapping({ usage, target, statusMap: input.statusMap })
  await replaceStatuses(tx, sql`issue.project_id = ${projectId}::uuid`, mapping)
  await tx.update(project).set({ workflowId: target.id, updatedAt: new Date() }).where(eq(project.id, projectId))
}
