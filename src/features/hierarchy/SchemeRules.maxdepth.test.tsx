// S1: unreadable text in the max depth number input is not the same as an empty field.
// jsdom never sets validity.badInput, so these tests simulate what a browser does: the input keeps the
// unreadable text, reports value '' and validity.badInput true, and an input event fires. The value is
// changed through the native setter so React's value tracking sees the same thing as in a browser.
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { HierarchyScheme, HierarchySettings, SchemeUpdate } from '../../../shared/hierarchy.ts'
import { freeScheme } from '../../test/fixtures'
import SchemeRules from './SchemeRules'

const FREE: HierarchySettings = { mode: 'free', maxDepth: 4, depthLabels: ['Plan'] }
const FREE_NO_LIMIT: HierarchySettings = { mode: 'free', maxDepth: null, depthLabels: ['Plan'] }
const ERROR = 'Max depth must be a whole number from 1 to 50'

function setup(settings: HierarchySettings) {
  const onSave = vi.fn<(changes: SchemeUpdate) => Promise<HierarchyScheme | null>>(async () => freeScheme as HierarchyScheme)
  render(<SchemeRules settings={settings} disabled={false} onSave={onSave} />)
  return { onSave }
}
const depthInput = () => screen.getByLabelText('Max depth') as HTMLInputElement
const save = () => screen.getByRole('button', { name: 'Save rules' })

const nativeValueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
/** What a browser does when the user types: value ('' for unreadable text), badInput, then an input event. */
function browserInput(input: HTMLInputElement, value: string, badInput: boolean) {
  Object.defineProperty(input, 'validity', { configurable: true, get: () => ({ badInput }) })
  nativeValueSetter.call(input, value)
  fireEvent(input, new Event('input', { bubbles: true }))
}

describe('S1: unreadable max depth text', () => {
  it('shows the range error, links it with aria-describedby, focuses the field and sends nothing', async () => {
    const { onSave } = setup(FREE)
    browserInput(depthInput(), '', true)
    await userEvent.click(save())
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent(ERROR)
    expect(depthInput()).toHaveFocus()
    expect(depthInput()).toHaveAttribute('aria-invalid', 'true')
    expect(depthInput()).toHaveAccessibleDescription(`${ERROR} Levels of items, not counting the project or section. Leave empty for no limit.`)
    expect(depthInput().getAttribute('aria-describedby')).toContain(screen.getByRole('alert').id)
  })

  it('also refuses it when there was no saved limit', async () => {
    const { onSave } = setup(FREE_NO_LIMIT)
    // Nothing is typed yet: the tracked value is '' so a browser would not call onChange for '' -> unreadable
    // (see the hypothesis tests below). Type a digit first so the change registers, then make it unreadable.
    await userEvent.type(depthInput(), '5')
    browserInput(depthInput(), '', true)
    await userEvent.click(save())
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent(ERROR)
  })

  it('an empty field still saves as no limit', async () => {
    const { onSave } = setup(FREE)
    await userEvent.clear(depthInput())
    await userEvent.click(save())
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(onSave).toHaveBeenCalledWith({ maxDepth: null })
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('the unreadable text counts as a change (Discard changes shows) and Discard clears the state', async () => {
    const { onSave } = setup(FREE)
    expect(screen.queryByRole('button', { name: 'Discard changes' })).toBeNull()
    browserInput(depthInput(), '', true)
    await userEvent.click(screen.getByRole('button', { name: 'Discard changes' }))
    expect(depthInput()).toHaveValue(4)
    expect(screen.queryByRole('button', { name: 'Discard changes' })).toBeNull()
    // The flag is gone: saving now has nothing to send and shows no error.
    await userEvent.click(save())
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('fixing the text after the error saves the new number', async () => {
    const { onSave } = setup(FREE)
    browserInput(depthInput(), '', true)
    await userEvent.click(save())
    expect(screen.getByRole('alert')).toHaveTextContent(ERROR)
    browserInput(depthInput(), '7', false)
    await userEvent.click(save())
    expect(onSave).toHaveBeenCalledWith({ maxDepth: 7 })
  })

  it('without an error the input points only at the hint', () => {
    setup(FREE)
    expect(depthInput().getAttribute('aria-describedby')).toMatch(/-max-depth-hint$/)
  })
})

// Hypothesis from the orchestrator: React only calls onChange when its tracked value changed, and
// unreadable text and an empty field both report value ''.
describe('S1 hypothesis: unreadable text and empty both report value ""', () => {
  it('(a) unreadable text, then the user clears the field: it saves as no limit, not an error', async () => {
    const { onSave } = setup(FREE)
    browserInput(depthInput(), '', true) // typed "-": value '', badInput true
    browserInput(depthInput(), '', false) // deleted the "-": value '', badInput false
    await userEvent.click(save())
    expect(screen.queryByRole('alert')).toBeNull()
    expect(onSave).toHaveBeenCalledWith({ maxDepth: null })
  })

  it('(b) field cleared to empty, then unreadable text typed: it is refused, not saved as no limit', async () => {
    const { onSave } = setup(FREE)
    await userEvent.clear(depthInput()) // value '' (a real change from "4")
    browserInput(depthInput(), '', true) // typed "-": value stays '', badInput true
    await userEvent.click(save())
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent(ERROR)
  })
})

// Paths that depend on the key-remount of the input and on mode changes (build-notes-3).
describe('S1: Discard, mode round trip and typing into an empty field', () => {
  it('Discard changes shows when unreadable text is typed into an empty field (no saved limit)', async () => {
    setup(FREE_NO_LIMIT)
    expect(screen.queryByRole('button', { name: 'Discard changes' })).toBeNull()
    browserInput(depthInput(), '', true) // value stays '', so only onInput can see it
    expect(screen.getByRole('button', { name: 'Discard changes' })).toBeInTheDocument()
  })

  it('Discard on unreadable text with no saved limit mounts a fresh empty input and moves focus to Save', async () => {
    const { onSave } = setup(FREE_NO_LIMIT)
    const before = depthInput()
    browserInput(before, '', true)
    await userEvent.click(screen.getByRole('button', { name: 'Discard changes' }))
    const after = depthInput()
    expect(after).not.toBe(before) // remounted, so the unreadable text is gone from the DOM
    expect(after).toHaveValue(null)
    expect(after.validity.badInput).toBe(false)
    expect(save()).toHaveFocus()
    expect(screen.queryByRole('button', { name: 'Discard changes' })).toBeNull()
    await userEvent.click(save())
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('Discard after a refused save clears the error and keeps focus on Save, not on the remounted input', async () => {
    setup(FREE_NO_LIMIT)
    browserInput(depthInput(), '', true)
    await userEvent.click(save())
    expect(screen.getByRole('alert')).toHaveTextContent(ERROR)
    await userEvent.click(screen.getByRole('button', { name: 'Discard changes' }))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(save()).toHaveFocus()
    expect(depthInput()).not.toHaveFocus()
  })

  it('free -> strict -> free leaves no stale flag: the input is fresh and saves nothing', async () => {
    const { onSave } = setup(FREE_NO_LIMIT)
    browserInput(depthInput(), '', true)
    await userEvent.click(screen.getByRole('radio', { name: /Strict/ }))
    expect(screen.queryByLabelText('Max depth')).toBeNull()
    await userEvent.click(screen.getByRole('radio', { name: /Free/ }))
    expect(depthInput()).toHaveValue(null)
    expect(depthInput().validity.badInput).toBe(false)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Discard changes' })).toBeNull()
    await userEvent.click(save())
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('unreadable text does not block saving another mode, and does not count as a change in it', async () => {
    const { onSave } = setup(FREE)
    browserInput(depthInput(), '', true)
    await userEvent.click(screen.getByRole('radio', { name: /Flexible/ }))
    await userEvent.click(save())
    expect(screen.queryByRole('alert')).toBeNull()
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(onSave).toHaveBeenCalledWith({ mode: 'flexible' })
  })

  it('switching from strict to free and saving shows no max depth error', async () => {
    const strict: HierarchySettings = { mode: 'strict', maxDepth: null, depthLabels: [] }
    const { onSave } = setup(strict)
    await userEvent.click(screen.getByRole('radio', { name: /Free/ }))
    await userEvent.click(save())
    expect(screen.queryByRole('alert')).toBeNull()
    expect(onSave).toHaveBeenCalledWith({ mode: 'free' })
  })
})
