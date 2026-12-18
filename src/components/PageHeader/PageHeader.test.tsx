import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import PageHeader from './PageHeader'

describe('PageHeader', () => {
  it('E47: exposes the full title through a title attribute', () => {
    const name = `${'a'.repeat(100)} board`
    render(<PageHeader title={name} actions={<button>Create issue</button>} />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveAttribute('title', name)
    expect(screen.getByRole('button', { name: 'Create issue' })).toBeInTheDocument()
  })
})
