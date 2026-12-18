import { useContext, useId, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { XIcon } from '@phosphor-icons/react'
import { SidePanelSlotContext } from '../Layout/SidePanelSlot'
import useModalFocus from '../../hooks/useModalFocus'
import './SidePanel.scss'

interface SidePanelProps {
  open: boolean
  onClose: () => void
  children: ReactNode
  /** Simple title for the default header. */
  title?: ReactNode
  /** Replaces the default header entirely. */
  header?: ReactNode
  /** Pinned to the bottom, e.g. Save / Cancel buttons. */
  footer?: ReactNode
  /** Pixels. Default 420. */
  width?: number
  className?: string
  /** Any CSS color. Defaults to the standard border color. */
  borderColor?: string
}

/**
 * Docked panel on the right of the page area. It sits in the same row as the page and
 * squeezes it to make room (it does not float over it). The page stays usable while it is open.
 * It renders into Layout's panel slot, so it only works on pages inside the Layout.
 * Stays mounted so it can animate; hidden from Tab and screen readers while closed.
 * Use Modal instead for a centered dialog that blocks the page.
 */
export default function SidePanel({
  open,
  onClose,
  children,
  title,
  header,
  footer,
  width = 600,
  className = '',
  borderColor,
}: SidePanelProps) {
  const slot = useContext(SidePanelSlotContext)
  const panelRef = useRef<HTMLElement>(null)
  const titleId = useId()

  // While closed the panel is still in the DOM, so keep its contents out of the tab order.
  useLayoutEffect(() => {
    panelRef.current?.toggleAttribute('inert', !open)
  }, [open, slot])

  useModalFocus({ open, dialogRef: panelRef, onEscape: onClose, modal: false })

  if (!slot) return null

  const style = {
    '--side-panel-width': `${width}px`,
    ...(borderColor && { '--side-panel-border-color': borderColor }),
  } as CSSProperties

  return createPortal(
    <aside
      ref={panelRef}
      className={`side-panel${open ? ' is-open' : ''} ${className}`.trim()}
      style={style}
      tabIndex={-1}
      aria-hidden={!open}
      aria-labelledby={header ? undefined : titleId}
    >
      {/* Fixed width so the contents don't reflow while the panel animates open. */}
      <div className="side-panel__inner">
        {header ?? (
          <header className="side-panel__header">
            <h2 id={titleId} className="side-panel__title">{title}</h2>
            <button className="side-panel__close-button" type="button" onClick={onClose} aria-label="Close panel">
              <XIcon size={18} weight="bold" />
            </button>
          </header>
        )}
        <div className="side-panel__body">{children}</div>
        {footer && <footer className="side-panel__footer">{footer}</footer>}
      </div>
    </aside>,
    slot,
  )
}
