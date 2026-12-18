import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readExpanded, writeExpanded } from './listPrefs'

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

describe('expansion per project (E39)', () => {
  it('is saved under bracka.list.expanded.<userId>.<projectId>', () => {
    writeExpanded('u1', 'p1', new Set(['a']))
    expect(JSON.parse(localStorage.getItem('bracka.list.expanded.u1.p1')!)).toEqual(['a'])
  })

  it('opening one project does not erase another\'s expansion', () => {
    writeExpanded('u1', 'p1', new Set(['a', 'b']))
    writeExpanded('u1', 'p2', new Set(['c']))
    expect(readExpanded('u1', 'p1')).toEqual(new Set(['a', 'b']))
    expect(readExpanded('u1', 'p2')).toEqual(new Set(['c']))
  })

  it('reads the old per-user key once as a starting point and leaves it in place', () => {
    localStorage.setItem('bracka.list.expanded.u1', JSON.stringify(['old']))
    expect(readExpanded('u1', 'p1')).toEqual(new Set(['old']))
    expect(localStorage.getItem('bracka.list.expanded.u1')).toBe(JSON.stringify(['old']))
  })

  it('prefers the project key over the old key once it exists, even when it is empty', () => {
    localStorage.setItem('bracka.list.expanded.u1', JSON.stringify(['old']))
    writeExpanded('u1', 'p1', new Set())
    expect(readExpanded('u1', 'p1')).toEqual(new Set())
  })

  it('does not mix up users', () => {
    localStorage.setItem('bracka.list.expanded.u1', JSON.stringify(['old']))
    expect(readExpanded('u2', 'p1')).toEqual(new Set())
  })

  it('corrupt data in the project key reads as nothing expanded', () => {
    localStorage.setItem('bracka.list.expanded.u1.p1', '{not json')
    expect(readExpanded('u1', 'p1')).toEqual(new Set())
    localStorage.setItem('bracka.list.expanded.u1.p1', JSON.stringify([1, 2]))
    expect(readExpanded('u1', 'p1')).toEqual(new Set())
  })

  it('storage that throws does not break reading or writing', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied')
    })
    expect(readExpanded('u1', 'p1')).toEqual(new Set())
    expect(() => writeExpanded('u1', 'p1', new Set(['a']))).not.toThrow()
  })
})
