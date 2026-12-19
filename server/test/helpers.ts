// Helpers for API tests. They run against the _test database (see test-database.ts).
//
//   beforeEach(resetDatabase)
//   afterAll(closeDatabase)
//   const { cookie } = await signUp()
//   const res = await api('/api/issues', { cookie })
import { eq, sql } from 'drizzle-orm'
import { app } from '../app.ts'
import { auth } from '../auth.ts'
import { db, pool } from '../db/index.ts'
import { seedDefaultHierarchy } from '../hierarchy/defaults.ts'
import { hierarchyScheme, issueType, project, projectSection, workflow, workflowStatus } from '../db/schema.ts'
import type { StatusCategory } from '../../shared/workflow.ts'
import { seedDefaultProject } from '../projects/defaults.ts'
import { seedDefaultWorkflow } from '../workflows/defaults.ts'
import { assertTestDatabaseName } from './test-database.ts'

/** Empties every table in the public schema, then re-seeds the default hierarchy, the default workflow and the default project (BRK). Refuses to run on any database not named *_test. */
export async function resetDatabase(): Promise<void> {
  const current = await db.execute<{ name: string }>(sql`select current_database() as name`)
  assertTestDatabaseName(current.rows[0].name)
  const tables = await db.execute<{ tablename: string }>(
    sql`select tablename from pg_tables where schemaname = 'public'`,
  )
  if (tables.rows.length === 0) return
  const list = tables.rows.map((t) => `"public"."${t.tablename.replace(/"/g, '""')}"`).join(', ')
  await db.execute(sql.raw(`TRUNCATE ${list} RESTART IDENTITY CASCADE`))
  const schemeId = await seedDefaultHierarchy()
  const workflowId = await seedDefaultWorkflow()
  await seedDefaultProject(schemeId, workflowId)
}

/** The id of the seeded default project (key BRK). Call it after resetDatabase(). */
export async function defaultProjectId(): Promise<string> {
  const [row] = await db.select({ id: project.id }).from(project).where(eq(project.key, 'BRK'))
  return row.id
}

/** The id of the default hierarchy scheme. Call it after resetDatabase(). */
export async function defaultSchemeId(): Promise<string> {
  const [row] = await db.select({ id: hierarchyScheme.id }).from(hierarchyScheme).where(eq(hierarchyScheme.isDefault, true))
  return row.id
}

/** The id of the default workflow. Call it after resetDatabase(). */
export async function defaultWorkflowId(): Promise<string> {
  const [row] = await db.select({ id: workflow.id }).from(workflow).where(eq(workflow.isDefault, true))
  return row.id
}

/** The ids of the default workflow's statuses, by category (To do, In progress, Done). Call it after resetDatabase(). */
export async function defaultStatusIds(): Promise<Record<StatusCategory, string>> {
  const rows = await db
    .select({ id: workflowStatus.id, category: workflowStatus.category })
    .from(workflowStatus)
    .innerJoin(workflow, eq(workflow.id, workflowStatus.workflowId))
    .where(eq(workflow.isDefault, true))
  return Object.fromEntries(rows.map((row) => [row.category, row.id])) as Record<StatusCategory, string>
}

/** The id of the first section of the default project (key BRK). Call it after resetDatabase(). */
export async function defaultSectionId(): Promise<string> {
  const [row] = await db
    .select({ id: projectSection.id })
    .from(projectSection)
    .innerJoin(project, eq(project.id, projectSection.projectId))
    .where(eq(project.key, 'BRK'))
    .orderBy(projectSection.position)
    .limit(1)
  return row.id
}

export type DefaultTypeName = 'Epic' | 'Story' | 'Task' | 'Bug' | 'Sub-task'

/** The ids of the seeded issue types, by name. Call it after resetDatabase(). */
export async function defaultTypeIds(): Promise<Record<DefaultTypeName, string>> {
  const rows = await db.select({ id: issueType.id, name: issueType.name }).from(issueType)
  return Object.fromEntries(rows.map((row) => [row.name, row.id])) as Record<DefaultTypeName, string>
}

/** Closes this test file's database pool. Call it in afterAll. */
export async function closeDatabase(): Promise<void> {
  await pool.end()
}

let userCount = 0

/** Registers a fresh synthetic user and returns a Cookie header for their session. */
export async function signUp(name = 'Test User'): Promise<{ email: string; cookie: string }> {
  userCount += 1
  const email = `test-user-${userCount}-${Date.now()}@example.com`
  const res = await auth.api.signUpEmail({
    body: { email, password: 'correct-horse-battery-staple', name },
    asResponse: true,
  })
  if (!res.ok) throw new Error(`Test sign-up failed with status ${res.status}`)
  const cookie = res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ')
  return { email, cookie }
}

/** Reads a JSON response body as `T` (tests only: no runtime validation). */
export async function body<T>(res: Response): Promise<T> {
  return (await res.json()) as T
}

/** Calls the API in-process. Pass `cookie` from signUp() to act as that user. */
export function api(path: string, init: RequestInit & { cookie?: string } = {}): Promise<Response> {
  const { cookie, ...rest } = init
  const headers = new Headers(rest.headers)
  if (cookie) headers.set('cookie', cookie)
  if (rest.body !== undefined && !headers.has('content-type')) headers.set('content-type', 'application/json')
  return Promise.resolve(app.request(path, { ...rest, headers }))
}
