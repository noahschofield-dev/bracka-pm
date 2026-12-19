import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { StatusMap, StatusUsage } from '../../../shared/workflow.ts'
import { otherWorkflow } from '../../test/fixtures'
import StatusMappingFields from './StatusMappingFields'

const used: StatusUsage[] = [
  { statusId: 'u1', name: 'In review', category: 'in_progress', count: 12 },
  { statusId: 'u2', name: 'Blocked', category: 'in_progress', count: 1 },
]

describe('StatusMappingFields', () => {
  it('labels each select with the status and its count, offers "Choose a status" and one group per category', () => {
    render(<StatusMappingFields used={used} target={otherWorkflow} value={{}} onChange={() => {}} />)
    const select = screen.getByLabelText('In review (12 issues)') as HTMLSelectElement
    expect(screen.getByLabelText('Blocked (1 issue)')).toBeInTheDocument()
    expect(select.options[0].textContent).toBe('Choose a status')
    expect(select.value).toBe('')
    const groups = Array.from(select.querySelectorAll('optgroup')).map((g) => g.label)
    expect(groups).toEqual(['To do', 'In progress', 'Done'])
    expect(within(select).getByRole('option', { name: 'Published' })).toBeInTheDocument()
  })

  it('skips a category the target has no status for', () => {
    const noDone = { ...otherWorkflow, statuses: otherWorkflow.statuses.filter((s) => s.category !== 'done') }
    render(<StatusMappingFields used={used} target={noDone} value={{}} onChange={() => {}} />)
    const select = screen.getByLabelText('In review (12 issues)') as HTMLSelectElement
    expect(Array.from(select.querySelectorAll('optgroup')).map((g) => g.label)).toEqual(['To do', 'In progress'])
  })

  it('reports a choice with the previous choices kept, and shows the given value', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    function Harness() {
      const [value, setValue] = useState<StatusMap>({ u2: 'st2-draft' })
      return (
        <StatusMappingFields
          used={used}
          target={otherWorkflow}
          value={value}
          onChange={(next) => {
            onChange(next)
            setValue(next)
          }}
        />
      )
    }
    render(<Harness />)
    expect(screen.getByLabelText('Blocked (1 issue)')).toHaveValue('st2-draft')
    await user.selectOptions(screen.getByLabelText('In review (12 issues)'), 'st2-review')
    expect(onChange).toHaveBeenCalledWith({ u2: 'st2-draft', u1: 'st2-review' })
  })

  it('disables every select when disabled', () => {
    render(<StatusMappingFields used={used} target={otherWorkflow} value={{}} onChange={() => {}} disabled />)
    expect(screen.getByLabelText('In review (12 issues)')).toBeDisabled()
    expect(screen.getByLabelText('Blocked (1 issue)')).toBeDisabled()
  })

  it('E40: HTML in a status name is text', () => {
    const evil = { ...otherWorkflow, statuses: [{ ...otherWorkflow.statuses[0], name: '<b>x</b>' }, ...otherWorkflow.statuses.slice(1)] }
    const { container } = render(
      <StatusMappingFields used={[{ statusId: 'u', name: '<i>y</i>', category: 'todo', count: 1 }]} target={evil} value={{}} onChange={() => {}} />,
    )
    expect(screen.getByLabelText('<i>y</i> (1 issue)')).toBeInTheDocument()
    expect(screen.getByRole('option', { name: '<b>x</b>' })).toBeInTheDocument()
    expect(container.querySelector('b, i')).toBeNull()
  })
})
