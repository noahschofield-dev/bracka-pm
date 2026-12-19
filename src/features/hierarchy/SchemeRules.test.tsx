// E35 to E38: the "Nesting rules" form.
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { HierarchyScheme, HierarchySettings, SchemeUpdate } from '../../../shared/hierarchy.ts'
import { freeScheme } from '../../test/fixtures'
import SchemeRules from './SchemeRules'

const STRICT: HierarchySettings = { mode: 'strict', maxDepth: null, depthLabels: [] }
const FREE: HierarchySettings = { mode: 'free', maxDepth: 4, depthLabels: ['Plan', 'Review'] }
const saved = freeScheme as HierarchyScheme

function setup(settings: HierarchySettings = STRICT, onSave = vi.fn<(changes: SchemeUpdate) => Promise<HierarchyScheme | null>>(async () => saved), disabled = false) {
  const view = render(<SchemeRules settings={settings} disabled={disabled} onSave={onSave} />)
  return { onSave, ...view }
}
const save = () => screen.getByRole('button', { name: 'Save rules' })
const radio = (name: string) => screen.getByRole('radio', { name })

describe('SchemeRules: the form', () => {
  it('has a "Nesting rules" group (no heading) with three mode radios that carry the explanation', () => {
    setup()
    expect(screen.getByRole('group', { name: 'Nesting rules' })).toBeInTheDocument()
    expect(screen.queryByRole('heading')).toBeNull()
    expect(screen.getAllByRole('radio')).toHaveLength(3)
    expect(radio('Strict')).toBeChecked()
    expect(radio('Strict')).toHaveAccessibleDescription('A parent is exactly one level above its child, as in Epic > Story > Sub-task.')
    expect(radio('Flexible')).toHaveAccessibleDescription('A parent can be on any level above, so a Sub-task can sit directly under an Epic.')
    expect(radio('Free')).toHaveAccessibleDescription("Any item can go under any other item. Levels don't limit nesting.")
  })

  it('the diagrams are hidden from assistive technology', () => {
    const { container } = setup()
    const svgs = container.querySelectorAll('svg')
    expect(svgs.length).toBeGreaterThanOrEqual(3)
    for (const svg of svgs) expect(svg).toHaveAttribute('aria-hidden', 'true')
  })

  it('max depth and depth labels show for free mode only', async () => {
    setup()
    expect(screen.queryByLabelText('Max depth')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Add depth label' })).toBeNull()
    await userEvent.click(radio('Free'))
    expect(screen.getByLabelText('Max depth')).toBeInTheDocument()
    expect(screen.getByText('Levels of items, not counting the project or section. Leave empty for no limit.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add depth label' })).toBeInTheDocument()
    await userEvent.click(radio('Flexible'))
    expect(screen.queryByLabelText('Max depth')).toBeNull()
  })

  it('a free scheme starts with its saved max depth and labels', () => {
    setup(FREE)
    expect(radio('Free')).toBeChecked()
    expect(screen.getByLabelText('Max depth')).toHaveValue(4)
    expect(screen.getByLabelText('Depth 1')).toHaveValue('Plan')
    expect(screen.getByLabelText('Depth 2')).toHaveValue('Review')
  })
})

describe('E35: saving', () => {
  it('sends only the changed mode', async () => {
    const { onSave } = setup()
    await userEvent.click(radio('Flexible'))
    await userEvent.click(save())
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(onSave).toHaveBeenCalledWith({ mode: 'flexible' })
  })

  it('sends nothing when nothing changed', async () => {
    const { onSave } = setup(FREE)
    await userEvent.click(save())
    expect(onSave).not.toHaveBeenCalled()
  })

  it('sends only the changed max depth, with null when it is cleared', async () => {
    const { onSave } = setup(FREE)
    const depth = screen.getByLabelText('Max depth')
    await userEvent.clear(depth)
    await userEvent.type(depth, '6')
    await userEvent.click(save())
    expect(onSave).toHaveBeenLastCalledWith({ maxDepth: 6 })
    await userEvent.clear(depth)
    await userEvent.click(save())
    expect(onSave).toHaveBeenLastCalledWith({ maxDepth: null })
  })

  it('switching to free with a max depth and a label sends all three', async () => {
    const { onSave } = setup()
    await userEvent.click(radio('Free'))
    await userEvent.type(screen.getByLabelText('Max depth'), '3')
    await userEvent.click(screen.getByRole('button', { name: 'Add depth label' }))
    await userEvent.type(screen.getByLabelText('Depth 1'), 'Plan')
    await userEvent.click(save())
    expect(onSave).toHaveBeenCalledWith({ mode: 'free', maxDepth: 3, depthLabels: ['Plan'] })
  })

  it('a double click sends one request', async () => {
    let finish: (scheme: HierarchyScheme) => void = () => {}
    const onSave = vi.fn(() => new Promise<HierarchyScheme>((resolve) => (finish = resolve)))
    setup(STRICT, onSave)
    await userEvent.click(radio('Flexible'))
    await userEvent.dblClick(save())
    expect(onSave).toHaveBeenCalledTimes(1)
    finish(saved)
  })

  it('every control is disabled while saving', () => {
    setup(FREE, undefined, true)
    for (const r of screen.getAllByRole('radio')) expect(r).toBeDisabled()
    expect(screen.getByLabelText('Max depth')).toBeDisabled()
    expect(screen.getByLabelText('Depth 1')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Remove depth label 1' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Add depth label' })).toBeDisabled()
    expect(save()).toBeDisabled()
  })
})

describe('E36: discard', () => {
  it('shows "Discard changes" only while there are unsaved changes, and restores the saved values', async () => {
    setup(FREE)
    expect(screen.queryByRole('button', { name: 'Discard changes' })).toBeNull()
    await userEvent.click(radio('Strict'))
    expect(screen.getByRole('button', { name: 'Discard changes' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Discard changes' }))
    expect(radio('Free')).toBeChecked()
    expect(screen.getByLabelText('Max depth')).toHaveValue(4)
    expect(screen.queryByRole('button', { name: 'Discard changes' })).toBeNull()
    expect(save()).toHaveFocus()
  })

  it('the choices stay when a save is refused (onSave returns null)', async () => {
    const onSave = vi.fn(async () => null)
    setup(STRICT, onSave)
    await userEvent.click(radio('Free'))
    await userEvent.click(save())
    expect(onSave).toHaveBeenCalled()
    expect(radio('Free')).toBeChecked()
    expect(screen.getByRole('button', { name: 'Discard changes' })).toBeInTheDocument()
  })

  it('when the saved settings change, the form starts from them', async () => {
    const onSave = vi.fn(async () => saved)
    const { rerender } = render(<SchemeRules settings={STRICT} disabled={false} onSave={onSave} />)
    await userEvent.click(radio('Flexible'))
    rerender(<SchemeRules settings={{ mode: 'flexible', maxDepth: null, depthLabels: [] }} disabled={false} onSave={onSave} />)
    expect(radio('Flexible')).toBeChecked()
    expect(screen.queryByRole('button', { name: 'Discard changes' })).toBeNull()
  })
})

describe('E37: checks before sending', () => {
  it.each(['0', '51', '2.5', '-3'])('max depth "%s" -> an error under the field, and no request', async (value) => {
    const { onSave } = setup(FREE)
    const depth = screen.getByLabelText('Max depth')
    await userEvent.clear(depth)
    await userEvent.type(depth, value)
    await userEvent.click(save())
    expect(await screen.findByText('Max depth must be a whole number from 1 to 50')).toBeInTheDocument()
    expect(depth).toHaveAttribute('aria-invalid', 'true')
    expect(depth).toHaveFocus()
    expect(onSave).not.toHaveBeenCalled()
  })

  it('1 and 50 are accepted', async () => {
    const { onSave } = setup(FREE)
    const depth = screen.getByLabelText('Max depth')
    for (const value of ['1', '50']) {
      await userEvent.clear(depth)
      await userEvent.type(depth, value)
      await userEvent.click(save())
      expect(onSave).toHaveBeenLastCalledWith({ maxDepth: Number(value) })
    }
  })

  it('a blank label in the middle -> "Depth 2 needs a label, or remove it." and no request', async () => {
    const { onSave } = setup({ mode: 'free', maxDepth: null, depthLabels: ['One', 'Two', 'Three'] })
    await userEvent.clear(screen.getByLabelText('Depth 2'))
    await userEvent.click(save())
    expect(await screen.findByText('Depth 2 needs a label, or remove it.')).toBeInTheDocument()
    expect(screen.getByLabelText('Depth 2')).toHaveFocus()
    expect(onSave).not.toHaveBeenCalled()
  })

  it('blank labels at the end are dropped', async () => {
    const { onSave } = setup({ mode: 'free', maxDepth: null, depthLabels: ['One'] })
    await userEvent.click(screen.getByRole('button', { name: 'Add depth label' }))
    await userEvent.click(screen.getByRole('button', { name: 'Add depth label' }))
    await userEvent.type(screen.getByLabelText('Depth 1'), '!')
    await userEvent.click(save())
    expect(onSave).toHaveBeenCalledWith({ depthLabels: ['One!'] })
  })

  it('only blank labels at the end and nothing else changed -> no request, and they are removed from the form', async () => {
    const { onSave } = setup({ mode: 'free', maxDepth: null, depthLabels: ['One'] })
    await userEvent.click(screen.getByRole('button', { name: 'Add depth label' }))
    expect(screen.getByLabelText('Depth 2')).toBeInTheDocument()
    await userEvent.click(save())
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.queryByLabelText('Depth 2')).toBeNull()
  })

  it('labels are trimmed before sending', async () => {
    const { onSave } = setup({ mode: 'free', maxDepth: null, depthLabels: [] })
    await userEvent.click(screen.getByRole('button', { name: 'Add depth label' }))
    await userEvent.type(screen.getByLabelText('Depth 1'), '  Plan  ')
    await userEvent.click(save())
    expect(onSave).toHaveBeenCalledWith({ depthLabels: ['Plan'] })
  })

  it('labels are limited to 50 characters in the input, and "Add depth label" stops at 50 labels', async () => {
    setup({ mode: 'free', maxDepth: null, depthLabels: Array.from({ length: 50 }, (_, i) => `L${i}`) })
    expect(screen.getByLabelText('Depth 1')).toHaveAttribute('maxlength', '50')
    expect(screen.getByRole('button', { name: 'Add depth label' })).toBeDisabled()
  })

  it('leaving free with limits to lose shows the warning, and not otherwise', async () => {
    setup(FREE)
    expect(screen.queryByText('Saving removes the max depth and depth labels.')).toBeNull()
    await userEvent.click(radio('Flexible'))
    expect(screen.getByText('Saving removes the max depth and depth labels.')).toBeInTheDocument()
    await userEvent.click(radio('Free'))
    expect(screen.queryByText('Saving removes the max depth and depth labels.')).toBeNull()
  })

  it('no warning when the free scheme has no max depth or labels', async () => {
    setup({ mode: 'free', maxDepth: null, depthLabels: [] })
    await userEvent.click(radio('Strict'))
    expect(screen.queryByText('Saving removes the max depth and depth labels.')).toBeNull()
  })

  it('leaving free sends only the mode (the server clears the rest)', async () => {
    const { onSave } = setup(FREE)
    await userEvent.click(radio('Flexible'))
    await userEvent.click(save())
    expect(onSave).toHaveBeenCalledWith({ mode: 'flexible' })
  })
})

describe('E38: keyboard and screen reader', () => {
  it('arrow keys change the mode', async () => {
    setup()
    radio('Strict').focus()
    await userEvent.keyboard('{ArrowRight}')
    expect(radio('Flexible')).toBeChecked()
    expect(radio('Flexible')).toHaveFocus()
    await userEvent.keyboard('{ArrowDown}')
    expect(radio('Free')).toBeChecked()
    await userEvent.keyboard('{ArrowLeft}')
    expect(radio('Flexible')).toBeChecked()
  })

  it('every label input and remove button names its depth', () => {
    setup({ mode: 'free', maxDepth: null, depthLabels: ['A', 'B', 'C'] })
    for (const n of [1, 2, 3]) {
      expect(screen.getByRole('textbox', { name: `Depth ${n}` })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: `Remove depth label ${n}` })).toBeInTheDocument()
    }
    expect(screen.getByRole('group', { name: 'Depth labels' })).toBeInTheDocument()
  })

  it('adding a label focuses the new input', async () => {
    setup({ mode: 'free', maxDepth: null, depthLabels: ['A'] })
    await userEvent.click(screen.getByRole('button', { name: 'Add depth label' }))
    await waitFor(() => expect(screen.getByLabelText('Depth 2')).toHaveFocus())
  })

  it('removing a label moves focus to a neighbour, the last one to "Add depth label"', async () => {
    setup({ mode: 'free', maxDepth: null, depthLabels: ['A', 'B', 'C'] })
    await userEvent.click(screen.getByRole('button', { name: 'Remove depth label 2' }))
    expect(screen.getAllByRole('textbox', { name: /^Depth / })).toHaveLength(2)
    await waitFor(() => expect(screen.getByLabelText('Depth 2')).toHaveFocus())
    expect(screen.getByLabelText('Depth 2')).toHaveValue('C')
    await userEvent.click(screen.getByRole('button', { name: 'Remove depth label 2' }))
    await waitFor(() => expect(screen.getByLabelText('Depth 1')).toHaveFocus())
    await userEvent.click(screen.getByRole('button', { name: 'Remove depth label 1' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add depth label' })).toHaveFocus())
  })

  it('removing the first of several labels keeps focus in the list', async () => {
    setup({ mode: 'free', maxDepth: null, depthLabels: ['A', 'B'] })
    await userEvent.click(screen.getByRole('button', { name: 'Remove depth label 1' }))
    await waitFor(() => expect(screen.getByLabelText('Depth 1')).toHaveFocus())
    expect(screen.getByLabelText('Depth 1')).toHaveValue('B')
  })

  it('E39: a 50-character label fits the input (no extra characters accepted)', async () => {
    setup({ mode: 'free', maxDepth: null, depthLabels: [''] })
    await userEvent.type(screen.getByLabelText('Depth 1'), 'x'.repeat(60))
    expect((screen.getByLabelText('Depth 1') as HTMLInputElement).value).toHaveLength(50)
  })
})
