import { eq, sql, type SQL } from 'drizzle-orm'
import type { NodePgQueryResultHKT } from 'drizzle-orm/node-postgres'
import type { PgDatabase } from 'drizzle-orm/pg-core'
import { CONFLICT_LIST_LIMIT, type HierarchyConflicts, type IssueRef } from '../../shared/hierarchy.ts'
import { issueKey, type IssueRollup } from '../../shared/issue.ts'
import { issue, project } from '../db/schema.ts'
import type * as schema from '../db/schema.ts'

/** Either the database or a transaction. */
export type Executor = PgDatabase<NodePgQueryResultHKT, typeof schema>

export type IssueRow = typeof issue.$inferSelect

/**
 * Orders (or compares) rank keys by plain code-unit order. The database's default collation
 * is not "C", so every query that orders or compares ranks must use this.
 */
export const rankOrder = sql`${issue.rank} collate "C"`

/** Which issues a query covers: these ids, or every issue a project lists (see listedIssueIds). */
export type IssueScope = string[] | { projectId: string }

/**
 * A subquery (with bound values) for the ids of every issue a project lists: the issues whose home
 * it is, plus its extra items (issue_project) and all their descendants. The plain `union` in the
 * recursive part also makes it safe against parent cycles.
 */
export function listedIssueIds(projectId: string): SQL {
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

/**
 * Done, total and estimate-sum descendant figures (every depth) per issue. Issues without descendants are
 * missing from the map. `scope` limits the result to those issues (a child is always in its parent's project).
 */
export async function getRollups(executor: Executor, scope: IssueScope): Promise<Map<string, IssueRollup>> {
  const rollups = new Map<string, IssueRollup>()
  if (Array.isArray(scope) && scope.length === 0) return rollups
  const filter = Array.isArray(scope)
    ? sql`and i.parent_id in (${sql.join(
        scope.map((id) => sql`${id}::uuid`),
        sql`, `,
      )})`
    : sql`and i.parent_id in ${listedIssueIds(scope.projectId)}`
  const result = await executor.execute<{ root: string; total: number; done: number; estimate: number | null }>(sql`
    with recursive tree(root, id, status, estimate) as (
      select i.parent_id, i.id, i.status, i.estimate from issue i where i.parent_id is not null ${filter}
      union all
      select t.root, c.id, c.status, c.estimate from tree t join issue c on c.parent_id = t.id
    ) cycle id set is_cycle using path
    select root, count(*)::int as total, (count(*) filter (where status = 'done'))::int as done,
           sum(estimate)::int as estimate
    from tree where not is_cycle group by root
  `)
  for (const row of result.rows) rollups.set(row.root, { done: row.done, total: row.total, estimate: row.estimate })
  return rollups
}

/** The parent chain of an issue, root first, excluding the issue itself. */
export async function getAncestors(executor: Executor, id: string): Promise<IssueRow[]> {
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

/** Up to `limit` issue refs matching `where` (a condition on the issue table), ordered by project key, then number. */
export async function issueRefs(executor: Executor, where: SQL, limit = CONFLICT_LIST_LIMIT): Promise<IssueRef[]> {
  const rows = await executor
    .select({ id: issue.id, projectKey: project.key, number: issue.number, title: issue.title })
    .from(issue)
    .innerJoin(project, eq(project.id, issue.projectId))
    .where(where)
    .orderBy(project.key, issue.number)
    .limit(limit)
  return rows.map((row) => ({ id: row.id, key: issueKey(row.projectKey, row.number), number: row.number, title: row.title }))
}

/** Refs plus the true total, for refusal messages. */
export async function conflictsFor(executor: Executor, where: SQL): Promise<HierarchyConflicts> {
  const issues = await issueRefs(executor, where)
  const [counted] = await executor.select({ count: sql<number>`count(*)::int` }).from(issue).where(where)
  return { count: counted.count, issues }
}

/** How many item levels the subtree under (and including) an issue spans: 1 for an issue without children. */
export async function subtreeLevels(executor: Executor, id: string): Promise<number> {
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

/**
 * A subquery (with bound values) for the ids of the issues below item level `max`, counting from the
 * root issues that match `rootWhere` (a condition on alias `r`). Safe against parent cycles.
 */
export function deeperThan(rootWhere: SQL, max: number): SQL {
  return sql`(
    with recursive tree(id, depth) as (
      select r.id, 1 from issue r where ${rootWhere}
      union all
      select c.id, t.depth + 1 from tree t join issue c on c.parent_id = t.id
    ) cycle id set is_cycle using path
    select id from tree where depth > ${max}::int and not is_cycle
  )`
}
