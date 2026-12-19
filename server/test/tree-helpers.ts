// Small helpers for the hierarchy and tree tests (synthetic data only).
import type { Hierarchy, HierarchyMode, HierarchyScheme } from '../../shared/hierarchy.ts'
import type { Issue, NewIssue } from '../../shared/issue.ts'
import { sql } from 'drizzle-orm'
import { db } from '../db/index.ts'
import { api, body, defaultProjectId, defaultSchemeId } from './helpers.ts'

export type ErrBody = {
  error: string
  field?: string
  conflicts?: { count: number; issues: { id: string; key: string; number: number; title: string }[] }
}

export const send = (method: string, payload?: unknown) => ({
  method,
  body: payload === undefined ? undefined : JSON.stringify(payload),
})

/** One scheme's levels and types. Without a `schemeId` it reads the default scheme. */
export async function getHierarchy(cookie: string, schemeId?: string): Promise<Hierarchy> {
  const id = schemeId ?? (await defaultSchemeId())
  return (await body<{ scheme: HierarchyScheme }>(await api(`/api/hierarchy-schemes/${id}`, { cookie }))).scheme
}

/** POST /api/hierarchy-schemes: creates a scheme (empty, or a copy with `copyFromId`). */
export async function createScheme(cookie: string, payload: { name: string; copyFromId?: string; mode?: HierarchyMode }): Promise<HierarchyScheme> {
  const res = await api('/api/hierarchy-schemes', { ...send('POST', payload), cookie })
  if (res.status !== 201) throw new Error(`create scheme failed: ${res.status} ${await res.text()}`)
  return (await body<{ scheme: HierarchyScheme }>(res)).scheme
}

/** Creates an issue. Without a `projectId` it goes into the default project (BRK). */
export async function createIssue(
  cookie: string,
  payload: Omit<NewIssue, 'projectId'> & { projectId?: string },
): Promise<Issue> {
  const projectId = payload.projectId ?? (await defaultProjectId())
  const res = await api('/api/issues', { ...send('POST', { ...payload, projectId }), cookie })
  if (res.status !== 201) throw new Error(`create failed: ${res.status} ${await res.text()}`)
  return (await body<{ issue: Issue }>(res)).issue
}

/** Lists a project's issues. Without a `projectId` it lists the default project (BRK). */
export async function listIssues(cookie: string, projectId?: string): Promise<Issue[]> {
  const id = projectId ?? (await defaultProjectId())
  return (await body<{ issues: Issue[] }>(await api(`/api/issues?projectId=${id}`, { cookie }))).issues
}

export function levelNames(h: Hierarchy): string[] {
  return h.levels.map((l) => l.name)
}

export function expectContiguous(h: Hierarchy): void {
  h.levels.forEach((l, i) => {
    if (l.position !== i) throw new Error(`level ${l.name} position ${l.position} != ${i}`)
    l.types.forEach((t, j) => {
      if (t.position !== j) throw new Error(`type ${t.name} position ${t.position} != ${j}`)
    })
  })
}

/**
 * Fills `path` and `depth` from `parentId` for issue rows inserted straight into the database (the
 * API does it for real requests). Parents may appear anywhere in `rows`, but must all be in it.
 */
export function withTreePaths<T extends { id?: string; parentId?: string | null }>(
  rows: T[],
): (T & { path: string[]; depth: number })[] {
  const byId = new Map(rows.flatMap((row) => (row.id ? [[row.id, row] as const] : [])))
  const pathOf = (row: T): string[] => {
    if (!row.parentId) return []
    const parent = byId.get(row.parentId)
    if (!parent) throw new Error(`withTreePaths: parent ${row.parentId} is not in the rows`)
    return [...pathOf(parent), row.parentId]
  }
  return rows.map((row) => {
    const path = pathOf(row)
    return { ...row, path, depth: path.length }
  })
}

/**
 * Fails when any issue's `path` or `depth` differs from a recursive walk of `parent_id` (I19).
 * Meant for `afterEach`. It walks the tree with a recursive query, as the reference.
 */
export async function expectTreeConsistent(): Promise<void> {
  const result = await db.execute<{ id: string; depth: number; path: string[]; want_depth: number; want_path: string[] }>(sql`
    with recursive walk(id, depth, path) as (
      select id, 0, array[]::uuid[] from issue where parent_id is null
      union all
      select c.id, w.depth + 1, w.path || w.id from walk w join issue c on c.parent_id = w.id
    )
    select i.id, i.depth, i.path::text[] as path, coalesce(w.depth, -1) as want_depth, coalesce(w.path::text[], array[]::text[]) as want_path
    from issue i left join walk w on w.id = i.id
    where w.id is null or i.depth <> w.depth or i.path <> w.path
    limit 5
  `)
  if (result.rows.length > 0) {
    throw new Error(`issue path/depth don't match parent_id: ${JSON.stringify(result.rows)}`)
  }
}

/** The URL prefix of the default scheme's level and type routes: /api/hierarchy-schemes/<id>. */
export async function hierarchyPath(): Promise<string> {
  return `/api/hierarchy-schemes/${await defaultSchemeId()}`
}
