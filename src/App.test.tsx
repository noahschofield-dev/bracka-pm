import { render, screen } from '@testing-library/react'
import { Outlet } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'

// Only the routing is under test: the guard, layout and pages are stand-ins.
vi.mock('./auth/ProtectedRoute', () => ({ default: () => <Outlet /> }))
vi.mock('./components/Layout/Layout', () => ({ default: () => <Outlet /> }))
vi.mock('./pages/HierarchySchemesPage', () => ({ default: () => <h1>Schemes page</h1> }))
vi.mock('./pages/IssueHierarchyPage', () => ({ default: () => <h1>Editor page</h1> }))
vi.mock('./pages/HomePage', () => ({ default: () => <h1>Home</h1> }))
vi.mock('./pages/BoardPage', () => ({ default: () => null }))
vi.mock('./pages/ListPage', () => ({ default: () => null }))
vi.mock('./pages/ProjectsPage', () => ({ default: () => null }))
vi.mock('./pages/SectionsPage', () => ({ default: () => null }))
vi.mock('./pages/LoginPage', () => ({ default: () => null }))
vi.mock('./pages/RegisterPage', () => ({ default: () => null }))
vi.mock('./features/projects/ProjectRoute', () => ({ default: () => <Outlet /> }))
vi.mock('./features/projects/LegacyProjectRedirect', () => ({ default: () => null }))

afterEach(() => window.history.pushState({}, '', '/'))

describe('settings routes', () => {
  it('E41: /settings/issue-hierarchy redirects to the schemes page', async () => {
    window.history.pushState({}, '', '/settings/issue-hierarchy')
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Schemes page' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/settings/hierarchy-schemes')
  })

  it('/settings/hierarchy-schemes/:schemeId opens the editor page', async () => {
    window.history.pushState({}, '', '/settings/hierarchy-schemes/abc')
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Editor page' })).toBeInTheDocument()
  })
})
