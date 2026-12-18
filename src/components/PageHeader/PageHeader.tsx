import type { ReactNode } from 'react'
import './PageHeader.scss'

interface PageHeaderProps {
  title: string
  /** Right-aligned content, usually one or more PageButtons. */
  actions?: ReactNode
}

export default function PageHeader({ title, actions }: PageHeaderProps) {
  return (
    <header className="page-header">
      <h1 className="page-header__title" title={title}>{title}</h1>
      {actions && <div className="page-header__actions">{actions}</div>}
    </header>
  )
}
