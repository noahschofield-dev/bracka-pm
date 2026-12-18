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
