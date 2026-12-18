// Helpers for the project tests (synthetic data only).
import type { Issue } from '../../shared/issue.ts'
import type { NewProject, Project } from '../../shared/project.ts'
import { api, body } from './helpers.ts'
import { send } from './tree-helpers.ts'

export async function createProject(cookie: string, payload: NewProject): Promise<Project> {
  const res = await api('/api/projects', { ...send('POST', payload), cookie })
  if (res.status !== 201) throw new Error(`create project failed: ${res.status} ${await res.text()}`)
  return (await body<{ project: Project }>(res)).project
}

export const patchProject = (cookie: string, id: string, payload: unknown) =>
  api(`/api/projects/${id}`, { ...send('PATCH', payload), cookie })

export const archiveProject = (cookie: string, id: string) =>
  api(`/api/projects/${id}/archive`, { ...send('POST'), cookie })

export const restoreProject = (cookie: string, id: string) =>
  api(`/api/projects/${id}/restore`, { ...send('POST'), cookie })

export async function listProjects(cookie: string): Promise<Project[]> {
  return (await body<{ projects: Project[] }>(await api('/api/projects', { cookie }))).projects
}

export async function byKey(cookie: string, key: string): Promise<Response> {
  return api(`/api/issues/by-key/${encodeURIComponent(key)}`, { cookie })
}

export async function issueByKey(cookie: string, key: string): Promise<Issue> {
  const res = await byKey(cookie, key)
  if (res.status !== 200) throw new Error(`by-key ${key} failed: ${res.status}`)
  return (await body<{ issue: Issue }>(res)).issue
}
