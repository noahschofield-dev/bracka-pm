import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import type { IssueTypeIconName } from '../../shared/hierarchy.ts'
import { parseIssueKey } from '../../shared/issue.ts'
import type { Project } from '../../shared/project.ts'
import { issue, issueKeyAlias, project, projectKeyAlias } from '../db/schema.ts'
import type { Executor, IssueRow } from '../hierarchy/queries.ts'

type ProjectRow = typeof project.$inferSelect

function toProject(row: ProjectRow, previousKeys: string[]): Project {
  return {
    id: row.id,
    name: row.name,
    key: row.key,
    description: row.description,
    icon: row.icon as IssueTypeIconName,
    color: row.color,
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
    previousKeys,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

/** Every project, archived ones included, ordered by name (case-insensitive) then key. */
export async function loadProjects(executor: Executor): Promise<Project[]> {
  const rows = await executor.select().from(project).orderBy(sql`lower(${project.name})`, asc(project.key))
  const aliases = await executor.select({ key: projectKeyAlias.key, projectId: projectKeyAlias.projectId }).from(projectKeyAlias)
  const byProject = new Map<string, string[]>()
  for (const alias of aliases) {
    const list = byProject.get(alias.projectId)
    if (list) list.push(alias.key)
    else byProject.set(alias.projectId, [alias.key])
  }
  return rows.map((row) => toProject(row, (byProject.get(row.id) ?? []).sort()))
}

export async function loadProject(executor: Executor, id: string): Promise<Project | null> {
  const [row] = await executor.select().from(project).where(eq(project.id, id))
  if (!row) return null
  const aliases = await executor.select({ key: projectKeyAlias.key }).from(projectKeyAlias).where(eq(projectKeyAlias.projectId, id))
  return toProject(row, aliases.map((a) => a.key).sort())
}

/** project id -> its current key, in one query. */
export async function getProjectKeys(executor: Executor, projectIds: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>()
  const ids = [...new Set(projectIds)]
  if (ids.length === 0) return map
  const rows = await executor.select({ id: project.id, key: project.key }).from(project).where(inArray(project.id, ids))
  for (const row of rows) map.set(row.id, row.key)
  return map
}

/**
 * Finds an issue by its display key (any letter case). The project key may be the project's
 * current or a retired one, and the number may be the issue's current or a former one.
 */
export async function findIssueByKey(executor: Executor, text: string): Promise<IssueRow | null> {
  const parsed = parseIssueKey(text)
  if (!parsed) return null
  const [byKey] = await executor.select({ id: project.id }).from(project).where(eq(project.key, parsed.projectKey))
  let projectId = byKey?.id
  if (!projectId) {
    const [byAlias] = await executor
      .select({ projectId: projectKeyAlias.projectId })
      .from(projectKeyAlias)
      .where(eq(projectKeyAlias.key, parsed.projectKey))
    projectId = byAlias?.projectId
  }
  if (!projectId) return null

  const [current] = await executor
    .select()
    .from(issue)
    .where(and(eq(issue.projectId, projectId), eq(issue.number, parsed.number)))
  if (current) return current
  const [viaAlias] = await executor
    .select({ issue })
    .from(issueKeyAlias)
    .innerJoin(issue, eq(issue.id, issueKeyAlias.issueId))
    .where(and(eq(issueKeyAlias.projectId, projectId), eq(issueKeyAlias.number, parsed.number)))
  return viaAlias?.issue ?? null
}
