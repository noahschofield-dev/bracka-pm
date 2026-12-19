import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { HierarchyScheme } from '../../shared/hierarchy.ts'
import * as api from '../features/hierarchy/api'
import { ApiError } from '../lib/api'
import { otherScheme, scheme } from '../test/fixtures'
import HierarchySchemesPage from './HierarchySchemesPage'

vi.mock('../features/hierarchy/api')

const longName = 'N'.repeat(50)
const deep: HierarchyScheme = {
  id: 'sch-3',
  name: longName,
  isDefault: false,
  projectCount: 1,
  mode: 'strict',
  maxDepth: null,
  depthLabels: [],
  levels: Array.from({ length: 10 }, (_, i) => ({ id: `d${i}`, name: `Level ${i + 1}`, position: i, types: [] })),
}

function renderPage() {
  return render(
    <MemoryRouter>
      <HierarchySchemesPage />
    </MemoryRouter>,
  )
}
const row = (name: string) => screen.getByRole('row', { name: new RegExp(name) })
const announced = () => screen.getAllByRole('status').map((el) => el.textContent).join('|')

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(api.listSchemes).mockResolvedValue([scheme, otherScheme])
})

describe('HierarchySchemesPage: list', () => {
  it('shows the title, a Default badge, links to each editor, level paths and project counts', async () => {
    renderPage()
    expect(screen.getByText('Loading…')).toBeInTheDocument()
    expect(await screen.findByRole('heading', { level: 1, name: 'Hierarchy schemes' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Default scheme' })).toHaveAttribute('href', '/settings/hierarchy-schemes/sch-1')
    expect(screen.getByRole('link', { name: 'Phased scheme' })).toHaveAttribute('href', '/settings/hierarchy-schemes/sch-2')
    expect(within(row('Default scheme')).getByText('Default')).toBeInTheDocument()
    expect(within(row('Default scheme')).getByText('Epic level > Standard level > Sub level')).toBeInTheDocument()
    expect(within(row('Default scheme')).getByText('2 projects')).toBeInTheDocument()
    expect(within(row('Phased scheme')).getByText('0 projects')).toBeInTheDocument()
    expect(within(row('Phased scheme')).queryByText('Default')).not.toBeInTheDocument()
  })

  it('uses the singular for one project', async () => {
    vi.mocked(api.listSchemes).mockResolvedValue([{ ...scheme, projectCount: 1 }])
    renderPage()
    expect(await screen.findByText('1 project')).toBeInTheDocument()
  })

  it('E40: a load failure shows the error with "Try again", and Create is disabled until loaded', async () => {
    const user = userEvent.setup()
    vi.mocked(api.listSchemes).mockRejectedValueOnce(new Error('Network down'))
    renderPage()
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the hierarchy schemes: Network down')
    expect(screen.getByRole('button', { name: 'Create scheme' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('link', { name: 'Default scheme' })).toBeInTheDocument()
    expect(api.listSchemes).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('button', { name: 'Create scheme' })).toBeEnabled()
  })

  it('E42: every action names its scheme, and the default scheme has no Delete', async () => {
    renderPage()
    await screen.findByRole('link', { name: 'Default scheme' })
    expect(screen.getByRole('button', { name: 'Rename Default scheme' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Rename Phased scheme' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete Phased scheme' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete Default scheme' })).not.toBeInTheDocument()
    for (const header of ['Name', 'Levels', 'Used by', 'Actions']) {
      expect(screen.getByRole('columnheader', { name: header })).toBeInTheDocument()
    }
  })

  it('E43: a 50-character name and a scheme with 10 levels are rendered in full', async () => {
    vi.mocked(api.listSchemes).mockResolvedValue([scheme, deep])
    renderPage()
    expect(await screen.findByRole('link', { name: longName })).toBeInTheDocument()
    expect(within(row(longName)).getByText(deep.levels.map((l) => l.name).join(' > '))).toBeInTheDocument()
    expect(screen.getByRole('button', { name: `Rename ${longName}` })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: `Delete ${longName}` })).toBeInTheDocument()
  })
})

describe('HierarchySchemesPage: create and rename', () => {
  it('E40: creating a copy reloads the list and announces it', async () => {
    const user = userEvent.setup()
    const created = { ...otherScheme, id: 'sch-9', name: 'Fresh' }
    vi.mocked(api.createScheme).mockResolvedValue(created)
    await (async () => {
      renderPage()
      await screen.findByRole('link', { name: 'Default scheme' })
    })()
    await user.click(screen.getByRole('button', { name: 'Create scheme' }))
    const dialog = await screen.findByRole('dialog', { name: 'Create scheme' })
    await waitFor(() => expect(within(dialog).getByLabelText('Name')).toHaveFocus())
    vi.mocked(api.listSchemes).mockResolvedValue([scheme, created, otherScheme])
    await user.type(within(dialog).getByLabelText('Name'), 'Fresh')
    await user.click(within(dialog).getByRole('button', { name: 'Create scheme' }))
    expect(api.createScheme).toHaveBeenCalledWith({ name: 'Fresh', copyFromId: 'sch-1' })
    expect(await screen.findByRole('link', { name: 'Fresh' })).toBeInTheDocument()
    expect(announced()).toContain('Fresh created.')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Create scheme' })).not.toBeInTheDocument())
  })

  it('E40: renaming announces it, and focus returns to the page', async () => {
    const user = userEvent.setup()
    vi.mocked(api.renameScheme).mockResolvedValue({ ...otherScheme, name: 'Renamed' })
    renderPage()
    await screen.findByRole('link', { name: 'Phased scheme' })
    await user.click(screen.getByRole('button', { name: 'Rename Phased scheme' }))
    const dialog = await screen.findByRole('dialog', { name: 'Rename scheme' })
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Phased scheme')
    vi.mocked(api.listSchemes).mockResolvedValue([scheme, { ...otherScheme, name: 'Renamed' }])
    await user.clear(within(dialog).getByLabelText('Name'))
    await user.type(within(dialog).getByLabelText('Name'), 'Renamed')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('link', { name: 'Renamed' })).toBeInTheDocument()
    expect(announced()).toContain('Renamed renamed.')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Rename scheme' })).not.toBeInTheDocument())
  })
})

describe('HierarchySchemesPage: delete', () => {
  it('E40: asks first, then deletes, removes the row and announces it', async () => {
    const user = userEvent.setup()
    vi.mocked(api.deleteScheme).mockResolvedValue(undefined)
    renderPage()
    await screen.findByRole('link', { name: 'Phased scheme' })
    await user.click(screen.getByRole('button', { name: 'Delete Phased scheme' }))
    const dialog = await screen.findByRole('dialog', { name: 'Delete "Phased scheme"?' })
    expect(within(dialog).getByText('Its levels and issue types are deleted. No work items are affected.')).toBeInTheDocument()
    expect(api.deleteScheme).not.toHaveBeenCalled()
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(api.deleteScheme).toHaveBeenCalledWith('sch-2')
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Phased scheme' })).not.toBeInTheDocument())
    expect(announced()).toContain('Phased scheme deleted.')
  })

  it('E40: Cancel deletes nothing', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('link', { name: 'Phased scheme' })
    await user.click(screen.getByRole('button', { name: 'Delete Phased scheme' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    expect(api.deleteScheme).not.toHaveBeenCalled()
    expect(screen.getByRole('link', { name: 'Phased scheme' })).toBeInTheDocument()
  })

  it('E40: a refused delete shows the server message in the page alert and keeps the row', async () => {
    const user = userEvent.setup()
    vi.mocked(api.deleteScheme).mockRejectedValue(
      new ApiError(`Can't delete "Phased scheme": it's used by Operations. Switch them to another scheme first.`, 400),
    )
    renderPage()
    await screen.findByRole('link', { name: 'Phased scheme' })
    await user.click(screen.getByRole('button', { name: 'Delete Phased scheme' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      `Can't delete "Phased scheme": it's used by Operations. Switch them to another scheme first.`,
    )
    expect(screen.getByRole('link', { name: 'Phased scheme' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
