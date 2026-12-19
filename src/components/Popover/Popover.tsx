import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import './Popover.scss'

interface PopoverProps {
  /** The control the popover hangs from. */
  anchor: RefObject<HTMLElement | null>
  children: ReactNode
}

const GAP = 4
const EDGE = 8

/** Puts the popover under the anchor, or above it when there's more room there. */
function place(popover: HTMLElement, anchor: HTMLElement) {
  const rect = anchor.getBoundingClientRect()
  popover.style.minWidth = `${rect.width}px`
  popover.style.maxHeight = ''
  const below = window.innerHeight - rect.bottom - GAP - EDGE
  const above = rect.top - GAP - EDGE
  const openAbove = popover.offsetHeight > below && above > below
  popover.style.maxHeight = `${Math.max(openAbove ? above : below, 0)}px`
  popover.style.top = openAbove ? 'auto' : `${rect.bottom + GAP}px`
  popover.style.bottom = openAbove ? `${window.innerHeight - rect.top + GAP}px` : 'auto'
  popover.style.left = `${Math.max(EDGE, Math.min(rect.left, window.innerWidth - popover.offsetWidth - EDGE))}px`
}

/**
 * The floating box of a picker (option list, calendar). Render it only while it's open.
 * It lives on <body> so dialogs and grid cells can't clip it. Focus stays in the control that
 * opened it: a press inside never moves focus, so the control can close it on blur.
 */
export default function Popover({ anchor, children }: PopoverProps) {
  const ref = useRef<HTMLDivElement>(null)

  // After every render: the contents (and so the height) may have changed.
  useLayoutEffect(() => {
    if (ref.current && anchor.current) place(ref.current, anchor.current)
  })

  useEffect(() => {
    function follow(e: Event) {
      if (e.target instanceof Node && ref.current?.contains(e.target)) return
      if (ref.current && anchor.current) place(ref.current, anchor.current)
    }
    window.addEventListener('resize', follow)
    document.addEventListener('scroll', follow, true)
    return () => {
      window.removeEventListener('resize', follow)
      document.removeEventListener('scroll', follow, true)
    }
  }, [anchor])

  return createPortal(
    <div ref={ref} className="popover" onMouseDown={(e) => e.preventDefault()}>
      {children}
    </div>,
    document.body,
  )
}
