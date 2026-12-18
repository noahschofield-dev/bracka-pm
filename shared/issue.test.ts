import { describe, expect, it } from 'vitest'
import { ISSUE_PRIORITIES, ISSUE_PRIORITY_LABELS, ISSUE_STATUSES, ISSUE_STATUS_LABELS, issueKey, placementIn } from './issue.ts'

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

describe('placementIn', () => {
  const base = {
    projectId: 'p-home',
    sectionId: 's-home' as string | null,
    rank: 'a1',
    extraProjects: [{ projectId: 'p-other', sectionId: 's-other', rank: 'b2' }],
  }

  it('gives the home section and rank in the home project', () => {
    expect(placementIn(base, 'p-home')).toEqual({ sectionId: 's-home', rank: 'a1' })
  })

  it('gives the matching extra placement in another project', () => {
    expect(placementIn(base, 'p-other')).toEqual({ sectionId: 's-other', rank: 'b2' })
  })

  it('gives null for a project the issue is not in', () => {
    expect(placementIn(base, 'p-none')).toBeNull()
  })

  it('keeps a null home section (an issue with a parent)', () => {
    expect(placementIn({ ...base, sectionId: null, extraProjects: [] }, 'p-home')).toEqual({ sectionId: null, rank: 'a1' })
  })
})
