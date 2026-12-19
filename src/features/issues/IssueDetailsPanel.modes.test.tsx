// E28, E30, E31, E33, E34 and E39: the details panel in flexible and free schemes.
import { render, screen } from '@testing-library/react'
import { useMemo } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Hierarchy } from '../../../shared/hierarchy.ts'
import type { Issue } from '../../../shared/issue.ts'
import { computeRollups } from '../../../shared/rollup.ts'
import { SidePanelSlotContext } from '../../components/Layout/SidePanelSlot'
import { ada, flexibleScheme, freeScheme, hierarchy, makeIssue, users, workflow } from '../../test/fixtures'
import IssueDetailsPanel from './IssueDetailsPanel'

vi.mock('./fields', async () => await import('../../test/fakeFields'))

function Harness({ issue, issues, h }: { issue: Issue; issues: Issue[]; h: Hierarchy }) {
  const slot = useMemo(() => document.body.appendChild(document.createElement('div')), [])
  const rollups = useMemo(() => computeRollups(issues), [issues])
  return (
    <SidePanelSlotContext.Provider value={slot}>
      <IssueDetailsPanel
        open
        issue={issue}
        issues={issues}
        workflows={[workflow]}
        hierarchy={h}
        users={users}
        labels={[]}
        currentUser={ada}
        rollups={rollups}
        onClose={vi.fn()}
        onUpdate={vi.fn()}
        onOpenIssue={vi.fn()}
        onAddChild={vi.fn()}
      />
    </SidePanelSlotContext.Provider>
  )
}
const parentSelect = () => screen.getByLabelText('Parent') as HTMLSelectElement
const parentLabels = () => Array.from(parentSelect().options).map((o) => o.textContent)

beforeEach(() => vi.clearAllMocks())

describe('E28 and E30: the Parent field', () => {
  it('flexible: a Sub-task can have an Epic or a Task as its parent', async () => {
    const epic = makeIssue({ id: 'e', number: 1, title: 'Epic one', typeId: 't4-epic' })
    const task = makeIssue({ id: 't', number: 2, title: 'Task one', typeId: 't4-task' })
    const sub = makeIssue({ id: 's', number: 3, title: 'Sub one', typeId: 't4-sub', parentId: 'e' })
    render(<Harness issue={sub} issues={[epic, task, sub]} h={flexibleScheme} />)
    await screen.findByText('Sub one')
    expect(parentLabels()).toEqual(['None', 'BRK-2 Task one', 'BRK-1 Epic one'])
    expect(parentSelect().value).toBe('e')
  })

  it('flexible: an Epic shows the muted "Top-level issues have no parent."', async () => {
    const epic = makeIssue({ id: 'e', number: 1, title: 'Epic one', typeId: 't4-epic' })
    render(<Harness issue={epic} issues={[epic]} h={flexibleScheme} />)
    expect(await screen.findByText('Top-level issues have no parent.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Parent')).toBeNull()
  })

  it('free: a type on the first level has a Parent field, and it leaves out the item and its descendants', async () => {
    const a = makeIssue({ id: 'a', number: 1, title: 'Item A', typeId: 't3-task' })
    const b = makeIssue({ id: 'b', number: 2, title: 'Item B', typeId: 't3-task', parentId: 'a' })
    const c = makeIssue({ id: 'c', number: 3, title: 'Item C', typeId: 't3-task' })
    render(<Harness issue={a} issues={[a, b, c]} h={freeScheme} />)
    await screen.findByText('Item A')
    expect(screen.queryByText('Top-level issues have no parent.')).toBeNull()
    expect(parentLabels()).toEqual(['None', 'BRK-3 Item C'])
  })

  it('strict: unchanged, an Epic has no Parent field', async () => {
    const epic = makeIssue({ id: 'e', number: 1, title: 'Epic one', typeId: 't-epic' })
    render(<Harness issue={epic} issues={[epic]} h={hierarchy} />)
    expect(await screen.findByText('Top-level issues have no parent.')).toBeInTheDocument()
  })
})

describe('E31: "Add child issue"', () => {
  it('free: shown on every item', async () => {
    const a = makeIssue({ id: 'a', number: 1, title: 'Item A', typeId: 't3-approval' })
    render(<Harness issue={a} issues={[a]} h={freeScheme} />)
    expect(await screen.findByRole('button', { name: 'Add child issue' })).toBeInTheDocument()
  })

  it('free with a max depth: hidden on an item at the max depth, shown above it', async () => {
    const limited = { ...freeScheme, maxDepth: 2 }
    const a = makeIssue({ id: 'a', number: 1, title: 'Item A', typeId: 't3-task' })
    const b = makeIssue({ id: 'b', number: 2, title: 'Item B', typeId: 't3-task', parentId: 'a' })
    const { unmount } = render(<Harness issue={b} issues={[a, b]} h={limited} />)
    await screen.findByText('Item B')
    expect(screen.queryByRole('button', { name: 'Add child issue' })).toBeNull()
    unmount()
    render(<Harness issue={a} issues={[a, b]} h={limited} />)
    expect(await screen.findByRole('button', { name: 'Add child issue' })).toBeInTheDocument()
  })

  it('flexible: hidden on the last level and when no level below has types, shown otherwise', async () => {
    const epic = makeIssue({ id: 'e', number: 1, title: 'Epic one', typeId: 't4-epic' })
    const sub = makeIssue({ id: 's', number: 2, title: 'Sub one', typeId: 't4-sub' })
    const { unmount } = render(<Harness issue={sub} issues={[epic, sub]} h={flexibleScheme} />)
    await screen.findByText('Sub one')
    expect(screen.queryByRole('button', { name: 'Add child issue' })).toBeNull()
    unmount()
    const gap: Hierarchy = { ...flexibleScheme, levels: flexibleScheme.levels.map((l, i) => (i === 1 ? { ...l, types: [] } : l)) }
    render(<Harness issue={epic} issues={[epic, sub]} h={gap} />)
    expect(await screen.findByRole('button', { name: 'Add child issue' })).toBeInTheDocument()
  })
})

describe('E33: the depth line', () => {
  const labelled: Hierarchy = { ...freeScheme, depthLabels: ['Plan', 'Review'] }

  it('shows "Plan · Task" above the summary for a root item and "Review · Milestone" for a child', async () => {
    const a = makeIssue({ id: 'a', number: 1, title: 'Item A', typeId: 't3-task' })
    const b = makeIssue({ id: 'b', number: 2, title: 'Item B', typeId: 't3-milestone', parentId: 'a' })
    const { container, unmount } = render(<Harness issue={a} issues={[a, b]} h={labelled} />)
    expect(await screen.findByText('Plan · Task')).toBeInTheDocument()
    expect(container.ownerDocument.querySelector('.issue-details__depth')).not.toBeNull()
    unmount()
    render(<Harness issue={b} issues={[a, b]} h={labelled} />)
    expect(await screen.findByText('Review · Milestone')).toBeInTheDocument()
  })

  it('no line beyond the last label, without labels, or in other modes', async () => {
    const a = makeIssue({ id: 'a', number: 1, title: 'Item A', typeId: 't3-task' })
    const b = makeIssue({ id: 'b', number: 2, title: 'Item B', typeId: 't3-task', parentId: 'a' })
    const c = makeIssue({ id: 'c', number: 3, title: 'Item C', typeId: 't3-task', parentId: 'b' })
    const { unmount } = render(<Harness issue={c} issues={[a, b, c]} h={labelled} />)
    await screen.findByText('Item C')
    expect(document.querySelector('.issue-details__depth')).toBeNull()
    unmount()
    const { unmount: u2 } = render(<Harness issue={a} issues={[a, b, c]} h={freeScheme} />)
    await screen.findByText('Item A')
    expect(document.querySelector('.issue-details__depth')).toBeNull()
    u2()
    const stale: Hierarchy = { ...flexibleScheme, depthLabels: ['Plan'] }
    const epic = makeIssue({ id: 'e', number: 4, title: 'Epic one', typeId: 't4-epic' })
    render(<Harness issue={epic} issues={[epic]} h={stale} />)
    await screen.findByText('Epic one')
    expect(document.querySelector('.issue-details__depth')).toBeNull()
  })

  it('E34: the item\'s own scheme is the one passed in, so its labels are used', async () => {
    const free = makeIssue({ id: 'f', number: 1, title: 'Foreign item', typeId: 't3-task', projectId: 'p-ops' })
    render(<Harness issue={free} issues={[free]} h={labelled} />)
    expect(await screen.findByText('Plan · Task')).toBeInTheDocument()
  })

  it('E39: a 50-character label is shown whole', async () => {
    const label = 'W'.repeat(50)
    const a = makeIssue({ id: 'a', number: 1, title: 'Item A', typeId: 't3-task' })
    render(<Harness issue={a} issues={[a]} h={{ ...freeScheme, depthLabels: [label] }} />)
    expect(await screen.findByText(`${label} · Task`)).toBeInTheDocument()
  })

  it('E40: a parent cycle in bad data still renders the panel', async () => {
    const a = makeIssue({ id: 'a', number: 1, title: 'Item A', typeId: 't3-task', parentId: 'b' })
    const b = makeIssue({ id: 'b', number: 2, title: 'Item B', typeId: 't3-task', parentId: 'a' })
    render(<Harness issue={a} issues={[a, b]} h={{ ...labelled, maxDepth: 3 }} />)
    expect(await screen.findByText('Item A')).toBeInTheDocument()
  })
})
