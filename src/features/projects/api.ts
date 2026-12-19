import type { TypeMap, TypeUsage } from '../../../shared/hierarchy.ts'
import type { NewProject, Project, ProjectUpdate } from '../../../shared/project.ts'
import type { StatusMap, StatusUsage } from '../../../shared/workflow.ts'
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

/** Adds a section at the end of the project. Returns the whole project. */
export async function createSection(projectId: string, name: string): Promise<Project> {
  return (
    await apiRequest<{ project: Project }>(`/api/projects/${projectId}/sections`, {
      method: 'POST',
      body: JSON.stringify({ name }),
    })
  ).project
}

/** Renames and/or moves a section. Returns the whole project. */
export async function updateSection(
  projectId: string,
  sectionId: string,
  changes: { name?: string; position?: number },
): Promise<Project> {
  return (
    await apiRequest<{ project: Project }>(`/api/projects/${projectId}/sections/${sectionId}`, {
      method: 'PATCH',
      body: JSON.stringify(changes),
    })
  ).project
}

/** Deletes a section; its work items move to `moveTo`. Returns the whole project. */
export async function deleteSection(projectId: string, sectionId: string, moveTo: string): Promise<Project> {
  return (
    await apiRequest<{ project: Project }>(
      `/api/projects/${projectId}/sections/${sectionId}?moveTo=${encodeURIComponent(moveTo)}`,
      { method: 'DELETE' },
    )
  ).project
}

/** The types the project's own issues use, with counts (extra items from other projects aren't counted). */
export async function getTypeUsage(projectId: string): Promise<TypeUsage[]> {
  return (await apiRequest<{ types: TypeUsage[] }>(`/api/projects/${projectId}/type-usage`)).types
}

/** Switches the project to another hierarchy scheme, mapping the types in use. Returns the project. */
export async function switchScheme(projectId: string, input: { schemeId: string; typeMap?: TypeMap }): Promise<Project> {
  return (
    await apiRequest<{ project: Project }>(`/api/projects/${projectId}/scheme`, {
      method: 'POST',
      body: JSON.stringify(input),
    })
  ).project
}

/** The statuses the project's own issues use, with counts (extra items from other projects aren't counted). */
export async function getStatusUsage(projectId: string): Promise<StatusUsage[]> {
  return (await apiRequest<{ statuses: StatusUsage[] }>(`/api/projects/${projectId}/status-usage`)).statuses
}

/** Switches the project to another workflow, mapping the statuses in use. Returns the project. */
export async function switchWorkflow(projectId: string, input: { workflowId: string; statusMap?: StatusMap }): Promise<Project> {
  return (
    await apiRequest<{ project: Project }>(`/api/projects/${projectId}/workflow`, {
      method: 'POST',
      body: JSON.stringify(input),
    })
  ).project
}
