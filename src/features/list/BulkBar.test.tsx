import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import BulkBar from './BulkBar'

describe('BulkBar', () => {
  it('E68: shows the count in a labelled region; Edit and Clear call their handlers', async () => {
    const onEdit = vi.fn()
    const onClear = vi.fn()
    render(<BulkBar count={2} onEdit={onEdit} onClear={onClear} />)
    const region = screen.getByRole('region', { name: 'Bulk actions' })
    expect(region).toHaveTextContent('2 selected')
    await userEvent.click(screen.getByRole('button', { name: 'Edit issues' }))
    await userEvent.click(screen.getByRole('button', { name: 'Clear selection' }))
    expect(onEdit).toHaveBeenCalledTimes(1)
    expect(onClear).toHaveBeenCalledTimes(1)
  })

  it('E70: exactly 500 is allowed', () => {
    render(<BulkBar count={500} onEdit={vi.fn()} onClear={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Edit issues' })).toBeEnabled()
    expect(screen.queryByText(/Select at most/)).toBeNull()
  })

  it('E70: more than 500 disables Edit issues and shows the hint', () => {
    render(<BulkBar count={501} onEdit={vi.fn()} onClear={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Edit issues' })).toBeDisabled()
    expect(screen.getByText('Select at most 500 issues to edit them together.')).toBeInTheDocument()
  })
})
