import { useRef, type KeyboardEvent } from 'react'

/**
 * Props for the element that wraps a Syncfusion picker. When Escape is pressed while the
 * picker's popup is open, only the popup should close, not the dialog or panel around it.
 * The capture handler runs before Syncfusion closes the popup, so it can see that it was open;
 * the bubble handler then stops the event before it reaches useModalFocus's document listener.
 */
export function useEscapeGuard() {
  const wasExpanded = useRef(false)
  return {
    onKeyDownCapture(e: KeyboardEvent<HTMLElement>) {
      wasExpanded.current =
        e.key === 'Escape' && e.target instanceof Element && e.target.closest('[aria-expanded="true"]') !== null
    },
    onKeyDown(e: KeyboardEvent<HTMLElement>) {
      if (e.key === 'Escape' && wasExpanded.current) {
        wasExpanded.current = false
        e.stopPropagation()
      }
    },
  }
}

/**
 * Gives the focusable part of a Syncfusion control the text of its visible <label for={id}>
 * as its accessible name. Syncfusion renders its own wrapper elements, so a plain
 * <label for> doesn't always reach the element that has focus.
 */
export function nameFromLabel(root: HTMLElement | null, id: string) {
  if (!root) return
  const label = document.querySelector<HTMLLabelElement>(`label[for="${CSS.escape(id)}"]`)
  const text = label?.textContent?.trim()
  if (!text) return
  const targets = root.querySelectorAll<HTMLElement>('[role="combobox"], [role="listbox"], input:not([type="hidden"]), [contenteditable="true"]')
  targets.forEach((el) => el.setAttribute('aria-label', text))
}
