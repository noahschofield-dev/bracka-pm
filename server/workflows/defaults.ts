import type { StatusCategory } from '../../shared/workflow.ts'
import { db } from '../db/index.ts'
import { workflow, workflowStatus } from '../db/schema.ts'
import type { Executor } from '../hierarchy/queries.ts'

/** The name of the workflow every database starts with (migration 0020_seed_default_workflow.sql). */
export const DEFAULT_WORKFLOW_NAME = 'Default'

export type StatusSeed = { name: string; category: StatusCategory; color: string }

/**
 * The statuses of the default workflow, and of a new workflow that doesn't copy another. It is the
 * TypeScript twin of the seed in migration 0020_seed_default_workflow.sql (a test asserts they match).
 */
export const DEFAULT_STATUSES: readonly StatusSeed[] = [
  { name: 'To do', category: 'todo', color: '#475569' },
  { name: 'In progress', category: 'in_progress', color: '#2563eb' },
  { name: 'Done', category: 'done', color: '#16a34a' },
]

/** Inserts statuses into a workflow, in order. Returns the new ids in position order. */
export async function insertStatuses(executor: Executor, workflowId: string, statuses: readonly StatusSeed[]): Promise<string[]> {
  if (statuses.length === 0) return []
  const rows = await executor
    .insert(workflowStatus)
    .values(statuses.map((status, position) => ({ workflowId, name: status.name, category: status.category, color: status.color, position })))
    .returning({ id: workflowStatus.id, position: workflowStatus.position })
  return rows.sort((a, b) => a.position - b.position).map((row) => row.id)
}

/** Inserts the default workflow with DEFAULT_STATUSES and returns its id. Used by test helpers; production data comes from the migrations. */
export async function seedDefaultWorkflow(executor: Executor = db): Promise<string> {
  const [row] = await executor.insert(workflow).values({ name: DEFAULT_WORKFLOW_NAME, isDefault: true }).returning({ id: workflow.id })
  await insertStatuses(executor, row.id, DEFAULT_STATUSES)
  return row.id
}
