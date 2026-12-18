import type { NewProject, Project, ProjectUpdate } from '../../../shared/project.ts'
import { apiRequest } from '../../lib/api'

/** Every project, archived ones included. */
export async function listProjects(): Promise<Project[]> {
  return (await apiRequest<{ projects: Project[] }>('/api/projects')).projects
}

export async function createProject(input: NewProject): Promise<Project> {
  return (await apiRequest<{ project: Project }>('/api/projects', { method: 'POST', body: JSON.stringify(input) })).project
}

export async function updateProject(id: string, changes: ProjectUpdate): Promise<Project> {
  return (
    await apiRequest<{ project: Project }>(`/api/projects/${id}`, { method: 'PATCH', body: JSON.stringify(changes) })
  ).project
}

export async function archiveProject(id: string): Promise<Project> {
  return (await apiRequest<{ project: Project }>(`/api/projects/${id}/archive`, { method: 'POST' })).project
}

export async function restoreProject(id: string): Promise<Project> {
  return (await apiRequest<{ project: Project }>(`/api/projects/${id}/restore`, { method: 'POST' })).project
}
