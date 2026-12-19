// E33 and E39: the depth label on a board card.
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import IssueCard, { type CardRecord } from './IssueCard'

const base: CardRecord = {
  id: 'i1',
  code: 'FRE-7',
  title: 'Write the docs',
  description: null,
  columnId: 'st-todo',
  foreignStatus: null,
  typeName: 'Task',
  typeIcon: 'check-square',
  typeColor: '#2563eb',
  depthLabel: null,
  parentCode: 'FRE-3',
  assigneeKey: 'unassigned',
  assigneeName: 'Unassigned',
  assigneeInitials: null,
  sectionKey: 's1',
  sectionName: 'Untitled section',
  priority: 'medium',
  dueDate: null,
  dueLabel: null,
  dueLongLabel: null,
  overdue: false,
}

describe('IssueCard: depth label', () => {
  it('E33: a labelled depth shows "Review · Task" below the parent key, and the icon has no name of its own', () => {
    const { container } = render(<IssueCard {...base} depthLabel="Review" />)
    expect(screen.getByText('Review · Task')).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: 'Task' })).toBeNull()
    const parent = screen.getByLabelText('Parent FRE-3')
    const depth = screen.getByText('Review · Task')
    expect(parent.compareDocumentPosition(depth) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const title = screen.getByText('Write the docs')
    expect(depth.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(container.querySelector('.issue-card__depth')).not.toBeNull()
  })

  it('E33: no label -> exactly as today: no depth line, the icon is named by the type', () => {
    const { container } = render(<IssueCard {...base} />)
    expect(container.querySelector('.issue-card__depth')).toBeNull()
    expect(screen.getByRole('img', { name: 'Task' })).toBeInTheDocument()
  })

  it('E33: a label with no type name shows the label alone', () => {
    render(<IssueCard {...base} depthLabel="Review" typeName={null} typeIcon={null} typeColor={null} />)
    expect(screen.getByText('Review')).toBeInTheDocument()
  })

  it('E39: a 50-character label is rendered whole (wrapping is a visual check)', () => {
    const label = 'W'.repeat(50)
    render(<IssueCard {...base} depthLabel={label} />)
    expect(screen.getByText(`${label} · Task`)).toBeInTheDocument()
  })
})
