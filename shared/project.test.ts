import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PROJECT_COLOR,
  DEFAULT_PROJECT_ICON,
  PROJECT_DESCRIPTION_MAX,
  PROJECT_KEY_MAX,
  PROJECT_KEY_MESSAGE,
  PROJECT_KEY_PATTERN,
  PROJECT_NAME_MAX,
} from './project.ts'

describe('PROJECT_KEY_PATTERN', () => {
  for (const key of ['BRK', 'AB', 'A1', 'ABCDEFGHIJ', 'A123456789', 'X9Z']) {
    it(`E6: accepts ${key}`, () => expect(PROJECT_KEY_PATTERN.test(key)).toBe(true))
  }
  for (const key of ['', 'A', 'a', 'brk', '1AB', 'AB-C', 'AB C', 'ABCDEFGHIJK', 'AB_', ' AB', 'AB ', 'ÄB', 'AB\n']) {
    it(`E6: rejects ${JSON.stringify(key)}`, () => expect(PROJECT_KEY_PATTERN.test(key)).toBe(false))
  }
})

describe('project constants', () => {
  it('match the spec', () => {
    expect(PROJECT_NAME_MAX).toBe(100)
    expect(PROJECT_DESCRIPTION_MAX).toBe(2000)
    expect(PROJECT_KEY_MAX).toBe(10)
    expect(PROJECT_KEY_MESSAGE).toBe('Key must be 2 to 10 letters or digits, starting with a letter')
    expect(DEFAULT_PROJECT_ICON).toBe('folder')
    expect(DEFAULT_PROJECT_COLOR).toBe('#4f46e5')
  })
})
