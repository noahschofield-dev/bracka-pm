import { describe, expect, it } from 'vitest'
import { issueKey, parseIssueKey } from './issue.ts'

describe('parseIssueKey', () => {
  it('parses a key in any letter case and upper-cases the project key', () => {
    expect(parseIssueKey('BRK-12')).toEqual({ projectKey: 'BRK', number: 12 })
    expect(parseIssueKey('brk-12')).toEqual({ projectKey: 'BRK', number: 12 })
    expect(parseIssueKey('Ops1-3')).toEqual({ projectKey: 'OPS1', number: 3 })
  })

  it('trims surrounding spaces', () => {
    expect(parseIssueKey('  BRK-5 ')).toEqual({ projectKey: 'BRK', number: 5 })
  })

  it('accepts the largest number and a 10-character project key', () => {
    expect(parseIssueKey('BRK-2147483647')).toEqual({ projectKey: 'BRK', number: 2147483647 })
    expect(parseIssueKey('ABCDEFGHIJ-1')).toEqual({ projectKey: 'ABCDEFGHIJ', number: 1 })
  })

  for (const text of [
    '',
    'BRK',
    'BRK-',
    'BRK-0',
    'BRK-01',
    'BRK-99999999999',
    'BRK-2147483648',
    'BRK--1',
    'BRK-1.5',
    'BRK-1x',
    'BRK 1',
    '-5',
    'B-1',
    '1AB-1',
    'AB_C-1',
    'ABCDEFGHIJK-1',
    'BRK-1-2',
  ]) {
    it(`E21: rejects ${JSON.stringify(text)}`, () => {
      expect(parseIssueKey(text)).toBeNull()
    })
  }

  it('round-trips with issueKey', () => {
    expect(parseIssueKey(issueKey('OPS', 42))).toEqual({ projectKey: 'OPS', number: 42 })
  })
})
