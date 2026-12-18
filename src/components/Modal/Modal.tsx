import { useId, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { XIcon } from '@phosphor-icons/react'
import useModalFocus from '../../hooks/useModalFocus'
import './Modal.scss'

interface ModalProps {
  open: boolean
  onClose: () => void
  children: ReactNode
  /** Simple title for the default header. */
  title?: ReactNode
  /** Replaces the default header entirely. */
  header?: ReactNode
  /** Pinned to the bottom, e.g. Create / Cancel buttons. */
  footer?: ReactNode
  /** Number = pixels. Default 560. Never wider than the window. */
  width?: number | string
  closeOnBackdrop?: boolean
  className?: string
}

/**
 * Centered dialog floating over a dimmed page (like Jira's "Create issue").
 * Stays mounted so it can animate; hidden from Tab and screen readers while closed.
 * Use SidePanel instead for content that should sit next to the page.
 */
export default function Modal({
  open,
  onClose,
  children,
  title,
  header,
  footer,
  width = 560,
  closeOnBackdrop = true,
  className = '',
}: ModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const titleId = useId()

  // While closed the dialog is still in the DOM, so keep its contents out of the tab order.
  useLayoutEffect(() => {
    dialogRef.current?.toggleAttribute('inert', !open)
  }, [open])

  useModalFocus({ open, dialogRef, onEscape: onClose })

  const style = {
    width: typeof width === 'number' ? `min(${width}px, calc(100vw - 32px))` : width,
  } as CSSProperties

  return createPortal(
    <div
      className={`modal${open ? ' is-open' : ''}`}
      onMouseDown={(e) => {
        // Only a press that starts on the dim area closes it, so dragging a text selection out of the dialog doesn't.
        if (closeOnBackdrop && e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={dialogRef}
        className={`modal__dialog ${className}`.trim()}
        style={style}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-hidden={!open}
        aria-labelledby={header ? undefined : titleId}
      >
        {header ?? (
          <header className="modal__header">
            <h2 id={titleId} className="modal__title">{title}</h2>
            <button className="modal__close-button" type="button" onClick={onClose} aria-label="Close">
              <XIcon size={18} weight="bold" />
            </button>
          </header>
        )}
        <div className="modal__body">{children}</div>
        {footer && <footer className="modal__footer">{footer}</footer>}
      </div>
    </div>,
    document.body,
  )
}
