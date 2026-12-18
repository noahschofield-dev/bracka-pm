import { useEffect, useRef, type RefObject } from 'react'

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

interface UseModalFocusOptions {
  open: boolean
  dialogRef: RefObject<HTMLElement | null>
  onEscape: () => void
  /**
   * true (default): a real modal. Tab is trapped inside and Escape always closes it.
   * false: a docked pane next to the page. Tab moves on freely and Escape only closes it
   * while focus is inside the pane.
   */
  modal?: boolean
}

/**
 * Accessibility behavior for Modal and SidePanel:
 * - moves focus into the dialog when it opens
 * - keeps Tab / Shift+Tab inside the dialog
 * - closes on Escape
 * - returns focus to whatever was focused before it opened
 */
export default function useModalFocus({ open, dialogRef, onEscape, modal = true }: UseModalFocusOptions) {
  // Keep the latest callback without re-running the effect (which would steal focus on every render).
  const onEscapeRef = useRef(onEscape)
  useEffect(() => {
    onEscapeRef.current = onEscape
  })

  useEffect(() => {
    if (!open) return
    const previouslyFocused = document.activeElement as HTMLElement | null
    dialogRef.current?.focus()

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (modal || dialogRef.current?.contains(document.activeElement)) onEscapeRef.current()
        return
      }
      if (e.key !== 'Tab' || !modal) return

      const dialog = dialogRef.current
      if (!dialog) return
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE))
      if (focusable.length === 0) {
        e.preventDefault()
        dialog.focus()
        return
      }

      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      const active = document.activeElement

      if (!dialog.contains(active) || (e.shiftKey && (active === first || active === dialog))) {
        e.preventDefault()
        ;(e.shiftKey ? last : first).focus()
      } else if (!e.shiftKey && active === last) {
        e.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      previouslyFocused?.focus?.()
    }
  }, [open, dialogRef, modal])
}
