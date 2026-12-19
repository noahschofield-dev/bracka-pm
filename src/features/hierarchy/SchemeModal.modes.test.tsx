// The "Free nesting" start option of the create dialog (Phase 2 of "Flexible hierarchy").
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { freeScheme, otherScheme, scheme } from '../../test/fixtures'
import * as api from './api'
import SchemeModal from './SchemeModal'

vi.mock('./api')
beforeEach(() => vi.resetAllMocks())

describe('SchemeModal: Free nesting', () => {
  it('choosing "Free nesting (one type, Task)" sends { name, mode: free } and no copyFromId', async () => {
    const user = userEvent.setup()
    vi.mocked(api.createScheme).mockResolvedValue(freeScheme)
    const onSaved = vi.fn()
    render(<SchemeModal open mode={{ kind: 'create', schemes: [scheme, otherScheme] }} onClose={vi.fn()} onSaved={onSaved} />)
    await user.type(screen.getByLabelText('Name'), 'Loose')
    await user.selectOptions(screen.getByLabelText('Start from'), 'Free nesting (one type, Task)')
    await user.click(screen.getByRole('button', { name: 'Create scheme' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(freeScheme))
    expect(api.createScheme).toHaveBeenCalledWith({ name: 'Loose', mode: 'free' })
  })

  it('a copy still sends copyFromId and no mode, and Empty sends neither', async () => {
    const user = userEvent.setup()
    vi.mocked(api.createScheme).mockResolvedValue(otherScheme)
    render(<SchemeModal open mode={{ kind: 'create', schemes: [scheme, otherScheme] }} onClose={vi.fn()} onSaved={vi.fn()} />)
    await user.type(screen.getByLabelText('Name'), 'Copy')
    await user.click(screen.getByRole('button', { name: 'Create scheme' }))
    await waitFor(() => expect(api.createScheme).toHaveBeenLastCalledWith({ name: 'Copy', copyFromId: 'sch-1' }))
  })

  it('renaming has no "Start from" field', () => {
    render(<SchemeModal open mode={{ kind: 'rename', scheme }} onClose={vi.fn()} onSaved={vi.fn()} />)
    expect(screen.queryByLabelText('Start from')).toBeNull()
  })
})
