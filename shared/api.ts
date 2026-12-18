// The error body every API route returns. Keep this file free of runtime dependencies.
import type { HierarchyConflicts } from './hierarchy.ts'

export interface ApiErrorBody {
  error: string
  /** The request field the error is about, when there is one. */
  field?: string
  /** Issues that block a hierarchy change. */
  conflicts?: HierarchyConflicts
}
