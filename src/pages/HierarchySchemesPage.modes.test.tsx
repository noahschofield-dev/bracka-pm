// The "Mode" column of the schemes list (Phase 2 of "Flexible hierarchy").
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '../features/hierarchy/api'
import { flexibleScheme, freeScheme, scheme } from '../test/fixtures'
import HierarchySchemesPage from './HierarchySchemesPage'

vi.mock('../features/hierarchy/api')
beforeEach(() => vi.resetAllMocks())

const row = (name: string) => screen.getByRole('row', { name: new RegExp(name) })

describe('HierarchySchemesPage: Mode column', () => {
  it('has a Mode column after Levels and shows each scheme\'s mode', async () => {
    vi.mocked(api.listSchemes).mockResolvedValue([
      scheme,
      flexibleScheme,
      freeScheme,
      { ...freeScheme, id: 'sch-5', name: 'Limited free', maxDepth: 7 },
    ])
    render(
      <MemoryRouter>
        <HierarchySchemesPage />
      </MemoryRouter>,
    )
    await screen.findByRole('link', { name: 'Default scheme' })
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent)
    expect(headers.indexOf('Mode')).toBe(headers.indexOf('Levels') + 1)
    expect(within(row('Default scheme')).getByText('Strict')).toBeInTheDocument()
    expect(within(row('Flexible scheme')).getByText('Flexible')).toBeInTheDocument()
    expect(within(row('Free scheme')).getByText('Free')).toBeInTheDocument()
    expect(within(row('Limited free')).getByText('Free, up to 7 levels')).toBeInTheDocument()
  })
})
