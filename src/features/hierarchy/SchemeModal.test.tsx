import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../lib/api'
import { otherScheme, scheme } from '../../test/fixtures'
import * as api from './api'
import SchemeModal from './SchemeModal'

vi.mock('./api')

beforeEach(() => vi.resetAllMocks())

const create = (onSaved = vi.fn(), onClose = vi.fn()) => {
  render(<SchemeModal open mode={{ kind: 'create', schemes: [scheme, otherScheme] }} onClose={onClose} onSaved={onSaved} />)
  return { onSaved, onClose }
}

describe('SchemeModal: create', () => {
  it('E40: the name field has focus and "Start from" preselects a copy of the default scheme', async () => {
    create()
    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveFocus())
    const source = screen.getByLabelText('Start from') as HTMLSelectElement
    expect(Array.from(source.options).map((o) => o.textContent)).toEqual([
      'Copy of Default scheme',
      'Copy of Phased scheme',
      'Empty (one level with the type Task)',
      'Free nesting (one type, Task)',
    ])
    expect(source.value).toBe('sch-1')
  })

  it('E40: creating a copy sends copyFromId', async () => {
    const user = userEvent.setup()
    vi.mocked(api.createScheme).mockResolvedValue(otherScheme)
    const { onSaved } = create()
    await user.type(screen.getByLabelText('Name'), 'My copy')
    await user.selectOptions(screen.getByLabelText('Start from'), 'sch-2')
    await user.click(screen.getByRole('button', { name: 'Create scheme' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(otherScheme))
    expect(api.createScheme).toHaveBeenCalledWith({ name: 'My copy', copyFromId: 'sch-2' })
  })

  it('E40: choosing Empty sends no copyFromId', async () => {
    const user = userEvent.setup()
    vi.mocked(api.createScheme).mockResolvedValue(otherScheme)
    create()
    await user.type(screen.getByLabelText('Name'), 'Blank')
    await user.selectOptions(screen.getByLabelText('Start from'), 'empty')
    await user.click(screen.getByRole('button', { name: 'Create scheme' }))
    await waitFor(() => expect(api.createScheme).toHaveBeenCalledWith({ name: 'Blank' }))
  })

  it('a server error is shown under Name and the dialog stays usable', async () => {
    const user = userEvent.setup()
    vi.mocked(api.createScheme).mockRejectedValueOnce(new ApiError('A hierarchy scheme named "X" already exists.', 400, { field: 'name' }))
    const { onSaved } = create()
    await user.type(screen.getByLabelText('Name'), 'X')
    await user.click(screen.getByRole('button', { name: 'Create scheme' }))
    expect(await screen.findByText('A hierarchy scheme named "X" already exists.')).toBeInTheDocument()
    expect(onSaved).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Create scheme' })).toBeEnabled()
  })

  it('a double click creates once', async () => {
    const user = userEvent.setup()
    let resolve!: (s: typeof otherScheme) => void
    vi.mocked(api.createScheme).mockReturnValue(new Promise((r) => (resolve = r)))
    create()
    await user.type(screen.getByLabelText('Name'), 'Once')
    await user.dblClick(screen.getByRole('button', { name: 'Create scheme' }))
    expect(api.createScheme).toHaveBeenCalledTimes(1)
    resolve(otherScheme)
  })

  it('the name is limited to 50 characters', () => {
    create()
    expect(screen.getByLabelText('Name')).toHaveAttribute('maxlength', '50')
  })
})

describe('SchemeModal: rename', () => {
  it('E40: starts with the current name, has no "Start from", and renames', async () => {
    const user = userEvent.setup()
    vi.mocked(api.renameScheme).mockResolvedValue({ ...scheme, name: 'Renamed' })
    const onSaved = vi.fn()
    render(<SchemeModal open mode={{ kind: 'rename', scheme }} onClose={() => {}} onSaved={onSaved} />)
    expect(screen.getByRole('dialog', { name: 'Rename scheme' })).toBeInTheDocument()
    expect(screen.getByLabelText('Name')).toHaveValue('Default scheme')
    expect(screen.queryByLabelText('Start from')).not.toBeInTheDocument()
    await user.clear(screen.getByLabelText('Name'))
    await user.type(screen.getByLabelText('Name'), 'Renamed')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.renameScheme).toHaveBeenCalledWith('sch-1', 'Renamed'))
    expect(onSaved).toHaveBeenCalled()
  })
})
