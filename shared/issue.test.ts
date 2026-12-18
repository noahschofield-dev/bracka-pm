import { describe, expect, it } from 'vitest'
import { ISSUE_PRIORITIES, ISSUE_PRIORITY_LABELS, ISSUE_STATUSES, ISSUE_STATUS_LABELS, issueKey } from './issue.ts'

describe('issueKey', () => {
  it('joins the project key and the issue number', () => {
    expect(issueKey('BRK', 1)).toBe('BRK-1')
    expect(issueKey('OPS', 1042)).toBe('OPS-1042')
  })
})

describe('ISSUE_STATUS_LABELS', () => {
  it('has a label for every status', () => {
    for (const status of ISSUE_STATUSES) expect(ISSUE_STATUS_LABELS[status]).toBeTruthy()
  })
})

describe('ISSUE_PRIORITY_LABELS', () => {
  it('has a label for every priority', () => {
    for (const p of ISSUE_PRIORITIES) expect(ISSUE_PRIORITY_LABELS[p]).toBeTruthy()
  })
})
