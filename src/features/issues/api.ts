import type { BulkIssueUpdate, Issue, IssueUpdate, MoveIssueBody, NewIssue } from '../../../shared/issue.ts'
import { apiRequest } from '../../lib/api'

export async function listIssues(): Promise<Issue[]> {
  return (await apiRequest<{ issues: Issue[] }>('/api/issues')).issues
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

/** Changes several issues at once, all or nothing. Returns the changed issues in rank order. */
export async function bulkUpdateIssues(input: BulkIssueUpdate): Promise<Issue[]> {
  return (await apiRequest<{ issues: Issue[] }>('/api/issues/bulk', { method: 'POST', body: JSON.stringify(input) }))
    .issues
}
