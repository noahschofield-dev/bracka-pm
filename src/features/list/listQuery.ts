// The List page's search, filters and sort, and how they are kept in the URL.
import { ISSUE_PRIORITIES, type IssuePriority } from '../../../shared/issue.ts'
import { LIST_SORT_KEYS, type ListSortKey } from './listColumns'

export const LIST_DUE_FILTERS = ['overdue', 'week'] as const
export type ListDueFilter = (typeof LIST_DUE_FILTERS)[number]

export const SEARCH_MAX = 200

export interface ListQuery {
  /** Trimmed, at most 200 characters. '' means no search. */
  q: string
  /** Issue type ids. */
  types: string[]
  /** Status ids (of any workflow). Unknown ids are ignored when filtering. */
  statuses: string[]
  /** 'me', 'unassigned' or a user id. */
  assignees: string[]
  priorities: IssuePriority[]
  /** Label names, matched case-insensitively. */
  labels: string[]
  due: ListDueFilter | null
  /** null means manual (rank) order. */
  sort: ListSortKey | null
  dir: 'asc' | 'desc'
}

export const EMPTY_LIST_QUERY: ListQuery = {
  q: '',
  types: [],
  statuses: [],
  assignees: [],
  priorities: [],
  labels: [],
  due: null,
  sort: null,
  dir: 'asc',
}

function unique(values: string[], caseInsensitive = false): string[] {
  const seen = new Set<string>()
  return values.filter((value) => {
    const key = caseInsensitive ? value.toLowerCase() : value
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

const known = <T extends string>(values: string[], allowed: readonly T[]): T[] =>
  unique(values).filter((v): v is T => (allowed as readonly string[]).includes(v))

export function parseListQuery(params: URLSearchParams): ListQuery {
  const due = params.get('due')
  const sort = params.get('sort')
  const validSort = sort !== null && (LIST_SORT_KEYS as readonly string[]).includes(sort) ? (sort as ListSortKey) : null
  return {
    q: (params.get('q') ?? '').trim().slice(0, SEARCH_MAX).trim(),
    types: unique(params.getAll('type').filter(Boolean)),
    statuses: unique(params.getAll('status').filter(Boolean)),
    assignees: unique(params.getAll('assignee').filter(Boolean)),
    priorities: known(params.getAll('priority'), ISSUE_PRIORITIES),
    labels: unique(params.getAll('label').filter(Boolean), true),
    due: due !== null && (LIST_DUE_FILTERS as readonly string[]).includes(due) ? (due as ListDueFilter) : null,
    sort: validSort,
    dir: validSort !== null && params.get('dir') === 'desc' ? 'desc' : 'asc',
  }
}

/** Parameters in a fixed order. Empty values and defaults are left out. */
export function serializeListQuery(query: ListQuery): URLSearchParams {
  const params = new URLSearchParams()
  const q = query.q.trim().slice(0, SEARCH_MAX)
  if (q !== '') params.set('q', q)
  for (const value of unique(query.types)) params.append('type', value)
  for (const value of unique(query.statuses)) params.append('status', value)
  for (const value of unique(query.assignees)) params.append('assignee', value)
  for (const value of unique(query.priorities)) params.append('priority', value)
  for (const value of unique(query.labels, true)) params.append('label', value)
  if (query.due) params.set('due', query.due)
  if (query.sort) {
    params.set('sort', query.sort)
    if (query.dir === 'desc') params.set('dir', 'desc')
  }
  return params
}

/** True when the search or any filter is set. A sort alone isn't filtering. */
export function isFiltered(query: ListQuery): boolean {
  return (
    query.q !== '' ||
    query.types.length > 0 ||
    query.statuses.length > 0 ||
    query.assignees.length > 0 ||
    query.priorities.length > 0 ||
    query.labels.length > 0 ||
    query.due !== null
  )
}
