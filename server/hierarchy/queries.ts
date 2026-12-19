import { and, asc, eq, inArray, lte, sql, type SQL } from 'drizzle-orm'
import type { NodePgQueryResultHKT } from 'drizzle-orm/node-postgres'
import type { PgDatabase } from 'drizzle-orm/pg-core'
import { CONFLICT_LIST_LIMIT, type HierarchyConflicts, type IssueRef } from '../../shared/hierarchy.ts'
import { issueKey, type IssueRollup } from '../../shared/issue.ts'
import { issue, project } from '../db/schema.ts'
import type * as schema from '../db/schema.ts'
import { uuidArray } from './tree.ts'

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
 * it is, plus its extra items (issue_project) and all their descendants (found through `path`).
 */
export function listedIssueIds(projectId: string): SQL {
  return sql`(
    select id from issue where project_id = ${projectId}::uuid
    union
    select issue_id from issue_project where project_id = ${projectId}::uuid
    union
    select i.id from issue_project ip join issue i on i.path @> array[ip.issue_id] where ip.project_id = ${projectId}::uuid
  )`
}

/**
 * Done, total and estimate-sum descendant figures (every depth) per issue. Issues without descendants are
 * missing from the map. `scope` limits the result to those issues (a child is always in its parent's project).
 * Reads each descendant's `path`, so nothing walks the tree.
 */
export async function getRollups(executor: Executor, scope: IssueScope): Promise<Map<string, IssueRollup>> {
  const rollups = new Map<string, IssueRollup>()
  if (Array.isArray(scope) && scope.length === 0) return rollups
  const filter = Array.isArray(scope)
    ? sql`d.path && ${uuidArray(scope)} and a.root = any(${uuidArray(scope)})`
    : sql`d.id in ${listedIssueIds(scope.projectId)}`
  const result = await executor.execute<{ root: string; total: number; done: number; estimate: number | null }>(sql`
    select a.root, count(*)::int as total, (count(*) filter (where s.category = 'done'))::int as done,
           sum(d.estimate)::int as estimate
    from issue d join workflow_status s on s.id = d.status_id cross join lateral unnest(d.path) as a(root)
    where ${filter}
    group by a.root
  `)
  for (const row of result.rows) rollups.set(row.root, { done: row.done, total: row.total, estimate: row.estimate })
  return rollups
}

/** The parent chain of an issue, root first, excluding the issue itself. Read from the issue's `path`. */
export async function getAncestors(executor: Executor, id: string): Promise<IssueRow[]> {
  const [found] = await executor.select({ path: issue.path }).from(issue).where(eq(issue.id, id))
  if (!found || found.path.length === 0) return []
  const rows = await executor.select().from(issue).where(inArray(issue.id, found.path))
  const byId = new Map(rows.map((row) => [row.id, row]))
  return found.path.flatMap((ancestorId) => byId.get(ancestorId) ?? [])
}

/**
 * The descendants of `root` (not the root itself) down to `levels` below it, or all of them without
 * `levels`. Ordered by depth, then rank, then number, so a parent always comes before its children.
 */
export async function getSubtree(executor: Executor, root: IssueRow, levels?: number): Promise<IssueRow[]> {
  const within =
    levels === 1
      ? eq(issue.parentId, root.id)
      : and(
          sql`${issue.path} @> ${uuidArray([root.id])}`,
          levels === undefined ? undefined : lte(issue.depth, root.depth + levels),
        )
  return executor.select().from(issue).where(within).orderBy(asc(issue.depth), rankOrder, asc(issue.number))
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
  const result = await executor.execute<{ levels: number | null }>(sql`
    select (max(i.depth) - (select r.depth from issue r where r.id = ${id}::uuid) + 1)::int as levels
    from issue i where i.id = ${id}::uuid or i.path @> array[${id}::uuid]
  `)
  return result.rows[0]?.levels ?? 1
}

/**
 * A subquery (with bound values) for the ids of the issues that are `max` or more levels below the
 * root of their tree: those matching `within` (a condition on alias `i`) whose `depth - rootDepth`
 * is at least `max`. `rootDepth` is the stored depth of the tree's root (0 for a whole project).
 */
export function deeperThan(within: SQL, max: number, rootDepth = 0): SQL {
  return sql`(
    select i.id from issue i where (${within}) and i.depth - ${rootDepth}::int >= ${max}::int
  )`
}
