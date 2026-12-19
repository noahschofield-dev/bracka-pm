import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../lib/api'
import { otherScheme, scheme } from '../../test/fixtures'
import * as api from './api'
import HierarchyEditor from './HierarchyEditor'

vi.mock('./api')

const renderEditor = (schemeId = 'sch-2') =>
  render(
    <MemoryRouter>
      <HierarchyEditor schemeId={schemeId} />
    </MemoryRouter>,
  )

beforeEach(() => vi.resetAllMocks())

describe('HierarchyEditor for one scheme', () => {
  it('shows the scheme name and how many projects share it', async () => {
    vi.mocked(api.getScheme).mockResolvedValue({ ...scheme, projectCount: 2 })
    renderEditor('sch-1')
    expect(await screen.findByRole('heading', { level: 1, name: 'Default scheme' })).toBeInTheDocument()
    expect(screen.getByText(/Used by 2 projects\. Changes here apply to all of them\./)).toBeInTheDocument()
    expect(api.getScheme).toHaveBeenCalledWith('sch-1')
  })

  it('uses the singular for one project and zero for none', async () => {
    vi.mocked(api.getScheme).mockResolvedValue({ ...otherScheme, projectCount: 1 })
    const { unmount } = renderEditor()
    expect(await screen.findByText(/Used by 1 project\. Changes/)).toBeInTheDocument()
    unmount()
    vi.mocked(api.getScheme).mockResolvedValue({ ...otherScheme, projectCount: 0 })
    renderEditor()
    expect(await screen.findByText(/Used by 0 projects\. Changes/)).toBeInTheDocument()
  })

  it('E41: an unknown scheme id shows the error, and "All schemes" is still a working link', async () => {
    const user = userEvent.setup()
    vi.mocked(api.getScheme).mockRejectedValue(new ApiError('Not found', 404))
    renderEditor('nope')
    expect(await screen.findByRole('alert')).toHaveTextContent('Not found')
    const link = screen.getByRole('link', { name: 'All schemes' })
    expect(link).toHaveAttribute('href', '/settings/hierarchy-schemes')
    expect(screen.getByRole('button', { name: 'Add level' })).toBeDisabled()
    // Try again retries the same id.
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(api.getScheme).toHaveBeenCalledTimes(2)
    expect(api.getScheme).toHaveBeenLastCalledWith('nope')
  })
})
