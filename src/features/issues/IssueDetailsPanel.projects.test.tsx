import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useMemo } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Issue } from '../../../shared/issue.ts'
import { computeRollups } from '../../../shared/rollup.ts'
import { SidePanelSlotContext } from '../../components/Layout/SidePanelSlot'
import { ada, hierarchy, makeIssue, users, workflow } from '../../test/fixtures'
import IssueDetailsPanel from './IssueDetailsPanel'

vi.mock('./fields', async () => await import('../../test/fakeFields'))

const epic = makeIssue({ id: 'epic', number: 1, title: 'The epic', typeId: 't-epic', description: 'Some text' })
const story = makeIssue({ id: 'story', number: 2, title: 'The story', typeId: 't-story', parentId: 'epic', description: 'Story text' })
const all = [epic, story]

const onUpdate = vi.fn()
const onClose = vi.fn()
const onOpenIssue = vi.fn()
const onAddChild = vi.fn()
const onMoveToProject = vi.fn()

function Harness({ issue, readOnly, withMove = true }: { issue: Issue; readOnly?: boolean; withMove?: boolean }) {
  const slot = useMemo(() => document.body.appendChild(document.createElement('div')), [])
  const rollups = useMemo(() => computeRollups(all), [])
  return (
    <SidePanelSlotContext.Provider value={slot}>
      <IssueDetailsPanel
        open
        issue={issue}
        issues={all}
        workflows={[workflow]}
        hierarchy={hierarchy}
        users={users}
        labels={[]}
        currentUser={ada}
        rollups={rollups}
        onClose={onClose}
        onUpdate={onUpdate}
        onOpenIssue={onOpenIssue}
        onAddChild={onAddChild}
        onMoveToProject={withMove ? onMoveToProject : undefined}
        readOnly={readOnly}
      />
    </SidePanelSlotContext.Provider>
  )
}

beforeEach(() => vi.clearAllMocks())

describe('IssueDetailsPanel: move to another project', () => {
  it('shows the key as the title and a "Move to another project…" button that passes the issue id', async () => {
    const user = userEvent.setup()
    render(<Harness issue={story} />)
    expect(await screen.findByRole('button', { name: 'Move to another project…' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Move to another project…' }))
    expect(onMoveToProject).toHaveBeenCalledWith('story')
  })

  it('has no button when no handler is given', async () => {
    render(<Harness issue={story} withMove={false} />)
    await screen.findByRole('button', { name: 'Edit summary: The story' })
    expect(screen.queryByRole('button', { name: 'Move to another project…' })).not.toBeInTheDocument()
  })
})

describe('E45: read-only panel (archived project)', () => {
  it('disables every field and hides the edit actions, but the details stay readable', async () => {
    render(<Harness issue={epic} readOnly />)
    expect(await screen.findByText('Some text')).toBeInTheDocument()
    for (const label of ['Type', 'Status', 'Assignee', 'Reporter', 'Priority', 'Start date', 'Due date', 'Estimate']) {
      expect(screen.getByLabelText(label)).toBeDisabled()
    }
    expect(screen.getByRole('button', { name: 'Edit summary: The epic' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Edit description' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add child issue' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Assign to me' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Move to another project…' })).not.toBeInTheDocument()
  })

  it('child issue links and the breadcrumb still work', async () => {
    const user = userEvent.setup()
    render(<Harness issue={epic} readOnly />)
    await user.click(await screen.findByRole('button', { name: /BRK-2/ }))
    expect(onOpenIssue).toHaveBeenCalledWith('story')
  })

  it('the parent field is disabled for a child', async () => {
    render(<Harness issue={story} readOnly />)
    expect(await screen.findByLabelText('Parent')).toBeDisabled()
    const crumb = screen.getByRole('navigation')
    expect(within(crumb).getByText(/BRK-1/)).toBeInTheDocument()
  })

  it('without readOnly the same controls are enabled and the edit actions show', async () => {
    render(<Harness issue={epic} />)
    expect(await screen.findByLabelText('Status')).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Edit description' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Assign to me' })).toBeInTheDocument()
  })
})
