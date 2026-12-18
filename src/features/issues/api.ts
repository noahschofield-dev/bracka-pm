import type { Issue, IssueStatus } from '../../../shared/issue.ts'

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...init?.headers },
  })

  if (res.status === 401) {
    // Session expired or signed out in another tab.
    window.location.assign('/login')
    throw new Error('Please sign in again')
  }

  const body = await res.json().catch(() => null)
  if (!res.ok) throw new Error(body?.error ?? `Request failed (${res.status})`)
  return body as T
}

export async function listIssues(): Promise<Issue[]> {
  return (await request<{ issues: Issue[] }>('/api/issues')).issues
}

export interface NewIssue {
  title: string
  description?: string
  status?: IssueStatus
}

export async function createIssue(input: NewIssue): Promise<Issue> {
  const body = JSON.stringify(input)
  return (await request<{ issue: Issue }>('/api/issues', { method: 'POST', body })).issue
}

export async function updateIssue(
  id: string,
  changes: Partial<Pick<Issue, 'title' | 'description' | 'status'>>,
): Promise<Issue> {
  const body = JSON.stringify(changes)
  return (await request<{ issue: Issue }>(`/api/issues/${id}`, { method: 'PATCH', body })).issue
}
