// E41 to E44 of the "Workflows and custom statuses (phase 1)" spec for the list: filter, sort and URL.
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { computeRollups } from '../../../shared/rollup.ts'
import type { Issue } from '../../../shared/issue.ts'
import type { Workflow } from '../../../shared/workflow.ts'
import { ada, hierarchy, makeIssue, otherWorkflow, scheme, users, workflow } from '../../test/fixtures'
import { DEFAULT_COLUMN_STATE } from './listColumns'
import { EMPTY_LIST_QUERY, parseListQuery, serializeListQuery, type ListQuery } from './listQuery'
import { buildListRows, type BuildListRowsInput, type ListIssueRow } from './listRows'
import ListToolbar from './ListToolbar'

vi.mock('../issues/fields', async () => await import('../../test/fakeFields'))

let n = 0
const mk = (title: string, o: Partial<Issue> = {}) => {
  n += 1
  return makeIssue({ title, rank: `a${String(n).padStart(5, '0')}`, ...o })
}
const none = new Set<string>()
function build(issues: Issue[], o: Partial<BuildListRowsInput> = {}) {
  return buildListRows({
    projectId: 'p-brk',
    issues,
    hierarchies: [hierarchy],
    users,
    workflows: [workflow, otherWorkflow],
    rollups: computeRollups(issues),
    query: EMPTY_LIST_QUERY,
    currentUserId: ada.id,
    today: '2026-12-16',
    expandedIds: none,
    pinnedIds: none,
    addingUnder: none,
    ...o,
  })
}
const titles = (rows: ReturnType<typeof build>['rows']) => rows.filter((r): r is ListIssueRow => r.kind === 'issue').map((r) => r.title)
const q = (o: Partial<ListQuery>): ListQuery => ({ ...EMPTY_LIST_QUERY, ...o })

describe('list rows with several workflows', () => {
  it('E42: each row carries its own status name, colour, category and position', () => {
    const rows = build([mk('own'), mk('foreign', { statusId: 'st2-review', statusCategory: 'in_progress' })]).rows as ListIssueRow[]
    const own = rows.find((r) => r.title === 'own')!
    const foreign = rows.find((r) => r.title === 'foreign')!
    expect(own).toMatchObject({ statusName: 'To do', statusColor: '#475569', statusCategory: 'todo', statusPosition: 0 })
    expect(foreign).toMatchObject({ statusName: 'In review', statusColor: '#d97706', statusCategory: 'in_progress', statusPosition: 1 })
  })

  it('E42: sorting by status uses category, then position, then name (across workflows)', () => {
    const issues = [
      mk('done', { statusId: 'st-done', statusCategory: 'done' }),
      mk('review', { statusId: 'st2-review', statusCategory: 'in_progress' }),
      mk('draft', { statusId: 'st2-draft', statusCategory: 'todo' }),
      mk('todo', { statusId: 'st-todo', statusCategory: 'todo' }),
      mk('progress', { statusId: 'st-progress', statusCategory: 'in_progress' }),
    ]
    // todo: "To do" (0) and "Draft" (0) tie on position, so the name decides: Draft before To do.
    expect(titles(build(issues, { query: q({ sort: 'status' }) }).rows)).toEqual(['draft', 'todo', 'progress', 'review', 'done'])
    expect(titles(build(issues, { query: q({ sort: 'status', dir: 'desc' }) }).rows)).toEqual(['done', 'review', 'progress', 'todo', 'draft'])
  })

  it('E42: the status filter keeps exactly the chosen status ids, also from another workflow', () => {
    const issues = [mk('a'), mk('b', { statusId: 'st2-review', statusCategory: 'in_progress' }), mk('c', { statusId: 'st2-draft', statusCategory: 'todo' })]
    expect(titles(build(issues, { query: q({ statuses: ['st2-review'] }) }).rows)).toEqual(['b'])
    expect(titles(build(issues, { query: q({ statuses: ['st-todo', 'st2-draft'] }) }).rows).sort()).toEqual(['a', 'c'])
  })

  it('E42: unknown status ids and the old "done" value are ignored, not filtering everything away', () => {
    const issues = [mk('a'), mk('b', { statusId: 'st-done', statusCategory: 'done' })]
    expect(titles(build(issues, { query: q({ statuses: ['done'] }) }).rows).sort()).toEqual(['a', 'b'])
    expect(titles(build(issues, { query: q({ statuses: ['gone', 'st-done'] }) }).rows)).toEqual(['b'])
  })

  it('E41: without workflows, rows fall back on the category label and no colour', () => {
    const rows = build([mk('x', { statusId: 'st-done', statusCategory: 'done' })], { workflows: null }).rows as ListIssueRow[]
    expect(rows[0]).toMatchObject({ statusName: 'Done', statusColor: null })
  })
})

describe('list query URL', () => {
  it('E42: ?status= ids round-trip; a legacy ?status=done is kept in the query but harmless', () => {
    const parsed = parseListQuery(new URLSearchParams('status=st-done&status=st2-draft&status=st-done'))
    expect(parsed.statuses).toEqual(['st-done', 'st2-draft'])
    expect(serializeListQuery(parsed).getAll('status')).toEqual(['st-done', 'st2-draft'])
    expect(parseListQuery(new URLSearchParams('status=done')).statuses).toEqual(['done'])
  })
})

describe('ListToolbar status filter', () => {
  function setup(workflows: Workflow[] | null, query: Partial<ListQuery> = {}) {
    const onChange = vi.fn()
    render(
      <ListToolbar
        query={{ ...EMPTY_LIST_QUERY, ...query }}
        onChange={onChange}
        hierarchies={[scheme]}
        workflows={workflows}
        users={users}
        labels={[]}
        currentUser={ada}
        filtered={false}
        onExpandAll={vi.fn()}
        onCollapseAll={vi.fn()}
        columns={DEFAULT_COLUMN_STATE}
        onColumnsChange={vi.fn()}
      />,
    )
    return { onChange }
  }

  it('E42: same-named statuses are told apart by the workflow name, the project\'s own keeping plain names', () => {
    const same: Workflow = {
      ...otherWorkflow,
      statuses: otherWorkflow.statuses.map((s) => (s.category === 'done' ? { ...s, name: 'Done' } : s)),
    }
    setup([workflow, same])
    const options = within(screen.getByRole('listbox', { name: 'Status' })).getAllByRole('option').map((o) => o.textContent)
    expect(options).toEqual(['To do', 'In progress', 'Done', 'Draft (Publishing)', 'In review (Publishing)', 'Done (Publishing)'])
  })

  it('E41: the status filter is disabled while the workflows are not available', () => {
    setup(null)
    expect(screen.getByRole('listbox', { name: 'Status' })).toBeDisabled()
  })
})
