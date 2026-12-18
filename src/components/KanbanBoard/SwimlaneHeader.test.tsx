import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import SwimlaneHeader from './SwimlaneHeader'

describe('SwimlaneHeader', () => {
  it('E34: a name containing HTML is shown as text and nothing runs', () => {
    const w = window as unknown as { __ran?: boolean }
    w.__ran = false
    const name = '<img src=x onerror="window.__ran = true"><b>x</b>'
    const { container } = render(<SwimlaneHeader textField={name} />)
    expect(screen.getByText(name)).toBeInTheDocument()
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('b')).toBeNull()
    expect(w.__ran).toBe(false)
  })

  it('E34: renders a plain name in the lane text element', () => {
    const { container } = render(<SwimlaneHeader textField="Backlog" />)
    expect(container.querySelector('.e-swimlane-text')).toHaveTextContent('Backlog')
  })
})
