// Helpers for the workflow tests (synthetic data only).
import { sql } from 'drizzle-orm'
import { expect } from 'vitest'
import type { StatusCategory, Workflow } from '../../shared/workflow.ts'
import { db } from '../db/index.ts'
import { api, body } from './helpers.ts'
import { send } from './tree-helpers.ts'

export async function createWorkflow(cookie: string, payload: { name: string; copyFromId?: string }): Promise<Workflow> {
  const res = await api('/api/workflows', { ...send('POST', payload), cookie })
  if (res.status !== 201) throw new Error(`create workflow failed: ${res.status} ${await res.text()}`)
  return (await body<{ workflow: Workflow }>(res)).workflow
}

export async function getWorkflow(cookie: string, id: string): Promise<Workflow> {
  const res = await api(`/api/workflows/${id}`, { cookie })
  if (res.status !== 200) throw new Error(`get workflow failed: ${res.status}`)
  return (await body<{ workflow: Workflow }>(res)).workflow
}

/** POST /api/workflows/:id/statuses. Returns the updated workflow. */
export async function addStatus(
  cookie: string,
  workflowId: string,
  payload: { name: string; category: StatusCategory; color?: string; position?: number },
): Promise<Workflow> {
  const res = await api(`/api/workflows/${workflowId}/statuses`, { ...send('POST', { color: '#7c3aed', ...payload }), cookie })
  if (res.status !== 201) throw new Error(`add status failed: ${res.status} ${await res.text()}`)
  return (await body<{ workflow: Workflow }>(res)).workflow
}

/** PUT /api/workflows/:id/transitions. Returns the raw response so tests can check refusals. */
export async function setTransitions(
  cookie: string,
  workflowId: string,
  payload: { enforce: boolean; transitions: { fromId: string; toId: string }[] } | Record<string, unknown>,
): Promise<Response> {
  return api(`/api/workflows/${workflowId}/transitions`, { ...send('PUT', payload), cookie })
}

/**
 * Checks I20 to I23 over the whole database: every issue's status belongs to its home project's
 * workflow, exactly one workflow is the default, every workflow has a To do and a Done status,
 * names are unique (case-insensitive), positions run 0 to n-1, completed_at is set exactly
 * when the status's category is done, and every transition joins two different statuses of one workflow.
 */
export async function expectWorkflowsConsistent(): Promise<void> {
  const wrongWorkflow = await db.execute<{ id: string }>(sql`
    select i.id from issue i
    join project p on p.id = i.project_id
    join workflow_status s on s.id = i.status_id
    where s.workflow_id <> p.workflow_id
  `)
  expect(wrongWorkflow.rows, 'I20: issues with a status from another workflow').toEqual([])

  const defaults = await db.execute<{ count: number }>(sql`select count(*)::int as count from workflow where is_default`)
  expect(defaults.rows[0].count, 'I21: exactly one default workflow').toBe(1)

  const missingCategory = await db.execute<{ id: string; category: string }>(sql`
    select w.id, c.category from workflow w
    cross join (values ('todo'), ('done')) as c(category)
    where not exists (select 1 from workflow_status s where s.workflow_id = w.id and s.category::text = c.category)
  `)
  expect(missingCategory.rows, 'I21: workflows without a To do or Done status').toEqual([])

  const duplicateWorkflows = await db.execute<{ name: string }>(sql`
    select lower(name) as name from workflow group by lower(name) having count(*) > 1
  `)
  expect(duplicateWorkflows.rows, 'I21: duplicate workflow names').toEqual([])

  const duplicateStatuses = await db.execute<{ name: string }>(sql`
    select lower(name) as name from workflow_status group by workflow_id, lower(name) having count(*) > 1
  `)
  expect(duplicateStatuses.rows, 'I21: duplicate status names').toEqual([])

  const positions = await db.execute<{ workflow_id: string }>(sql`
    select workflow_id from workflow_status group by workflow_id
    having min(position) <> 0 or max(position) <> count(*) - 1 or count(distinct position) <> count(*)
  `)
  expect(positions.rows, 'I21: positions are not 0 to n-1').toEqual([])

  const completed = await db.execute<{ id: string }>(sql`
    select i.id from issue i join workflow_status s on s.id = i.status_id
    where (s.category = 'done') <> (i.completed_at is not null)
  `)
  expect(completed.rows, 'I22: completed_at does not match the category').toEqual([])

  const badTransitions = await db.execute<{ from_status_id: string; to_status_id: string }>(sql`
    select t.from_status_id, t.to_status_id from workflow_transition t
    join workflow_status f on f.id = t.from_status_id
    join workflow_status s on s.id = t.to_status_id
    where f.workflow_id <> s.workflow_id or t.from_status_id = t.to_status_id
  `)
  expect(badTransitions.rows, 'I23: transitions across workflows or to the same status').toEqual([])
}

/** The status ids of one workflow by name. */
export async function statusIdsByName(workflowId: string): Promise<Record<string, string>> {
  const rows = await db.execute<{ id: string; name: string }>(sql`select id, name from workflow_status where workflow_id = ${workflowId}::uuid`)
  return Object.fromEntries(rows.rows.map((row) => [row.name, row.id]))
}

