import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import FormField from './FormField.tsx'

describe('FormField', () => {
  it('labels its control', () => {
    render(
      <FormField label="Title" htmlFor="title">
        <input id="title" />
      </FormField>,
    )
    expect(screen.getByLabelText('Title')).toBeInTheDocument()
  })

  it('shows an error as an alert only when there is one', () => {
    const { rerender } = render(
      <FormField label="Title" htmlFor="title">
        <input id="title" />
      </FormField>,
    )
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    rerender(
      <FormField label="Title" htmlFor="title" error="Title is required">
        <input id="title" />
      </FormField>,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Title is required')
  })
})
