// Small helpers for the hierarchy and tree tests (synthetic data only).
import type { Hierarchy } from '../../shared/hierarchy.ts'
import type { Issue } from '../../shared/issue.ts'
import { api, body } from './helpers.ts'

export type ErrBody = {
  error: string
  field?: string
  conflicts?: { count: number; issues: { id: string; number: number; title: string }[] }
}

export const send = (method: string, payload?: unknown) => ({
  method,
  body: payload === undefined ? undefined : JSON.stringify(payload),
})

export async function getHierarchy(cookie: string): Promise<Hierarchy> {
  return (await body<{ hierarchy: Hierarchy }>(await api('/api/hierarchy', { cookie }))).hierarchy
}

export async function createIssue(
  cookie: string,
  payload: { title: string; typeId?: string; parentId?: string; status?: string },
): Promise<Issue> {
  const res = await api('/api/issues', { ...send('POST', payload), cookie })
  if (res.status !== 201) throw new Error(`create failed: ${res.status} ${await res.text()}`)
  return (await body<{ issue: Issue }>(res)).issue
}

export async function listIssues(cookie: string): Promise<Issue[]> {
  return (await body<{ issues: Issue[] }>(await api('/api/issues', { cookie }))).issues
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
