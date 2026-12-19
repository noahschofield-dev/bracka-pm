import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { expect, it, vi } from 'vitest'
import Header from './Header'

vi.mock('../../lib/auth-client', () => ({
  useSession: () => ({ data: { user: { name: 'Ada Example', email: 'ada@example.test' } } }),
  signOut: vi.fn(),
}))

it('opens Preferences from the user menu and closes the menu', async () => {
  const user = userEvent.setup()
  render(
    <MemoryRouter>
      <Header onMenuClick={() => {}} />
      <Routes>
        <Route path="/" element={null} />
        <Route path="/settings/preferences" element={<p>Preferences page</p>} />
      </Routes>
    </MemoryRouter>,
  )
  await user.click(screen.getByRole('button', { name: 'User menu' }))
  await user.click(screen.getByRole('menuitem', { name: 'Preferences' }))
  expect(screen.getByText('Preferences page')).toBeInTheDocument()
  expect(screen.queryByRole('menu')).not.toBeInTheDocument()
})
