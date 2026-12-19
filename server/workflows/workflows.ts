// Workflows: a workflow owns an ordered list of statuses, and each project uses one. Writes here
// run inside withHierarchyLock (the caller passes the transaction), so the rules below are
// race-free: exactly one default workflow, at least one To do and one Done status per workflow,
// unique names, and positions 0 to n-1.
import { asc, desc, eq, inArray, sql, type SQL } from 'drizzle-orm'
import {
  STATUS_CATEGORY_LABELS,
  type StatusCategory,
  type StatusMap,
  type StatusUsage,
  type Workflow,
  type WorkflowStatus,
} from '../../shared/workflow.ts'
import { issue, project, workflow, workflowStatus, workflowTransition } from '../db/schema.ts'
import { conflictsFor, type Executor } from '../hierarchy/queries.ts'
import { HierarchyRuleError, moveItem, plural, ruleError, type Tx } from '../hierarchy/rules.ts'
import { nameList } from '../hierarchy/schemes.ts'
import { DEFAULT_STATUSES, insertStatuses, type StatusSeed } from './defaults.ts'
import { loadTransitions } from './transitions.ts'

type WorkflowRow = typeof workflow.$inferSelect
type StatusRow = typeof workflowStatus.$inferSelect

const notFound = () => new HierarchyRuleError('Not found', { status: 404 })

function toStatus(row: StatusRow, issueCount: number): WorkflowStatus {
  return { id: row.id, name: row.name, category: row.category, color: row.color, position: row.position, issueCount }
}

/** Every workflow, default first and then by name (case-insensitive). A fixed number of queries. */
export async function loadWorkflows(executor: Executor): Promise<Workflow[]> {
  const workflows = await executor
    .select()
    .from(workflow)
    .orderBy(desc(workflow.isDefault), sql`lower(${workflow.name})`, asc(workflow.name))
  const statuses = await executor.select().from(workflowStatus).orderBy(asc(workflowStatus.position))
  const issueCounts = await executor
    .select({ statusId: issue.statusId, count: sql<number>`count(*)::int` })
    .from(issue)
    .groupBy(issue.statusId)
  const projectCounts = await executor
    .select({ workflowId: project.workflowId, count: sql<number>`count(*)::int` })
    .from(project)
    .groupBy(project.workflowId)
  const transitions = await loadTransitions(executor)
  const countByStatus = new Map(issueCounts.map((row) => [row.statusId, row.count]))
  const projectsByWorkflow = new Map(projectCounts.map((row) => [row.workflowId, row.count]))
  return workflows.map((row) => ({
    id: row.id,
    name: row.name,
    isDefault: row.isDefault,
    projectCount: projectsByWorkflow.get(row.id) ?? 0,
    statuses: statuses.filter((status) => status.workflowId === row.id).map((status) => toStatus(status, countByStatus.get(status.id) ?? 0)),
    enforceTransitions: row.enforceTransitions,
    transitions: transitions.get(row.id) ?? [],
  }))
}

/** One workflow with its statuses, or null. */
export async function loadWorkflow(executor: Executor, id: string): Promise<Workflow | null> {
  const [row] = await executor.select().from(workflow).where(eq(workflow.id, id))
  if (!row) return null
  const statuses = await executor.select().from(workflowStatus).where(eq(workflowStatus.workflowId, id)).orderBy(asc(workflowStatus.position))
  const counts = await executor
    .select({ statusId: issue.statusId, count: sql<number>`count(*)::int` })
    .from(issue)
    .innerJoin(workflowStatus, eq(workflowStatus.id, issue.statusId))
    .where(eq(workflowStatus.workflowId, id))
    .groupBy(issue.statusId)
  const [used] = await executor.select({ count: sql<number>`count(*)::int` }).from(project).where(eq(project.workflowId, id))
  const countByStatus = new Map(counts.map((entry) => [entry.statusId, entry.count]))
  const transitions = await loadTransitions(executor, id)
  return {
    id: row.id,
    name: row.name,
    isDefault: row.isDefault,
    projectCount: used.count,
    statuses: statuses.map((status) => toStatus(status, countByStatus.get(status.id) ?? 0)),
    enforceTransitions: row.enforceTransitions,
    transitions: transitions.get(id) ?? [],
  }
}

/** The workflow, or a 404. */
export async function requireWorkflow(executor: Executor, id: string): Promise<Workflow> {
  const found = await loadWorkflow(executor, id)
  if (!found) throw notFound()
  return found
}

async function requireWorkflowRow(executor: Executor, id: string): Promise<WorkflowRow> {
  const [row] = await executor.select().from(workflow).where(eq(workflow.id, id))
  if (!row) throw notFound()
  return row
}

/** The id of the default workflow, or null when there is none. */
export async function defaultWorkflowId(executor: Executor): Promise<string | null> {
  const [row] = await executor.select({ id: workflow.id }).from(workflow).where(eq(workflow.isDefault, true))
  return row?.id ?? null
}

/** I21: workflow names are unique (case-insensitive). */
async function assertWorkflowNameFree(executor: Executor, name: string, excludeId?: string): Promise<void> {
  const wanted = name.trim().toLowerCase()
  const rows = await executor.select({ id: workflow.id, name: workflow.name }).from(workflow)
  if (rows.some((row) => row.id !== excludeId && row.name.trim().toLowerCase() === wanted)) {
    throw ruleError(`A workflow named "${name.trim()}" already exists.`, 'name')
  }
}

/** I21: status names are unique (case-insensitive) within a workflow. */
function assertStatusNameFree(statuses: { id: string; name: string }[], name: string, excludeId?: string): void {
  const wanted = name.trim().toLowerCase()
  if (statuses.some((status) => status.id !== excludeId && status.name.trim().toLowerCase() === wanted)) {
    throw ruleError(`A status named "${name.trim()}" already exists in this workflow.`, 'name')
  }
}

/**
 * Creates a workflow: the starter statuses, or a copy of another workflow's (with new ids, and its
 * transitions between them and whether they're enforced). Never the default. Returns its id.
 */
export async function createWorkflow(tx: Tx, input: { name: string; copyFromId?: string }): Promise<string> {
  await assertWorkflowNameFree(tx, input.name)
  let statuses: readonly StatusSeed[] = DEFAULT_STATUSES
  let source: Workflow | null = null
  if (input.copyFromId) {
    source = await loadWorkflow(tx, input.copyFromId)
    if (!source) throw ruleError('Workflow not found', 'copyFromId')
    statuses = source.statuses.map((status) => ({ name: status.name, category: status.category, color: status.color }))
  }
  const [row] = await tx
    .insert(workflow)
    .values({ name: input.name, isDefault: false, enforceTransitions: source?.enforceTransitions ?? false })
    .returning({ id: workflow.id })
  const newIds = await insertStatuses(tx, row.id, statuses)
  if (source && source.transitions.length > 0) {
    // The statuses are copied in position order, so the n-th old status maps to the n-th new id.
    const newIdByOld = new Map([...source.statuses].sort((a, b) => a.position - b.position).map((status, index) => [status.id, newIds[index]]))
    await tx
      .insert(workflowTransition)
      .values(source.transitions.map((pair) => ({ fromStatusId: newIdByOld.get(pair.fromId)!, toStatusId: newIdByOld.get(pair.toId)! })))
  }
  return row.id
}

export async function renameWorkflow(tx: Tx, id: string, name: string): Promise<void> {
  await requireWorkflowRow(tx, id)
  await assertWorkflowNameFree(tx, name, id)
  await tx.update(workflow).set({ name }).where(eq(workflow.id, id))
}

/** Deletes a workflow that no project uses and that isn't the default. Its statuses go with it. */
export async function deleteWorkflow(tx: Tx, id: string): Promise<void> {
  const row = await requireWorkflowRow(tx, id)
  if (row.isDefault) throw ruleError(`Can't delete "${row.name}" because it's the default workflow.`)
  const users = await tx
    .select({ name: project.name, archivedAt: project.archivedAt })
    .from(project)
    .where(eq(project.workflowId, id))
    .orderBy(sql`lower(${project.name})`, asc(project.key))
  if (users.length > 0) {
    const names = users.map((p) => (p.archivedAt ? `${p.name} (archived)` : p.name))
    throw ruleError(`Can't delete "${row.name}": it's used by ${nameList(names)}. Switch them to another workflow first.`)
  }
  await tx.delete(workflow).where(eq(workflow.id, id))
}

/** The statuses of a workflow in position order. */
async function statusRows(executor: Executor, workflowId: string): Promise<StatusRow[]> {
  return executor.select().from(workflowStatus).where(eq(workflowStatus.workflowId, workflowId)).orderBy(asc(workflowStatus.position))
}

/** Writes contiguous positions in the given order. */
async function applyStatusOrder(executor: Executor, ids: string[]): Promise<void> {
  for (const [position, id] of ids.entries()) {
    await executor.update(workflowStatus).set({ position }).where(eq(workflowStatus.id, id))
  }
}

const needsOne = (name: string, action: string, category: StatusCategory) =>
  ruleError(`Can't ${action} "${name}": a workflow needs at least one ${STATUS_CATEGORY_LABELS[category]} status.`, action === 'change' ? 'category' : undefined)

/** Adds a status to a workflow (last without `position`) and keeps positions 0 to n-1. */
export async function createStatus(
  tx: Tx,
  workflowId: string,
  input: { name: string; category: StatusCategory; color: string; position?: number },
): Promise<void> {
  await requireWorkflowRow(tx, workflowId)
  const existing = await statusRows(tx, workflowId)
  assertStatusNameFree(existing, input.name)
  if (input.position !== undefined && input.position > existing.length) throw ruleError('Position is out of range', 'position')
  const [row] = await tx
    .insert(workflowStatus)
    .values({ workflowId, name: input.name, category: input.category, color: input.color, position: existing.length })
    .returning({ id: workflowStatus.id })
  if (input.position !== undefined && input.position < existing.length) {
    const ids = existing.map((status) => status.id)
    ids.splice(input.position, 0, row.id)
    await applyStatusOrder(tx, ids)
  }
}

/** The status inside this workflow, or a 404 (also for a status of another workflow). */
async function requireStatusIn(executor: Executor, workflowId: string, statusId: string): Promise<{ row: StatusRow; all: StatusRow[] }> {
  await requireWorkflowRow(executor, workflowId)
  const all = await statusRows(executor, workflowId)
  const row = all.find((status) => status.id === statusId)
  if (!row) throw notFound()
  return { row, all }
}

/** Changes a status's name, category, colour and/or position. A category change updates the completed dates of its items. */
export async function updateStatus(
  tx: Tx,
  workflowId: string,
  statusId: string,
  changes: { name?: string; category?: StatusCategory; color?: string; position?: number },
): Promise<void> {
  const { row, all } = await requireStatusIn(tx, workflowId, statusId)
  if (changes.name !== undefined) assertStatusNameFree(all, changes.name, statusId)
  if (changes.position !== undefined && changes.position > all.length - 1) throw ruleError('Position is out of range', 'position')

  const categoryChanged = changes.category !== undefined && changes.category !== row.category
  if (categoryChanged && (row.category === 'todo' || row.category === 'done')) {
    if (!all.some((status) => status.id !== statusId && status.category === row.category)) throw needsOne(row.name, 'change', row.category)
  }

  const set = {
    ...(changes.name !== undefined && { name: changes.name }),
    ...(changes.category !== undefined && { category: changes.category }),
    ...(changes.color !== undefined && { color: changes.color }),
  }
  if (Object.keys(set).length > 0) await tx.update(workflowStatus).set(set).where(eq(workflowStatus.id, statusId))

  if (categoryChanged) {
    // Lock the status's issues in id order first (after the advisory lock), as every other writer does.
    await tx.execute(sql`select id from issue where status_id = ${statusId}::uuid order by id for update`)
    // Raw SQL so updated_at is left alone: this isn't an edit of the issues.
    await tx.execute(sql`
      update issue
      set completed_at = ${changes.category === 'done' ? sql`coalesce(completed_at, now())` : sql`null`}
      where status_id = ${statusId}::uuid
    `)
  }

  if (changes.position !== undefined) {
    const from = all.findIndex((status) => status.id === statusId)
    if (from !== changes.position) await applyStatusOrder(tx, moveItem(all.map((status) => status.id), from, changes.position))
  }
}

/**
 * Deletes a status. Checked in this order: the last To do or Done status can't go (even with a
 * replacement); the replacement must be another status of this workflow; a status in use needs a
 * replacement. Then its items move, the status goes, and positions close the gap.
 */
export async function deleteStatus(tx: Tx, workflowId: string, statusId: string, replaceWith?: string): Promise<void> {
  const { row, all } = await requireStatusIn(tx, workflowId, statusId)
  if (row.category === 'todo' || row.category === 'done') {
    if (!all.some((status) => status.id !== statusId && status.category === row.category)) throw needsOne(row.name, 'delete', row.category)
  }
  let replacement: StatusRow | undefined
  if (replaceWith !== undefined) {
    replacement = replaceWith === statusId ? undefined : all.find((status) => status.id === replaceWith)
    if (!replacement) throw ruleError('Choose another status in this workflow.', 'replaceWith')
  }
  if (!replacement) {
    const conflicts = await conflictsFor(tx, eq(issue.statusId, statusId))
    if (conflicts.count > 0) {
      throw new HierarchyRuleError(
        `Can't delete "${row.name}": ${plural(conflicts.count, 'issue')} ${conflicts.count === 1 ? 'uses' : 'use'} it. Choose a replacement status.`,
        { field: 'replaceWith', conflicts },
      )
    }
  } else {
    await replaceStatuses(tx, sql`issue.status_id = ${statusId}::uuid`, new Map([[statusId, toStatus(replacement, 0)]]))
  }
  await tx.delete(workflowStatus).where(eq(workflowStatus.id, statusId))
  await applyStatusOrder(
    tx,
    all.filter((status) => status.id !== statusId).map((status) => status.id),
  )
}

/** status id -> category, in one query. Unknown ids are missing. */
export async function getStatusCategories(executor: Executor, statusIds: string[]): Promise<Map<string, StatusCategory>> {
  const map = new Map<string, StatusCategory>()
  const ids = [...new Set(statusIds)]
  if (ids.length === 0) return map
  const rows = await executor.select({ id: workflowStatus.id, category: workflowStatus.category }).from(workflowStatus).where(inArray(workflowStatus.id, ids))
  for (const row of rows) map.set(row.id, row.category)
  return map
}

/**
 * The status to write for an issue of this project: the given one, or the first To do status of
 * the project's workflow. Unknown, or from another workflow: 400 `Status not found`.
 */
export async function resolveStatus(executor: Executor, projectId: string, statusId?: string): Promise<StatusRow> {
  const [home] = await executor.select({ workflowId: project.workflowId }).from(project).where(eq(project.id, projectId))
  if (!home) throw ruleError('Project not found', 'projectId')
  if (statusId !== undefined) {
    const [found] = await executor.select().from(workflowStatus).where(eq(workflowStatus.id, statusId))
    if (!found || found.workflowId !== home.workflowId) throw ruleError('Status not found', 'statusId')
    return found
  }
  const [first] = await executor
    .select()
    .from(workflowStatus)
    .where(eq(workflowStatus.workflowId, home.workflowId))
    .orderBy(sql`(${workflowStatus.category} = 'todo') desc`, asc(workflowStatus.position))
    .limit(1)
  if (!first || first.category !== 'todo') throw new Error('A workflow has no To do status')
  return first
}

/** The completed date rule (I22) as an expression for an UPDATE: keep or set it for Done, else null. */
export function completedAtFor(category: StatusCategory): SQL {
  return category === 'done' ? sql`coalesce(${issue.completedAt}, now())` : sql`null`
}

/**
 * Checks that every status in `usage` can be replaced by a status of `target`. Returns old status
 * id -> target status. Writes nothing. Extra keys in the map are ignored.
 */
export function checkStatusMapping(input: {
  usage: StatusUsage[]
  target: Workflow
  statusMap?: StatusMap
}): Map<string, WorkflowStatus> {
  const mapping = new Map<string, WorkflowStatus>()
  if (input.usage.length === 0) return mapping
  const missing = input.usage.filter((u) => !input.statusMap?.[u.statusId])
  if (missing.length > 0) {
    const list = nameList(missing.map((u) => `${u.name} (${plural(u.count, 'issue')})`))
    throw ruleError(`Choose a status in "${input.target.name}" for ${list}.`, 'statusMap')
  }
  for (const u of input.usage) {
    const mapped = input.target.statuses.find((status) => status.id === input.statusMap![u.statusId])
    if (!mapped) throw ruleError('Status not found', 'statusMap')
    mapping.set(u.statusId, mapped)
  }
  return mapping
}

/**
 * Replaces statuses on the issues matching `where` (a condition written with `issue.` columns) in
 * one UPDATE, so nothing is mapped twice. The completed date follows the new category, and
 * updated_at is left alone. The matching issues are locked first, in id order.
 */
export async function replaceStatuses(tx: Tx, where: SQL, mapping: Map<string, WorkflowStatus>): Promise<void> {
  if (mapping.size === 0) return
  await tx.execute(sql`select issue.id from issue where ${where} order by issue.id for update`)
  const values = sql.join(
    [...mapping].map(([oldId, target]) => sql`(${oldId}::uuid, ${target.id}::uuid, ${target.category === 'done'}::boolean)`),
    sql`, `,
  )
  await tx.execute(sql`
    update issue
    set status_id = m.new_id,
        completed_at = case when m.is_done then coalesce(issue.completed_at, now()) else null end
    from (values ${values}) as m(old_id, new_id, is_done)
    where (${where}) and issue.status_id = m.old_id
  `)
}
