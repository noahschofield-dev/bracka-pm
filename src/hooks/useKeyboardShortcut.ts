import { useEffect, useRef } from 'react'

/** True when typing in (or inside) a control, so a single-letter shortcut must not fire. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  if (target.closest('input, textarea, select')) return true
  if (target instanceof HTMLElement && target.isContentEditable) return true
  if (target.closest('[contenteditable]:not([contenteditable="false"])')) return true
  return target.closest('[role="combobox"], [role="listbox"], .e-popup') !== null
}

/** Runs `handler` when the plain key (no Ctrl, Meta or Alt) is pressed outside editable controls. */
export function useKeyboardShortcut(
  key: string,
  handler: (e: KeyboardEvent) => void,
  { enabled = true }: { enabled?: boolean } = {},
) {
  const handlerRef = useRef(handler)
  useEffect(() => {
    handlerRef.current = handler
  })

  useEffect(() => {
    if (!enabled) return
    function onKeyDown(e: KeyboardEvent) {
      if (e.key.toLowerCase() !== key.toLowerCase()) return
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (e.repeat || e.isComposing || e.defaultPrevented) return
      if (isEditableTarget(e.target)) return
      e.preventDefault()
      handlerRef.current(e)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [key, enabled])
}
