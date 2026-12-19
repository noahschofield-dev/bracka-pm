import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  ArrowsInLineVerticalIcon,
  ArrowsOutLineVerticalIcon,
  MagnifyingGlassIcon,
  SortAscendingIcon,
  SortDescendingIcon,
  XIcon,
} from '@phosphor-icons/react'
import PageButton from '../../components/Buttons/PageButton'
import type { HierarchyScheme } from '../../../shared/hierarchy.ts'
import { ISSUE_PRIORITIES, ISSUE_PRIORITY_LABELS, type IssuePriority } from '../../../shared/issue.ts'
import type { Workflow } from '../../../shared/workflow.ts'
import type { UserSummary } from '../../../shared/user.ts'
import IssueTypeIcon from '../hierarchy/IssueTypeIcon'
import { StatusDot } from '../workflows/StatusBadge'
import { MultiOptionSelect, OptionSelect } from '../issues/fields'
import PriorityIcon from '../issues/PriorityIcon'
import ColumnsMenu from './ColumnsMenu'
import { LIST_COLUMNS, LIST_SORT_KEYS, type ListColumnState, type ListSortKey } from './listColumns'
import { EMPTY_LIST_QUERY, SEARCH_MAX, type ListDueFilter, type ListQuery } from './listQuery'

interface ListToolbarProps {
  query: ListQuery
  onChange: (query: ListQuery) => void
  /** The schemes the listed issues use, the open project's first. Null when they couldn't be loaded. */
  hierarchies: HierarchyScheme[] | null
  /** The workflows the listed issues use, the open project's first. Null when they couldn't be loaded. */
  workflows: Workflow[] | null
  /** Null when the people couldn't be loaded. */
  users: UserSummary[] | null
  labels: string[]
  currentUser: UserSummary | null
  filtered: boolean
  onExpandAll: () => void
  onCollapseAll: () => void
  columns: ListColumnState
  onColumnsChange: (state: ListColumnState) => void
}

const SEARCH_DELAY_MS = 250
const EXPAND_HINT = 'Clear the search and filters to expand or collapse everything'

const PRIORITY_OPTIONS = ISSUE_PRIORITIES.map((value) => ({
  value,
  label: ISSUE_PRIORITY_LABELS[value],
  icon: <PriorityIcon priority={value} />,
}))
const DUE_OPTIONS: { value: ListDueFilter | ''; label: string }[] = [
  { value: '', label: 'Any due date' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'week', label: 'Due this week' },
]
const SORT_OPTIONS: { value: ListSortKey | ''; label: string }[] = [
  { value: '', label: 'Manual order' },
  ...LIST_SORT_KEYS.map((key) => ({ value: key, label: LIST_COLUMNS[key].header })),
]

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="list-toolbar__field">
      <label className="list-toolbar__label" htmlFor={id}>
        {label}
      </label>
      {children}
    </div>
  )
}

export default function ListToolbar({
  query,
  onChange,
  hierarchies,
  workflows,
  users,
  labels,
  currentUser,
  filtered,
  onExpandAll,
  onCollapseAll,
  columns,
  onColumnsChange,
}: ListToolbarProps) {
  // The search box keeps its own text and applies it 250ms after the last keystroke.
  const [text, setText] = useState(query.q)
  const [seenQ, setSeenQ] = useState(query.q)
  const [sentQ, setSentQ] = useState(query.q)
  if (query.q !== seenQ) {
    // The query changed. If it wasn't our own doing (Clear filters, a link), the box follows it.
    setSeenQ(query.q)
    if (query.q !== sentQ) {
      setText(query.q)
      setSentQ(query.q)
    }
  }

  useEffect(() => {
    const next = text.trim().slice(0, SEARCH_MAX)
    if (next === query.q) return
    const timer = window.setTimeout(() => {
      setSentQ(next)
      onChange({ ...query, q: next })
    }, SEARCH_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [text, query, onChange])

  function applySearch(value: string) {
    const next = value.trim().slice(0, SEARCH_MAX)
    setSentQ(next)
    if (next !== query.q) onChange({ ...query, q: next })
  }

  // The open project's statuses by their names; those of other workflows get the workflow's name, so
  // same-named statuses can be told apart.
  const statusOptions = useMemo(
    () =>
      (workflows ?? []).flatMap((workflow, index) =>
        workflow.statuses.map((status) => ({
          value: status.id,
          label: index === 0 ? status.name : `${status.name} (${workflow.name})`,
          icon: <StatusDot color={status.color} />,
        })),
      ),
    [workflows],
  )
  const knownStatusIds = useMemo(() => new Set(statusOptions.map((option) => option.value)), [statusOptions])

  const typeOptions = useMemo(
    () =>
      (hierarchies ?? []).flatMap((scheme, index) =>
        scheme.levels.flatMap((level) =>
          level.types.map((type) => ({
            value: type.id,
            // The first scheme (the open project's) keeps plain names. Types of other schemes say which scheme they are in.
            label: index === 0 ? type.name : `${type.name} (${scheme.name})`,
            icon: <IssueTypeIcon icon={type.icon} color={type.color} />,
          })),
        ),
      ),
    [hierarchies],
  )
  const knownTypeIds = new Set(typeOptions.map((o) => o.value))
  const assigneeOptions = useMemo(
    () => [
      // "Me" needs to know who "me" is.
      ...(currentUser ? [{ value: 'me', label: 'Me' }] : []),
      { value: 'unassigned', label: 'Unassigned' },
      ...(users ?? []).map((u) => ({ value: u.id, label: u.name })),
    ],
    [currentUser, users],
  )
  const labelOptions = useMemo(() => labels.map((name) => ({ value: name, label: name })), [labels])

  const set = (patch: Partial<ListQuery>) => onChange({ ...query, ...patch })
  const sortSelected = query.sort !== null

  return (
    <div className="list-toolbar" role="search" aria-label="Search and filter issues">
      <Field id="list-search" label="Search">
        <span className="list-toolbar__search">
          <MagnifyingGlassIcon size={14} aria-hidden="true" />
          <input
            id="list-search"
            type="search"
            className="form-control"
            placeholder="Search by key or summary"
            maxLength={SEARCH_MAX}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                applySearch(text)
              } else if (e.key === 'Escape' && text !== '') {
                e.preventDefault()
                setText('')
                applySearch('')
              }
            }}
          />
        </span>
      </Field>
      <Field id="list-filter-type" label="Type">
        <MultiOptionSelect
          id="list-filter-type"
          options={typeOptions}
          value={query.types.filter((id) => knownTypeIds.has(id))}
          onChange={(types) => set({ types })}
          placeholder="Any type"
          disabled={hierarchies === null}
        />
      </Field>
      <Field id="list-filter-status" label="Status">
        <MultiOptionSelect
          id="list-filter-status"
          options={statusOptions}
          value={query.statuses.filter((id) => knownStatusIds.has(id))}
          onChange={(statuses) => set({ statuses })}
          placeholder="Any status"
          disabled={workflows === null}
        />
      </Field>
      <Field id="list-filter-assignee" label="Assignee">
        <MultiOptionSelect
          id="list-filter-assignee"
          options={assigneeOptions}
          value={query.assignees}
          onChange={(assignees) => set({ assignees })}
          placeholder="Anyone"
        />
      </Field>
      <Field id="list-filter-priority" label="Priority">
        <MultiOptionSelect<IssuePriority>
          id="list-filter-priority"
          options={PRIORITY_OPTIONS}
          value={query.priorities}
          onChange={(priorities) => set({ priorities })}
          placeholder="Any priority"
        />
      </Field>
      <Field id="list-filter-label" label="Label">
        <MultiOptionSelect
          id="list-filter-label"
          options={labelOptions}
          value={query.labels}
          onChange={(next) => set({ labels: next })}
          placeholder="Any label"
        />
      </Field>
      <Field id="list-filter-due" label="Due">
        <OptionSelect<ListDueFilter | ''>
          id="list-filter-due"
          options={DUE_OPTIONS}
          value={query.due ?? ''}
          onChange={(due) => set({ due: due === '' ? null : due })}
        />
      </Field>
      <Field id="list-sort" label="Sort by">
        <OptionSelect<ListSortKey | ''>
          id="list-sort"
          options={SORT_OPTIONS}
          value={query.sort ?? ''}
          onChange={(sort) => set({ sort: sort === '' ? null : sort })}
        />
      </Field>
      <PageButton
        variant="tertiary"
        title={query.dir === 'asc' ? 'Ascending' : 'Descending'}
        icon={query.dir === 'asc' ? <SortAscendingIcon size={14} /> : <SortDescendingIcon size={14} />}
        aria-label={`Sort direction: ${query.dir === 'asc' ? 'ascending' : 'descending'}`}
        disabled={!sortSelected}
        onClick={() => set({ dir: query.dir === 'asc' ? 'desc' : 'asc' })}
      />
      {filtered && (
        <PageButton
          variant="tertiary"
          title="Clear filters"
          icon={<XIcon size={14} />}
          onClick={() => onChange({ ...EMPTY_LIST_QUERY, sort: query.sort, dir: query.dir })}
        />
      )}
      <div className="list-toolbar__spacer" />
      <button
        type="button"
        className="page-button page-button--secondary"
        disabled={filtered}
        title={filtered ? EXPAND_HINT : undefined}
        onClick={onExpandAll}
      >
        <ArrowsOutLineVerticalIcon size={14} aria-hidden="true" />
        <span className="page-button__text">Expand all</span>
      </button>
      <button
        type="button"
        className="page-button page-button--secondary"
        disabled={filtered}
        title={filtered ? EXPAND_HINT : undefined}
        onClick={onCollapseAll}
      >
        <ArrowsInLineVerticalIcon size={14} aria-hidden="true" />
        <span className="page-button__text">Collapse all</span>
      </button>
      <ColumnsMenu columns={columns} onChange={onColumnsChange} />
    </div>
  )
}
