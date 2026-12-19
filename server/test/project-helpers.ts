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

/** POST /api/issues/:id/projects: adds an issue without a parent to another project. */
export const addToProject = (cookie: string, issueId: string, projectId: string) =>
  api(`/api/issues/${issueId}/projects`, { ...send('POST', { projectId }), cookie })

/** DELETE /api/issues/:id/projects/:projectId */
export const removeFromProject = (cookie: string, issueId: string, projectId: string) =>
  api(`/api/issues/${issueId}/projects/${projectId}`, { ...send('DELETE'), cookie })

/** PATCH /api/issues/:id/projects/:projectId: the issue's section in that project. */
export const setSection = (cookie: string, issueId: string, projectId: string, sectionId: string) =>
  api(`/api/issues/${issueId}/projects/${projectId}`, { ...send('PATCH', { sectionId }), cookie })

export const createSection = (cookie: string, projectId: string, name: string) =>
  api(`/api/projects/${projectId}/sections`, { ...send('POST', { name }), cookie })

export const updateSection = (cookie: string, projectId: string, sectionId: string, payload: unknown) =>
  api(`/api/projects/${projectId}/sections/${sectionId}`, { ...send('PATCH', payload), cookie })

/** DELETE /api/projects/:id/sections/:sectionId?moveTo=... (leave `moveTo` out to test the refusal). */
export const deleteSection = (cookie: string, projectId: string, sectionId: string, moveTo?: string) =>
  api(`/api/projects/${projectId}/sections/${sectionId}${moveTo ? `?moveTo=${moveTo}` : ''}`, {
    ...send('DELETE'),
    cookie,
  })

/** POST /api/projects/:id/workflow: switches the project to another workflow. */
export const switchWorkflow = (cookie: string, projectId: string, payload: unknown) =>
  api(`/api/projects/${projectId}/workflow`, { ...send('POST', payload), cookie })

/** POST /api/projects/:id/scheme: switches the project to another hierarchy scheme. */
export const switchScheme = (cookie: string, projectId: string, payload: unknown) =>
  api(`/api/projects/${projectId}/scheme`, { ...send('POST', payload), cookie })
