import { userInitials } from '../../../shared/user.ts'
import './UserAvatar.scss'

interface UserAvatarProps {
  name: string
  email: string
  /** The accessible name, e.g. "Assignee: Ada Lovelace". */
  label: string
  /** Pixels. Default 22. */
  size?: number
  /** Replaces the initials, e.g. "?" for an unknown user. */
  text?: string
}

/** A circle with a user's initials. */
export default function UserAvatar({ name, email, label, size = 22, text }: UserAvatarProps) {
  return (
    <span
      className="user-avatar"
      role="img"
      aria-label={label}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.45) }}
    >
      {text ?? userInitials(name, email)}
    </span>
  )
}
