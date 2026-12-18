import { CircleIcon } from '@phosphor-icons/react'
import type { IssueTypeIconName } from '../../../shared/hierarchy.ts'
import { TYPE_ICON_COMPONENTS } from './typeIcons'
import './IssueTypeIcon.scss'

interface IssueTypeIconProps {
  icon: IssueTypeIconName | string
  color: string
  /** The accessible name (the type's name). Omit when the name is shown next to the icon. */
  label?: string
  size?: number
}

/** An issue type's icon in its color. */
export default function IssueTypeIcon({ icon, color, label, size = 16 }: IssueTypeIconProps) {
  const Component = TYPE_ICON_COMPONENTS[icon as IssueTypeIconName] ?? CircleIcon
  const a11y = label ? ({ role: 'img', 'aria-label': label } as const) : ({ 'aria-hidden': true } as const)
  return (
    <span className="issue-type-icon" style={{ color }} {...a11y}>
      <Component size={size} weight="fill" aria-hidden="true" />
    </span>
  )
}
