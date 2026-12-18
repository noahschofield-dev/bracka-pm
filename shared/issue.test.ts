import { describe, expect, it } from 'vitest'
import { ISSUE_STATUSES, ISSUE_STATUS_LABELS, issueKey } from './issue.ts'

describe('issueKey', () => {
  it('formats the issue number with the BRK prefix', () => {
    expect(issueKey(1)).toBe('BRK-1')
    expect(issueKey(1042)).toBe('BRK-1042')
  })
})

describe('ISSUE_STATUS_LABELS', () => {
  it('has a label for every status', () => {
    for (const status of ISSUE_STATUSES) expect(ISSUE_STATUS_LABELS[status]).toBeTruthy()
  })
})
