// Small helpers for the hierarchy and tree tests (synthetic data only).
import type { Hierarchy } from '../../shared/hierarchy.ts'
import type { Issue, NewIssue } from '../../shared/issue.ts'
import { api, body, defaultProjectId } from './helpers.ts'

export type ErrBody = {
  error: string
  field?: string
  conflicts?: { count: number; issues: { id: string; key: string; number: number; title: string }[] }
}

export const send = (method: string, payload?: unknown) => ({
  method,
  body: payload === undefined ? undefined : JSON.stringify(payload),
})

export async function getHierarchy(cookie: string): Promise<Hierarchy> {
  return (await body<{ hierarchy: Hierarchy }>(await api('/api/hierarchy', { cookie }))).hierarchy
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
