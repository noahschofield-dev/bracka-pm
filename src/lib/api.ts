import type { ApiErrorBody } from '../../shared/api.ts'
import type { HierarchyConflicts } from '../../shared/hierarchy.ts'

/** An API error that keeps the extra fields from the response body. */
export class ApiError extends Error {
  status: number
  field?: string
  conflicts?: HierarchyConflicts

  constructor(message: string, status: number, extra: { field?: string; conflicts?: HierarchyConflicts } = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.field = extra.field
    this.conflicts = extra.conflicts
  }
}

/** Calls the API with JSON headers. A 401 sends the user to /login; other failures throw ApiError. */
export async function apiRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...init?.headers },
  })

  if (res.status === 401) {
    // Session expired or signed out in another tab.
    window.location.assign('/login')
    throw new ApiError('Please sign in again', 401)
  }

  const body: unknown = await res.json().catch(() => null)
  if (!res.ok) {
    const error = body as Partial<ApiErrorBody> | null
    throw new ApiError(error?.error ?? `Request failed (${res.status})`, res.status, {
      field: error?.field,
      conflicts: error?.conflicts,
    })
  }
  return body as T
}
