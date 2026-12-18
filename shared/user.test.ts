import { describe, expect, it } from 'vitest'
import { userInitials } from './user.ts'

describe('userInitials', () => {
  it.each([
    ['Ada Lovelace', 'a@example.com', 'AL'],
    ['Ada', 'a@example.com', 'A'],
    ['', 'zed@example.com', 'Z'],
    ['  ada   byron   lovelace ', 'a@example.com', 'AL'],
    ['ada lovelace', 'a@example.com', 'AL'],
  ])('%j -> %s', (name, email, expected) => expect(userInitials(name, email)).toBe(expected))
})
