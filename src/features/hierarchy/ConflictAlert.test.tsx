import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import ConflictAlert from './ConflictAlert'

const conflicts = {
  count: 53,
  issues: [
    { id: 'a', key: 'BRK-4', number: 4, title: 'Fix login' },
    { id: 'b', key: 'BRK-9', number: 9, title: 'Add search' },
  ],
}

describe('ConflictAlert', () => {
  it('E48: shows the message and toggles the list with aria-expanded', async () => {
    const user = userEvent.setup()
    render(<ConflictAlert message="Can't do that." conflicts={conflicts} onDismiss={() => {}} />)
    expect(screen.getByRole('alert')).toHaveTextContent("Can't do that.")
    const toggle = screen.getByRole('button', { name: 'Show me (53)' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('BRK-4 Fix login')).not.toBeInTheDocument()

    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('BRK-4 Fix login')).toBeInTheDocument()
    expect(screen.getByText('BRK-9 Add search')).toBeInTheDocument()
    expect(screen.getByText('and 51 more')).toBeInTheDocument()

    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('BRK-4 Fix login')).not.toBeInTheDocument()
  })

  it('E48: no "and M more" when every conflict is listed', async () => {
    const user = userEvent.setup()
    render(<ConflictAlert message="x" conflicts={{ count: 2, issues: conflicts.issues }} onDismiss={() => {}} />)
    await user.click(screen.getByRole('button', { name: 'Show me (2)' }))
    expect(screen.queryByText(/and \d+ more/)).not.toBeInTheDocument()
  })

  it('E48: no Show me button without conflicts; Dismiss calls onDismiss', async () => {
    const user = userEvent.setup()
    const onDismiss = vi.fn()
    render(<ConflictAlert message="Plain refusal" onDismiss={onDismiss} />)
    expect(screen.queryByRole('button', { name: /Show me/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(onDismiss).toHaveBeenCalledOnce()
  })
})
