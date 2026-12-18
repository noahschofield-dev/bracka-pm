// The user fields the API shares with the pickers.

export interface UserSummary {
  id: string
  name: string
  email: string
}

/** "Ada Lovelace" -> "AL", "Ada" -> "A", and the email's first letter when there's no name. */
export function userInitials(name: string, email: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return (email.trim().charAt(0) || '?').toUpperCase()
  const first = Array.from(words[0])[0]
  if (words.length === 1) return first.toUpperCase()
  return (first + Array.from(words[words.length - 1])[0]).toUpperCase()
}
