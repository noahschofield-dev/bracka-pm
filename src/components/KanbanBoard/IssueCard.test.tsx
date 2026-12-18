import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import IssueCard, { type CardRecord } from './IssueCard'

const base: CardRecord = {
  id: 'i1',
  code: 'BRK-7',
  title: 'Write the docs',
  description: null,
  status: 'todo',
  typeName: 'Story',
  typeIcon: 'bookmark-simple',
  typeColor: '#16a34a',
  parentCode: 'BRK-3',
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
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
    expect(screen.getByText('BRK-7')).toBeInTheDocument()
  })
})
