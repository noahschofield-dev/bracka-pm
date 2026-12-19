// Workflow transitions: the optional rule "only these status moves are allowed". Writes run inside
// withHierarchyLock (the caller passes the transaction), like the rest of the workflow rules, so
// the list can't change between a check and the write that depends on it.
// This file must not import workflows.ts, which imports it.
import { and, asc, eq, inArray, ne, notExists } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { issueKey } from '../../shared/issue.ts'
import { transitionRefusal, type StatusTransition, type Workflow } from '../../shared/workflow.ts'
import { issue, project, workflow, workflowStatus, workflowTransition } from '../db/schema.ts'
import type { Executor } from '../hierarchy/queries.ts'
import { ruleError, type Tx } from '../hierarchy/rules.ts'
import { nameList } from '../hierarchy/schemes.ts'

/**
 * workflow id -> its transitions, ordered by the from status's position and then the to status's.
 * One query. Pass `workflowId` for a single workflow. Workflows without transitions are missing.
 */
export async function loadTransitions(executor: Executor, workflowId?: string): Promise<Map<string, StatusTransition[]>> {
  const from = alias(workflowStatus, 'from_status')
  const to = alias(workflowStatus, 'to_status')
  const rows = await executor
    .select({ workflowId: from.workflowId, fromId: workflowTransition.fromStatusId, toId: workflowTransition.toStatusId })
    .from(workflowTransition)
    .innerJoin(from, eq(from.id, workflowTransition.fromStatusId))
    .innerJoin(to, eq(to.id, workflowTransition.toStatusId))
    .where(workflowId === undefined ? undefined : eq(from.workflowId, workflowId))
    .orderBy(asc(from.position), asc(to.position))
  const map = new Map<string, StatusTransition[]>()
  for (const row of rows) {
    const list = map.get(row.workflowId) ?? []
    list.push({ fromId: row.fromId, toId: row.toId })
    map.set(row.workflowId, list)
  }
  return map
}

/**
 * Replaces the whole list and sets the flag. Every id must be a status of this workflow (else 400),
 * and a status can't move to itself (I23). Duplicates are stored once.
 */
export async function setTransitions(
  tx: Tx,
  current: Workflow,
  input: { enforce: boolean; transitions: StatusTransition[] },
): Promise<void> {
  const ids = new Set(current.statuses.map((status) => status.id))
  const seen = new Set<string>()
  const pairs: StatusTransition[] = []
  for (const pair of input.transitions) {
    if (!ids.has(pair.fromId) || !ids.has(pair.toId) || pair.fromId === pair.toId) {
      throw ruleError('The statuses of this workflow have changed. Check the transitions and try again.', 'transitions')
    }
    const key = `${pair.fromId}>${pair.toId}`
    if (seen.has(key)) continue
    seen.add(key)
    pairs.push(pair)
  }
  await tx.update(workflow).set({ enforceTransitions: input.enforce }).where(eq(workflow.id, current.id))
  await tx.delete(workflowTransition).where(inArray(workflowTransition.fromStatusId, [...ids]))
  if (pairs.length > 0) {
    await tx.insert(workflowTransition).values(pairs.map((pair) => ({ fromStatusId: pair.fromId, toStatusId: pair.toId })))
  }
}

/**
 * T1: refuses (400 on `statusId`) when any of the issues would move to `to` along a transition that
 * its own workflow doesn't list, while that workflow enforces transitions. An issue already in `to`
 * doesn't count. One query.
 *
 * This is the only check for status changes. PATCH and bulk edit call it, and so must a future
 * import (brief 10), which adds its own bypass. Creating an issue, deleting a status with a
 * replacement, and switching or moving projects deliberately don't call it.
 */
export async function assertTransitionsAllowed(executor: Executor, to: { id: string; name: string }, issueIds: string[]): Promise<void> {
  if (issueIds.length === 0) return
  const fromStatus = alias(workflowStatus, 'from_status')
  const refused = await executor
    .select({ projectKey: project.key, number: issue.number, statusName: fromStatus.name, workflowName: workflow.name })
    .from(issue)
    .innerJoin(project, eq(project.id, issue.projectId))
    .innerJoin(fromStatus, eq(fromStatus.id, issue.statusId))
    .innerJoin(workflow, eq(workflow.id, fromStatus.workflowId))
    .where(
      and(
        inArray(issue.id, issueIds),
        eq(workflow.enforceTransitions, true),
        ne(issue.statusId, to.id),
        notExists(
          executor
            .select({ one: workflowTransition.fromStatusId })
            .from(workflowTransition)
            .where(and(eq(workflowTransition.fromStatusId, issue.statusId), eq(workflowTransition.toStatusId, to.id))),
        ),
      ),
    )
    .orderBy(asc(project.key), asc(issue.number))
  if (refused.length === 0) return
  const items = nameList(refused.map((row) => `${issueKey(row.projectKey, row.number)} (${row.statusName})`))
  throw ruleError(transitionRefusal(refused[0].workflowName, items, to.name), 'statusId')
}
