// The recursive tree queries as they were before Phase 3 (copied from server/hierarchy/queries.ts at
// 7f13323). Tests use them only as the reference the path-based queries must agree with.
import { sql, type SQL } from 'drizzle-orm'
import type { IssueRollup } from '../../shared/issue.ts'
import type { Executor, IssueRow, IssueScope } from '../hierarchy/queries.ts'

export function recursiveListedIssueIds(projectId: string): SQL {
  return sql`(
    select id from issue where project_id = ${projectId}::uuid
    union
    (with recursive extra(id) as (
       select issue_id from issue_project where project_id = ${projectId}::uuid
       union
       select c.id from extra e join issue c on c.parent_id = e.id
     ) select id from extra)
  )`
}

export async function recursiveRollups(executor: Executor, scope: IssueScope): Promise<Map<string, IssueRollup>> {
  const rollups = new Map<string, IssueRollup>()
  if (Array.isArray(scope) && scope.length === 0) return rollups
  const filter = Array.isArray(scope)
    ? sql`and i.parent_id in (${sql.join(
        scope.map((id) => sql`${id}::uuid`),
        sql`, `,
      )})`
    : sql`and i.parent_id in ${recursiveListedIssueIds(scope.projectId)}`
  const result = await executor.execute<{ root: string; total: number; done: number; estimate: number | null }>(sql`
    with recursive tree(root, id, category, estimate) as (
      select i.parent_id, i.id, s.category, i.estimate from issue i join workflow_status s on s.id = i.status_id where i.parent_id is not null ${filter}
      union all
      select t.root, c.id, s.category, c.estimate from tree t join issue c on c.parent_id = t.id join workflow_status s on s.id = c.status_id
    ) cycle id set is_cycle using path
    select root, count(*)::int as total, (count(*) filter (where category = 'done'))::int as done,
           sum(estimate)::int as estimate
    from tree where not is_cycle group by root
  `)
  for (const row of result.rows) rollups.set(row.root, { done: row.done, total: row.total, estimate: row.estimate })
  return rollups
}

export async function recursiveAncestors(executor: Executor, id: string): Promise<IssueRow[]> {
  const result = await executor.execute<{ id: string; depth: number }>(sql`
    with recursive up(id, parent_id, depth) as (
      select p.id, p.parent_id, 1 from issue c join issue p on p.id = c.parent_id where c.id = ${id}::uuid
      union all
      select p.id, p.parent_id, u.depth + 1 from up u join issue p on p.id = u.parent_id
    ) cycle id set is_cycle using path
    select id, depth from up where not is_cycle order by depth desc
  `)
  if (result.rows.length === 0) return []
  const rows = await executor.query.issue.findMany({
    where: (t, { inArray }) =>
      inArray(
        t.id,
        result.rows.map((r) => r.id),
      ),
  })
  const byId = new Map(rows.map((row) => [row.id, row]))
  return result.rows.flatMap((r) => byId.get(r.id) ?? [])
}

export async function recursiveSubtreeLevels(executor: Executor, id: string): Promise<number> {
  const result = await executor.execute<{ levels: number }>(sql`
    with recursive tree(id, depth) as (
      select i.id, 1 from issue i where i.id = ${id}::uuid
      union all
      select c.id, t.depth + 1 from tree t join issue c on c.parent_id = t.id
    ) cycle id set is_cycle using path
    select coalesce(max(depth), 1)::int as levels from tree where not is_cycle
  `)
  return result.rows[0]?.levels ?? 1
}

/** The old `deeperThan`: root issues matching `rootWhere` (alias `r`), ids below item level `max`. */
export function recursiveDeeperThan(rootWhere: SQL, max: number): SQL {
  return sql`(
    with recursive tree(id, depth) as (
      select r.id, 1 from issue r where ${rootWhere}
      union all
      select c.id, t.depth + 1 from tree t join issue c on c.parent_id = t.id
    ) cycle id set is_cycle using path
    select id from tree where depth > ${max}::int and not is_cycle
  )`
}

/** All descendants of `id` (not the root), by a recursive walk, with their depth below the root (1 = child). */
export async function recursiveDescendants(executor: Executor, id: string): Promise<{ id: string; below: number }[]> {
  const result = await executor.execute<{ id: string; below: number }>(sql`
    with recursive tree(id, below) as (
      select c.id, 1 from issue c where c.parent_id = ${id}::uuid
      union all
      select c.id, t.below + 1 from tree t join issue c on c.parent_id = t.id
    ) cycle id set is_cycle using path
    select id, below from tree where not is_cycle
  `)
  return result.rows
}
