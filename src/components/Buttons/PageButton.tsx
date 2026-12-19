import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react'
import './PageButton.scss'

export type PageButtonVariant = 'primary' | 'secondary' | 'tertiary' | 'danger'

interface PageButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'title'> {
  /** Button text. Omit for an icon-only button (then pass an aria-label). */
  title?: string
  icon?: ReactNode
  variant?: PageButtonVariant
  /** React 19 passes a ref as a plain prop. */
  ref?: Ref<HTMLButtonElement>
}

export default function PageButton({
  title,
  icon,
  variant = 'primary',
  type = 'button',
  className,
  ...buttonProps
}: PageButtonProps) {
  const classes = ['page-button', `page-button--${variant}`, className].filter(Boolean).join(' ')

  return (
    <button className={classes} type={type} {...buttonProps}>
      {icon}
      {title && <span className="page-button__text">{title}</span>}
    </button>
  )
}
