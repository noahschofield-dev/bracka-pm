import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Hierarchy, IssueType } from '../../../shared/hierarchy.ts'
import { ApiError } from '../../lib/api'
import * as api from './api'
import IssueTypeModal from './IssueTypeModal'

vi.mock('./api')

const bug: IssueType = {
  id: 't-bug',
  levelId: 'L1',
  name: 'Bug',
  icon: 'bug',
  color: '#dc2626',
  position: 0,
  isDefault: false,
  issueCount: 0,
}
const hierarchy: Hierarchy = {
  levels: [
    { id: 'L0', name: 'Epic', position: 0, types: [] },
    { id: 'L1', name: 'Standard', position: 1, types: [bug] },
  ],
}

beforeEach(() => vi.resetAllMocks())

describe('IssueTypeModal', () => {
  it('E51: the name is required, so an empty form is not submitted', async () => {
    const user = userEvent.setup()
    render(<IssueTypeModal open schemeId="sch-1" mode={{ kind: 'add', levelId: 'L0' }} hierarchy={hierarchy} onClose={() => {}} onSaved={() => {}} />)
    expect(screen.getByLabelText('Name')).toBeRequired()
    await user.click(screen.getByRole('button', { name: 'Add issue type' }))
    expect(api.createType).not.toHaveBeenCalled()
  })

  it('E51: a server 400 is shown in the Name field error', async () => {
    const user = userEvent.setup()
    vi.mocked(api.createType).mockRejectedValue(new ApiError('An issue type named "Bug" already exists.', 400, { field: 'name' }))
    render(<IssueTypeModal open schemeId="sch-1" mode={{ kind: 'add', levelId: 'L0' }} hierarchy={hierarchy} onClose={() => {}} onSaved={() => {}} />)
    await user.type(screen.getByLabelText('Name'), 'Bug')
    await user.click(screen.getByRole('button', { name: 'Add issue type' }))
    expect(await screen.findByText('An issue type named "Bug" already exists.')).toBeInTheDocument()
    expect(api.createType).toHaveBeenCalledWith('sch-1', {
      levelId: 'L0',
      name: 'Bug',
      icon: 'check-square',
      color: '#2563eb',
    })
  })

  it('E51: icon and color are fieldsets with legends and every option has a name', () => {
    render(<IssueTypeModal open schemeId="sch-1" mode={{ kind: 'add', levelId: 'L0' }} hierarchy={hierarchy} onClose={() => {}} onSaved={() => {}} />)
    const icons = screen.getByRole('group', { name: 'Icon' })
    const colors = screen.getByRole('group', { name: 'Color' })
    const iconRadios = icons.querySelectorAll('input[type=radio]')
    const colorRadios = colors.querySelectorAll('input[type=radio]')
    expect(iconRadios).toHaveLength(22)
    expect(colorRadios).toHaveLength(11)
    for (const r of [...iconRadios, ...colorRadios]) expect(r).toHaveAccessibleName()
    expect(screen.getByRole('radio', { name: 'Check square' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Blue' })).toBeChecked()
  })

  it('E51: arrow keys move within the icon group', async () => {
    const user = userEvent.setup()
    render(<IssueTypeModal open schemeId="sch-1" mode={{ kind: 'add', levelId: 'L0' }} hierarchy={hierarchy} onClose={() => {}} onSaved={() => {}} />)
    const first = screen.getByRole('radio', { name: 'Check square' })
    first.focus()
    await user.keyboard('{ArrowRight}')
    expect(screen.getByRole('radio', { name: 'Bug' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Check square' })).not.toBeChecked()
  })

  it('an edit sends only the changed fields', async () => {
    const user = userEvent.setup()
    const onSaved = vi.fn()
    vi.mocked(api.updateType).mockResolvedValue(hierarchy)
    render(<IssueTypeModal open schemeId="sch-1" mode={{ kind: 'edit', type: bug }} hierarchy={hierarchy} onClose={() => {}} onSaved={onSaved} />)
    expect(screen.getByLabelText('Name')).toHaveValue('Bug')
    await user.clear(screen.getByLabelText('Name'))
    await user.type(screen.getByLabelText('Name'), 'Defect')
    await user.click(screen.getByRole('radio', { name: 'Teal' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(hierarchy))
    expect(api.updateType).toHaveBeenCalledWith('sch-1', 't-bug', { name: 'Defect', color: '#0d9488' })
  })

  it('an edit with no changes sends nothing and closes', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<IssueTypeModal open schemeId="sch-1" mode={{ kind: 'edit', type: bug }} hierarchy={hierarchy} onClose={onClose} onSaved={() => {}} />)
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(api.updateType).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalled()
  })
})
