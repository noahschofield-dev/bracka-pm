import { beforeEach, describe, expect, it } from 'vitest'
import { readGroupBy, writeGroupBy } from './boardPrefs'

beforeEach(() => localStorage.clear())

describe('boardPrefs', () => {
  it('E55: defaults to none', () => expect(readGroupBy()).toBe('none'))

  it('E55: survives a reload through localStorage', () => {
    writeGroupBy('assignee')
    expect(localStorage.getItem('bracka.board.groupBy')).toBe('assignee')
    expect(readGroupBy()).toBe('assignee')
  })

  it.each(['none', 'status', '', 'ASSIGNEE', 'true'])('E55: stored %j means off', (v) => {
    localStorage.setItem('bracka.board.groupBy', v)
    expect(readGroupBy()).toBe('none')
  })

  it('E55: turning it off clears the preference', () => {
    writeGroupBy('assignee')
    writeGroupBy('none')
    expect(readGroupBy()).toBe('none')
  })
})

describe('boardPrefs: section grouping', () => {
  it('E33: section survives a reload through localStorage under the same key', () => {
    writeGroupBy('section')
    expect(localStorage.getItem('bracka.board.groupBy')).toBe('section')
    expect(readGroupBy()).toBe('section')
  })

  it('E33: switching none, assignee, section, none always stores one value', () => {
    for (const next of ['assignee', 'section', 'none'] as const) {
      writeGroupBy(next)
      expect(readGroupBy()).toBe(next)
    }
    expect(localStorage.getItem('bracka.board.groupBy')).toBeNull()
  })
})
