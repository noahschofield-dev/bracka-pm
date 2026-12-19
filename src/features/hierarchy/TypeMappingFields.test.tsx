import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { TypeMap, TypeUsage } from '../../../shared/hierarchy.ts'
import { otherScheme } from '../../test/fixtures'
import TypeMappingFields from './TypeMappingFields'

const used: TypeUsage[] = [
  { typeId: 't-story', name: 'Story', count: 12 },
  { typeId: 't-bug', name: 'Bug', count: 1 },
]

function Harness({ onChange }: { onChange?: (m: TypeMap) => void }) {
  const [value, setValue] = useState<TypeMap>({})
  return (
    <TypeMappingFields
      used={used}
      target={otherScheme}
      value={value}
      onChange={(next) => {
        setValue(next)
        onChange?.(next)
      }}
    />
  )
}

describe('TypeMappingFields', () => {
  it('one labelled select per type, with the issue count, and a "Choose a type" first option', () => {
    render(<Harness />)
    const story = screen.getByLabelText('Story (12 issues)') as HTMLSelectElement
    const bug = screen.getByLabelText('Bug (1 issue)') as HTMLSelectElement
    expect(story.options[0]).toHaveTextContent('Choose a type')
    expect(story.value).toBe('')
    expect(bug.value).toBe('')
  })

  it('groups the target types by level', () => {
    render(<Harness />)
    const story = screen.getByLabelText('Story (12 issues)')
    expect(within(story).getByRole('group', { name: 'Phase' })).toBeInTheDocument()
    expect(within(story).getByRole('group', { name: 'Step' })).toBeInTheDocument()
    expect(within(story).getByRole('option', { name: 'Phase' })).toBeInTheDocument()
    expect(within(story).getByRole('option', { name: 'Task' })).toBeInTheDocument()
  })

  it('choosing sets the map, and going back to "Choose a type" stores a blank', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<Harness onChange={onChange} />)
    await user.selectOptions(screen.getByLabelText('Story (12 issues)'), 't2-task')
    expect(onChange).toHaveBeenLastCalledWith({ 't-story': 't2-task' })
    await user.selectOptions(screen.getByLabelText('Bug (1 issue)'), 't2-phase')
    expect(onChange).toHaveBeenLastCalledWith({ 't-story': 't2-task', 't-bug': 't2-phase' })
    await user.selectOptions(screen.getByLabelText('Story (12 issues)'), '')
    expect(onChange).toHaveBeenLastCalledWith({ 't-story': '', 't-bug': 't2-phase' })
  })

  it('shows the chosen values and can be disabled', () => {
    render(<TypeMappingFields used={used} target={otherScheme} value={{ 't-story': 't2-task' }} onChange={() => {}} disabled />)
    const story = screen.getByLabelText('Story (12 issues)') as HTMLSelectElement
    expect(story.value).toBe('t2-task')
    expect(story).toBeDisabled()
    expect(screen.getByLabelText('Bug (1 issue)')).toBeDisabled()
  })
})
