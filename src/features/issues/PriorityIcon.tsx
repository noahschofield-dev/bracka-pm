import {
  CaretDoubleDownIcon,
  CaretDoubleUpIcon,
  CaretDownIcon,
  CaretUpIcon,
  EqualsIcon,
  type Icon,
} from '@phosphor-icons/react'
import type { IssuePriority } from '../../../shared/issue.ts'
import './PriorityIcon.scss'

const ICONS: Record<IssuePriority, Icon> = {
  highest: CaretDoubleUpIcon,
  high: CaretUpIcon,
  medium: EqualsIcon,
  low: CaretDownIcon,
  lowest: CaretDoubleDownIcon,
}

interface PriorityIconProps {
  priority: IssuePriority
  /** The accessible name. Omit when the priority's name is shown next to the icon. */
  label?: string
  size?: number
}

/** A priority's icon in its color. */
export default function PriorityIcon({ priority, label, size = 14 }: PriorityIconProps) {
  const Component = ICONS[priority]
  const a11y = label ? ({ role: 'img', 'aria-label': label } as const) : ({ 'aria-hidden': true } as const)
  return (
    <span className={`priority-icon priority-icon--${priority}`} {...a11y}>
      <Component size={size} weight="bold" aria-hidden="true" />
    </span>
  )
}
