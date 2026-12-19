import type { ReactNode } from 'react'

export interface PickerOption<T extends string = string> {
  value: T
  label: string
  icon?: ReactNode
  /** Short bold text before the label, e.g. an issue key. */
  prefix?: string
  /** Muted text after the label, e.g. an email address. */
  detail?: string
  /** Options with the same group sit together under this heading. */
  group?: string
}

export const optionId = (listId: string, index: number) => `${listId}-option-${index}`

/** Where ArrowDown or ArrowUp moves the highlight. It wraps around. */
export function nextIndex(key: 'ArrowDown' | 'ArrowUp', current: number, count: number): number {
  if (count === 0) return 0
  if (key === 'ArrowDown') return (current + 1) % count
  return current <= 0 ? count - 1 : current - 1
}
