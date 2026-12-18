import { afterEach, describe, expect, it, vi } from 'vitest'
import { moveColumn, normalizeColumnState, setColumnVisible } from './listColumns'
import { readColumnState, readExpanded, writeColumnState, writeExpanded } from './listPrefs'

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('readExpanded / writeExpanded', () => {
  it('E77: reads a stored array', () => {
    localStorage.setItem('bracka.list.expanded.u1', '["a","b"]')
    expect(readExpanded('u1', 'p1')).toEqual(new Set(['a', 'b']))
  })

  it('E77: invalid JSON, a non-array, non-strings, or 10,001 entries read as empty', () => {
    const key = 'bracka.list.expanded.u1'
    for (const raw of ['{oops', '{"a":1}', '"x"', '[1,2]', JSON.stringify(Array.from({ length: 10_001 }, (_, i) => `i${i}`))]) {
      localStorage.setItem(key, raw)
      expect(readExpanded('u1', 'p1')).toEqual(new Set())
    }
    localStorage.setItem(key, JSON.stringify(Array.from({ length: 10_000 }, (_, i) => `i${i}`)))
    expect(readExpanded('u1', 'p1').size).toBe(10_000)
  })

  it('E77: round trip, and nothing stored reads as empty', () => {
    expect(readExpanded('u1', 'p1')).toEqual(new Set())
    writeExpanded('u1', 'p1', new Set(['x', 'y']))
    expect(readExpanded('u1', 'p1')).toEqual(new Set(['x', 'y']))
  })

  it('E77: when localStorage throws, reads are empty and writes do not throw', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied')
    })
    expect(readExpanded('u1', 'p1')).toEqual(new Set())
    expect(() => writeExpanded('u1', 'p1', new Set(['a']))).not.toThrow()
    expect(readColumnState('u1')).toEqual(normalizeColumnState({}))
    expect(() => writeColumnState('u1', normalizeColumnState({}))).not.toThrow()
  })

  it('E78: keys include the user id', () => {
    writeExpanded('A', 'p1', new Set(['a']))
    expect(readExpanded('B', 'p1')).toEqual(new Set())
    expect(localStorage.getItem('bracka.list.expanded.A.p1')).not.toBeNull()
  })
})

describe('readColumnState / writeColumnState', () => {
  it('E78: user A columns are not used for user B', () => {
    const custom = setColumnVisible(moveColumn(normalizeColumnState({}), 'type', 1), 'dueDate', false)
    writeColumnState('A', custom)
    expect(readColumnState('A')).toEqual(custom)
    expect(readColumnState('B')).toEqual(normalizeColumnState({}))
    expect(localStorage.getItem('bracka.list.columns.A')).not.toBeNull()
  })

  it('stored garbage reads as the defaults', () => {
    localStorage.setItem('bracka.list.columns.A', 'not json')
    expect(readColumnState('A')).toEqual(normalizeColumnState({}))
  })
})
