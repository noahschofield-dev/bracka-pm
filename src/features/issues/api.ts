import type { Issue, IssueUpdate, NewIssue } from '../../../shared/issue.ts'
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
