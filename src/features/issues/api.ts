import type {
  BulkIssueUpdate,
  Issue,
  IssueUpdate,
  MoveIssueBody,
  MoveToProjectBody,
  MoveToProjectResult,
  NewIssue,
  PromoteIssueBody,
} from '../../../shared/issue.ts'
import { apiRequest } from '../../lib/api'

/** One project's issues, in rank order. */
export async function listIssues(projectId: string): Promise<Issue[]> {
  return (await apiRequest<{ issues: Issue[] }>(`/api/issues?projectId=${encodeURIComponent(projectId)}`)).issues
}

export async function createIssue(input: NewIssue): Promise<Issue> {
  const body = JSON.stringify(input)
  return (await apiRequest<{ issue: Issue }>('/api/issues', { method: 'POST', body })).issue
}

export async function updateIssue(id: string, changes: IssueUpdate): Promise<Issue> {
  const body = JSON.stringify(changes)
  return (await apiRequest<{ issue: Issue }>(`/api/issues/${id}`, { method: 'PATCH', body })).issue
}

/** Every label used so far, for suggestions. */
export async function listLabels(): Promise<string[]> {
  return (await apiRequest<{ labels: string[] }>('/api/labels')).labels
}

/** Re-parents and/or reorders an issue (the server checks the hierarchy rules). */
export async function moveIssue(id: string, body: MoveIssueBody): Promise<Issue> {
  return (await apiRequest<{ issue: Issue }>(`/api/issues/${id}/move`, { method: 'POST', body: JSON.stringify(body) }))
    .issue
}

/** Promotes an issue one level: under its grandparent (or at the top level), right after its old parent. */
export async function promoteIssue(id: string, body: PromoteIssueBody): Promise<Issue> {
  return (await apiRequest<{ issue: Issue }>(`/api/issues/${id}/promote`, { method: 'POST', body: JSON.stringify(body) }))
    .issue
}

/** Moves an issue and all its descendants to another project. */
export async function moveIssueToProject(id: string, body: MoveToProjectBody): Promise<MoveToProjectResult> {
  return apiRequest<MoveToProjectResult>(`/api/issues/${id}/move-to-project`, { method: 'POST', body: JSON.stringify(body) })
}

/** Adds an issue without a parent to another project. */
export async function addIssueToProject(id: string, projectId: string): Promise<Issue> {
  return (
    await apiRequest<{ issue: Issue }>(`/api/issues/${id}/projects`, { method: 'POST', body: JSON.stringify({ projectId }) })
  ).issue
}

/** Removes an issue from one of its other projects. */
export async function removeIssueFromProject(id: string, projectId: string): Promise<Issue> {
  return (await apiRequest<{ issue: Issue }>(`/api/issues/${id}/projects/${projectId}`, { method: 'DELETE' })).issue
}

/** Changes the issue's section in one project (its home project or another it is in). */
export async function setIssueSection(id: string, projectId: string, sectionId: string): Promise<Issue> {
  return (
    await apiRequest<{ issue: Issue }>(`/api/issues/${id}/projects/${projectId}`, {
      method: 'PATCH',
      body: JSON.stringify({ sectionId }),
    })
  ).issue
}

/** Changes several issues at once, all or nothing. Returns the changed issues in rank order. */
export async function bulkUpdateIssues(input: BulkIssueUpdate): Promise<Issue[]> {
  return (await apiRequest<{ issues: Issue[] }>('/api/issues/bulk', { method: 'POST', body: JSON.stringify(input) }))
    .issues
}
