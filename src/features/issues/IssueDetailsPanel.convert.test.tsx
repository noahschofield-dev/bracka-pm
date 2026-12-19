// The panel's "Make subtask of…" and "Promote" buttons: E30 to E33 and E35 (Phase 3 of "Flexible hierarchy").
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useMemo } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Issue } from '../../../shared/issue.ts'
import { computeRollups } from '../../../shared/rollup.ts'
import { SidePanelSlotContext } from '../../components/Layout/SidePanelSlot'
import { ada, hierarchy, makeIssue, otherProject, project, users, workflow } from '../../test/fixtures'
import IssueDetailsPanel from './IssueDetailsPanel'

vi.mock('./fields', async () => await import('../../test/fakeFields'))

const epic = makeIssue({ id: 'epic', number: 1, title: 'The epic', typeId: 't-epic' })
const story = makeIssue({ id: 'story', number: 2, title: 'The story', typeId: 't-story', parentId: 'epic' })
const loose = makeIssue({ id: 'loose', number: 3, title: 'Loose task', typeId: 't-task' })
const all = [epic, story, loose]

let onMakeSubtask: ReturnType<typeof vi.fn>
let onPromote: ReturnType<typeof vi.fn>

function Harness({
  issue,
  hier = hierarchy as typeof hierarchy | null,
  readOnly = false,
  withHandlers = true,
  placement,
  current = issue,
}: {
  issue: Issue
  hier?: typeof hierarchy | null
  readOnly?: boolean
  withHandlers?: boolean
  placement?: boolean
  current?: Issue
}) {
  const slot = useMemo(() => document.body.appendChild(document.createElement('div')), [])
  const rollups = useMemo(() => computeRollups(all), [])
  return (
    <SidePanelSlotContext.Provider value={slot}>
      <IssueDetailsPanel
        open
        issue={current}
        issues={all}
        workflows={[workflow]}
        hierarchy={hier}
        users={users}
        labels={[]}
        currentUser={ada}
        rollups={rollups}
        onClose={vi.fn()}
        onUpdate={vi.fn(async (id: string) => all.find((i) => i.id === id)!)}
        onOpenIssue={vi.fn()}
        onAddChild={vi.fn()}
        readOnly={readOnly}
        onMakeSubtask={withHandlers ? (onMakeSubtask as never) : undefined}
        onPromote={withHandlers ? (onPromote as never) : undefined}
        placement={
          placement
            ? { projects: [project, otherProject], currentProject: otherProject, onAdd: vi.fn(), onRemove: vi.fn(), onSetSection: vi.fn() }
            : undefined
        }
      />
    </SidePanelSlotContext.Provider>
  )
}

beforeEach(() => {
  onMakeSubtask = vi.fn()
  onPromote = vi.fn(async () => {})
})

describe('IssueDetailsPanel: Make subtask of… and Promote', () => {
  it('both buttons are shown for a child issue, before "Move to another project…" when that is offered', async () => {
    render(<Harness issue={story} />)
    expect(await screen.findByRole('button', { name: 'Make subtask of…' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Promote' })).toBeEnabled()
  })

  it('Make subtask of… calls the handler with the issue id', async () => {
    render(<Harness issue={story} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Make subtask of…' }))
    expect(onMakeSubtask).toHaveBeenCalledWith('story')
  })

  it('Promote calls the handler once with the issue id', async () => {
    render(<Harness issue={story} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Promote' }))
    expect(onPromote).toHaveBeenCalledWith('story')
    expect(onPromote).toHaveBeenCalledTimes(1)
  })

  it('E31: a double click on Promote sends one call, and the button is disabled while it runs', async () => {
    let resolve!: () => void
    onPromote = vi.fn(() => new Promise<void>((r) => (resolve = r)))
    render(<Harness issue={story} />)
    await userEvent.dblClick(await screen.findByRole('button', { name: 'Promote' }))
    expect(onPromote).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Promote' })).toBeDisabled()
    resolve()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Promote' })).toBeEnabled())
  })

  it('E33: Promote is hidden for an issue without a parent; Make subtask of… stays', async () => {
    render(<Harness issue={loose} />)
    expect(await screen.findByRole('button', { name: 'Make subtask of…' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Promote' })).toBeNull()
  })

  it('E33: both are hidden when the panel is read-only (archived project)', async () => {
    render(<Harness issue={story} readOnly />)
    await screen.findByLabelText('Status')
    expect(screen.queryByRole('button', { name: 'Make subtask of…' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Promote' })).toBeNull()
  })

  it('E33: both are hidden when the page gives no handlers', async () => {
    render(<Harness issue={story} withHandlers={false} />)
    await screen.findByLabelText('Status')
    expect(screen.queryByRole('button', { name: 'Make subtask of…' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Promote' })).toBeNull()
  })

  it('E33: both are disabled when the issue types are not loaded', async () => {
    render(<Harness issue={story} hier={null} />)
    expect(await screen.findByRole('button', { name: 'Make subtask of…' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Promote' })).toBeDisabled()
  })

  it('E33: both are disabled for an item that belongs to another project', async () => {
    // The board of OPS shows BRK-2: its home project is p-brk, so it is read-only in the panel.
    render(<Harness issue={story} placement />)
    expect(await screen.findByRole('button', { name: 'Make subtask of…' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Promote' })).toBeDisabled()
  })

  it('E35: after a promote to the top level the Promote button is gone and focus moves to Make subtask of…', async () => {
    let resolve!: () => void
    onPromote = vi.fn(() => new Promise<void>((r) => (resolve = r)))
    const { rerender } = render(<Harness issue={story} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Promote' }))
    // The page swaps in the server copy (no parent) and then the promise settles.
    rerender(<Harness issue={story} current={{ ...story, parentId: null }} />)
    resolve()
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Promote' })).toBeNull())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Make subtask of…' })).toHaveFocus())
  })

  it('the Type field is still editable in place (the panel\'s "Change type")', async () => {
    render(<Harness issue={story} />)
    expect(await screen.findByLabelText('Type')).toBeEnabled()
  })
})
