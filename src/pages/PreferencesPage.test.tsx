import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyPalette, PALETTES, readPalette } from '../features/preferences/palettes'
import PreferencesPage from './PreferencesPage'

const root = document.documentElement

beforeEach(() => {
  localStorage.clear()
  applyPalette('indigo')
})
afterEach(() => vi.restoreAllMocks())

describe('PreferencesPage', () => {
  it('offers five palettes, at least one of them dark, with the default selected', () => {
    render(<PreferencesPage />)
    expect(screen.getAllByRole('radio')).toHaveLength(5)
    expect(PALETTES.some((p) => p.dark)).toBe(true)
    expect(screen.getByRole('radio', { name: /Indigo/ })).toBeChecked()
  })

  it('applies and remembers a choice, and turns dark mode on and off with it', async () => {
    const user = userEvent.setup()
    const { unmount } = render(<PreferencesPage />)

    await user.click(screen.getByRole('radio', { name: /Midnight/ }))
    expect(root).toHaveAttribute('data-palette', 'midnight')
    expect(root).toHaveClass('e-dark-mode')
    expect(readPalette()).toBe('midnight')

    unmount()
    render(<PreferencesPage />)
    expect(screen.getByRole('radio', { name: /Midnight/ })).toBeChecked()

    await user.click(screen.getByRole('radio', { name: /Forest/ }))
    expect(root).toHaveAttribute('data-palette', 'forest')
    expect(root).not.toHaveClass('e-dark-mode')
  })

  it('falls back to the default when the stored palette is unknown', () => {
    localStorage.setItem('bracka.palette', 'neon')
    expect(readPalette()).toBe('indigo')
  })

  it('still applies a choice when storage is unavailable', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied')
    })
    render(<PreferencesPage />)
    await userEvent.click(screen.getByRole('radio', { name: /Carbon/ }))
    expect(root).toHaveAttribute('data-palette', 'carbon')
  })
})
