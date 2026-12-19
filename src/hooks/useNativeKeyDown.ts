import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'

/**
 * A keydown listener attached to the element itself, not through React. The issue list's cell
 * editors stop keydown events on their wrapper (so the grid never sees them), which is before
 * React's root listener runs. A React onKeyDown on a picker would never fire there.
 */
export default function useNativeKeyDown(ref: RefObject<HTMLElement | null>, handler: (e: KeyboardEvent) => void) {
  const latest = useRef(handler)
  useLayoutEffect(() => {
    latest.current = handler
  })
  useEffect(() => {
    const element = ref.current
    if (!element) return
    const listener = (e: KeyboardEvent) => latest.current(e)
    element.addEventListener('keydown', listener)
    return () => element.removeEventListener('keydown', listener)
  }, [ref])
}
