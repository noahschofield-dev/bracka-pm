import { useEffect, useRef, type ReactNode } from 'react'
import { focusCell } from './cellUtils'

interface CellEditorProps {
  /** The id of the control inside. The hidden label points at it, which gives Syncfusion pickers their name. */
  id: string
  /** The accessible name, e.g. "Status of BRK-12". */
  label: string
  /** Enter, when `commitOnEnter` is set and no picker popup is open. */
  onCommit?: () => void
  /** Escape (with no popup open). */
  onCancel: () => void
  commitOnEnter?: boolean
  /** Focus left the editor (and didn't go to a Syncfusion popup). Defaults to `onCancel`. */
  onBlurOutside?: () => void
  /** The `<cell id>:<column>` whose display button gets focus after a keyboard Enter or Escape. */
  returnFocusTo?: string
  children: ReactNode
}

const FOCUSABLE = 'input:not([type="hidden"]), select, textarea, button, [contenteditable="true"], [tabindex]:not([tabindex="-1"])'

/**
 * The shared wrapper for a cell editor.
 *
 * Keyboard handling uses NATIVE listeners, not React's. Syncfusion's grid listens on its own
 * element, and React handles events at the root container, so a React onKeyDown would run after
 * the grid had already seen the key. A native listener on this wrapper runs first and stops
 * propagation, so keys typed in an editor never reach the grid (Enter would otherwise start its
 * own edit, arrows would move the focused cell).
 */
export default function CellEditor({
  id,
  label,
  onCommit,
  onCancel,
  commitOnEnter,
  onBlurOutside,
  returnFocusTo,
  children,
}: CellEditorProps) {
  const ref = useRef<HTMLDivElement>(null)
  // The latest props, read by the listeners (which are attached once).
  const latest = useRef({ onCommit, onCancel, commitOnEnter, onBlurOutside, returnFocusTo })
  useEffect(() => {
    latest.current = { onCommit, onCancel, commitOnEnter, onBlurOutside, returnFocusTo }
  })

  useEffect(() => {
    const container = ref.current
    if (!container) return
    container.querySelector<HTMLElement>(FOCUSABLE)?.focus()

    // A picker's popup is open when its input (or a wrapper) says aria-expanded="true".
    let popupWasOpen = false
    const onKeyCapture = (e: KeyboardEvent) => {
      popupWasOpen = e.target instanceof Element && e.target.closest('[aria-expanded="true"]') !== null
    }
    const onKey = (e: KeyboardEvent) => {
      const { onCommit, onCancel, commitOnEnter, returnFocusTo } = latest.current
      if (e.key === 'Escape') {
        // With a popup open, Syncfusion closes just the popup and the editor stays.
        if (!popupWasOpen) {
          onCancel()
          if (returnFocusTo) focusCell(returnFocusTo)
        }
      } else if (e.key === 'Enter' && commitOnEnter && !popupWasOpen) {
        onCommit?.()
        if (returnFocusTo) focusCell(returnFocusTo)
      }
      // The grid never sees keys typed in an editor. Default actions (Tab, typing) still happen.
      e.stopPropagation()
    }
    const onFocusOut = (e: FocusEvent) => {
      const next = e.relatedTarget
      if (next instanceof Element && (container.contains(next) || next.closest('.e-popup'))) return
      // Focus can move to a popup item a moment later, so look again before closing.
      window.setTimeout(() => {
        if (!container.isConnected) return
        const active = document.activeElement
        if (active && (container.contains(active) || active.closest('.e-popup'))) return
        const { onBlurOutside, onCancel } = latest.current
        ;(onBlurOutside ?? onCancel)()
      }, 0)
    }
    container.addEventListener('keydown', onKeyCapture, true)
    container.addEventListener('keydown', onKey)
    container.addEventListener('focusout', onFocusOut)
    return () => {
      container.removeEventListener('keydown', onKeyCapture, true)
      container.removeEventListener('keydown', onKey)
      container.removeEventListener('focusout', onFocusOut)
    }
  }, [])

  return (
    <div ref={ref} className="list-cell__editor">
      <label htmlFor={id} className="visually-hidden">
        {label}
      </label>
      {children}
    </div>
  )
}
