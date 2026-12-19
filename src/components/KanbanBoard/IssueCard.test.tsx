import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import IssueCard, { type CardRecord } from './IssueCard'

const base: CardRecord = {
  id: 'i1',
  code: 'BRK-7',
  title: 'Write the docs',
  description: null,
  columnId: 'st-todo',
  foreignStatus: null,
  typeName: 'Story',
  typeIcon: 'bookmark-simple',
  typeColor: '#16a34a',
  depthLabel: null,
  parentCode: 'BRK-3',
  assigneeKey: 'unassigned',
  assigneeName: 'Unassigned',
  assigneeInitials: null,
  sectionKey: 's-brk-1',
  sectionName: 'Untitled section',
  priority: 'medium',
  dueDate: null,
  dueLabel: null,
  dueLongLabel: null,
  overdue: false,
}

describe('IssueCard', () => {
  it('E45: shows the type icon (named by the type) and the parent key', () => {
    render(<IssueCard {...base} />)
    expect(screen.getByRole('img', { name: 'Story' })).toBeInTheDocument()
    const parent = screen.getByLabelText('Parent BRK-3')
    expect(parent).toHaveTextContent('BRK-3')
    expect(screen.getByText('BRK-7')).toBeInTheDocument()
    expect(screen.getByText('Write the docs')).toBeInTheDocument()
  })

  it('E45: a card with no parent has no parent element', () => {
    render(<IssueCard {...base} parentCode={null} />)
    expect(screen.queryByLabelText(/^Parent /)).not.toBeInTheDocument()
  })

  it('E45: with no hierarchy loaded, there is no type icon and nothing crashes', () => {
    render(<IssueCard {...base} typeName={null} typeIcon={null} typeColor={null} parentCode={null} />)
    // The priority icon is also an image, so look for the type icon by its name.
    expect(screen.queryByRole('img', { name: 'Story' })).not.toBeInTheDocument()
    expect(screen.getByText('BRK-7')).toBeInTheDocument()
  })
})

describe('IssueCard: assignee, priority and due date', () => {
  it('E51: an assignee shows initials with the assignee name as label', () => {
    render(<IssueCard {...base} assigneeKey="u-ada" assigneeName="Ada Lovelace" assigneeInitials="AL" />)
    expect(screen.getByRole('img', { name: 'Assignee: Ada Lovelace' })).toHaveTextContent('AL')
    expect(screen.queryByText('Unassigned')).not.toBeInTheDocument()
  })

  it('E51: an unassigned card shows Unassigned', () => {
    render(<IssueCard {...base} />)
    expect(screen.getByText('Unassigned')).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: /^Assignee/ })).not.toBeInTheDocument()
  })

  it('E51: an assignee id that is not a known user shows ?', () => {
    render(<IssueCard {...base} assigneeKey="ghost" assigneeName="Unknown user" assigneeInitials={null} />)
    expect(screen.getByRole('img', { name: 'Assignee: Unknown user' })).toHaveTextContent('?')
  })

  it('E51: the priority icon is an image named by its priority', () => {
    render(<IssueCard {...base} priority="high" />)
    expect(screen.getByRole('img', { name: 'High priority' })).toBeInTheDocument()
  })

  it('E52: an overdue due date has is-overdue and the overdue label', () => {
    render(<IssueCard {...base} dueDate="2026-12-17" dueLabel="Due 17 Dec" dueLongLabel="Due 17 Dec 2026, overdue" overdue />)
    const due = screen.getByText('Due 17 Dec')
    expect(due).toHaveClass('is-overdue')
    expect(due).toHaveAttribute('aria-label', 'Due 17 Dec 2026, overdue')
  })

  it('E52: a due date that is not overdue has no is-overdue class', () => {
    render(<IssueCard {...base} dueDate="2026-12-17" dueLabel="Due 17 Dec" dueLongLabel="Due 17 Dec 2026" />)
    expect(screen.getByText('Due 17 Dec')).not.toHaveClass('is-overdue')
  })

  it('E52: no due date means no due element', () => {
    const { container } = render(<IssueCard {...base} />)
    expect(container.querySelector('.issue-card__due')).toBeNull()
  })
})
