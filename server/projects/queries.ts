import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import type { IssueTypeIconName } from '../../shared/hierarchy.ts'
import { parseIssueKey, type IssuePlacement } from '../../shared/issue.ts'
import type { Project, ProjectSection } from '../../shared/project.ts'
import { issue, issueKeyAlias, issueProject, project, projectKeyAlias, projectSection } from '../db/schema.ts'
import { listedIssueIds, type Executor, type IssueRow, type IssueScope } from '../hierarchy/queries.ts'

type ProjectRow = typeof project.$inferSelect

function toProject(row: ProjectRow, previousKeys: string[], sections: ProjectSection[]): Project {
  return {
    id: row.id,
    name: row.name,
    key: row.key,
    description: row.description,
    schemeId: row.schemeId,
    workflowId: row.workflowId,
    icon: row.icon as IssueTypeIconName,
    color: row.color,
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
    previousKeys,
    sections,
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
  const sectionRows = await executor
    .select({ id: projectSection.id, projectId: projectSection.projectId, name: projectSection.name, position: projectSection.position })
    .from(projectSection)
    .orderBy(asc(projectSection.position))
  const sectionsByProject = new Map<string, ProjectSection[]>()
  for (const { projectId, ...section } of sectionRows) {
    const list = sectionsByProject.get(projectId)
    if (list) list.push(section)
    else sectionsByProject.set(projectId, [section])
  }
  return rows.map((row) => toProject(row, (byProject.get(row.id) ?? []).sort(), sectionsByProject.get(row.id) ?? []))
}

export async function loadProject(executor: Executor, id: string): Promise<Project | null> {
  const [row] = await executor.select().from(project).where(eq(project.id, id))
  if (!row) return null
  const aliases = await executor.select({ key: projectKeyAlias.key }).from(projectKeyAlias).where(eq(projectKeyAlias.projectId, id))
  const sections = await executor
    .select({ id: projectSection.id, name: projectSection.name, position: projectSection.position })
    .from(projectSection)
    .where(eq(projectSection.projectId, id))
    .orderBy(asc(projectSection.position))
  return toProject(row, aliases.map((a) => a.key).sort(), sections)
}

/**
 * The other projects each issue is in (its home project isn't listed), ordered by project key.
 * Issues that are in no other project are missing from the map. One query.
 */
export async function getExtraProjects(executor: Executor, scope: IssueScope): Promise<Map<string, IssuePlacement[]>> {
  const map = new Map<string, IssuePlacement[]>()
  if (Array.isArray(scope) && scope.length === 0) return map
  const query = executor
    .select({
      issueId: issueProject.issueId,
      projectId: issueProject.projectId,
      sectionId: issueProject.sectionId,
      rank: issueProject.rank,
    })
    .from(issueProject)
    .innerJoin(project, eq(project.id, issueProject.projectId))
  const rows = await (Array.isArray(scope)
    ? query.where(inArray(issueProject.issueId, scope))
    : query.where(sql`${issueProject.issueId} in ${listedIssueIds(scope.projectId)}`)
  ).orderBy(asc(project.key))
  for (const { issueId, ...placement } of rows) {
    const list = map.get(issueId)
    if (list) list.push(placement)
    else map.set(issueId, [placement])
  }
  return map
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
