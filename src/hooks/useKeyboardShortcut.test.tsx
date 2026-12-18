import { fireEvent, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { isEditableTarget, useKeyboardShortcut } from './useKeyboardShortcut'

function Probe({ handler, enabled = true }: { handler: () => void; enabled?: boolean }) {
  useKeyboardShortcut('c', handler, { enabled })
  return (
    <div>
      <input aria-label="field" />
      <textarea aria-label="area" />
      <div data-testid="editable" contentEditable suppressContentEditableWarning />
      <div role="combobox" aria-label="combo" aria-expanded="false">
        <span data-testid="combo-child">x</span>
      </div>
      <button>plain</button>
    </div>
  )
}

describe('useKeyboardShortcut', () => {
  it('E56: c on the body fires and prevents default', () => {
    const handler = vi.fn()
    render(<Probe handler={handler} />)
    const notCancelled = fireEvent.keyDown(document.body, { key: 'c' })
    expect(handler).toHaveBeenCalledTimes(1)
    expect(notCancelled).toBe(false)
  })

  it('E56: upper-case C fires too', () => {
    const handler = vi.fn()
    render(<Probe handler={handler} />)
    fireEvent.keyDown(document.body, { key: 'C' })
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('E56: other keys do nothing', () => {
    const handler = vi.fn()
    render(<Probe handler={handler} />)
    fireEvent.keyDown(document.body, { key: 'x' })
    expect(handler).not.toHaveBeenCalled()
  })

  it.each([
    ['input', () => document.querySelector('input')!],
    ['textarea', () => document.querySelector('textarea')!],
    ['combobox', () => document.querySelector('[data-testid="combo-child"]')!],
  ])('E56: does nothing inside a %s', (_n, get) => {
    const handler = vi.fn()
    render(<Probe handler={handler} />)
    fireEvent.keyDown(get(), { key: 'c' })
    expect(handler).not.toHaveBeenCalled()
  })

  it('E56: does nothing inside a contenteditable element', () => {
    const handler = vi.fn()
    render(<Probe handler={handler} />)
    const editable = document.querySelector('[data-testid="editable"]') as HTMLElement
    // jsdom does not implement isContentEditable, so the hook falls back to the attribute check.
    fireEvent.keyDown(editable, { key: 'c' })
    expect(handler).not.toHaveBeenCalled()
  })

  it.each([['ctrlKey'], ['metaKey'], ['altKey']])('E56: does nothing with %s', (mod) => {
    const handler = vi.fn()
    render(<Probe handler={handler} />)
    fireEvent.keyDown(document.body, { key: 'c', [mod]: true })
    expect(handler).not.toHaveBeenCalled()
  })

  it('E56: does nothing on a repeat or while disabled', () => {
    const handler = vi.fn()
    const { rerender } = render(<Probe handler={handler} />)
    fireEvent.keyDown(document.body, { key: 'c', repeat: true })
    expect(handler).not.toHaveBeenCalled()
    rerender(<Probe handler={handler} enabled={false} />)
    fireEvent.keyDown(document.body, { key: 'c' })
    expect(handler).not.toHaveBeenCalled()
  })
})

describe('isEditableTarget', () => {
  it('is false for null and plain elements', () => {
    expect(isEditableTarget(null)).toBe(false)
    expect(isEditableTarget(document.createElement('button'))).toBe(false)
  })
  it('is true inside an .e-popup', () => {
    const popup = document.createElement('div')
    popup.className = 'e-popup'
    const child = document.createElement('span')
    popup.appendChild(child)
    expect(isEditableTarget(child)).toBe(true)
  })
})
