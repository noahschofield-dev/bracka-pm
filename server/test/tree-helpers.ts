// Small helpers for the hierarchy and tree tests (synthetic data only).
import type { Hierarchy, HierarchyMode, HierarchyScheme } from '../../shared/hierarchy.ts'
import type { Issue, NewIssue } from '../../shared/issue.ts'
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

/** The URL prefix of the default scheme's level and type routes: /api/hierarchy-schemes/<id>. */
export async function hierarchyPath(): Promise<string> {
  return `/api/hierarchy-schemes/${await defaultSchemeId()}`
}
