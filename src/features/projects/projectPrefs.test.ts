import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readLastProjectId, writeLastProjectId } from './projectPrefs'

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

describe('projectPrefs', () => {
  it('reads null when nothing is saved', () => {
    expect(readLastProjectId('u1')).toBeNull()
  })

  it('stores the project id per user under bracka.project.last.<userId>', () => {
    writeLastProjectId('u1', 'p-ops')
    expect(localStorage.getItem('bracka.project.last.u1')).toBe('p-ops')
    expect(readLastProjectId('u1')).toBe('p-ops')
    expect(readLastProjectId('u2')).toBeNull()
  })

  it('reads an empty value as null', () => {
    localStorage.setItem('bracka.project.last.u1', '')
    expect(readLastProjectId('u1')).toBeNull()
  })

  it('E39: storage that throws does not break reading or writing', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied')
    })
    expect(readLastProjectId('u1')).toBeNull()
    expect(() => writeLastProjectId('u1', 'p-ops')).not.toThrow()
  })
})
