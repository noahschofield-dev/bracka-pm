import { describe, expect, it } from 'vitest'
import type { StatusCategory } from './workflow.ts'
import { computeRollups } from './rollup.ts'

const i = (id: string, parentId: string | null, statusCategory: StatusCategory = 'todo', estimate: number | null = null) => ({
  id, parentId, statusCategory, estimate,
})

describe('E30: computeRollups', () => {
  const fixture = [
    i('epic', null, 'todo', 100),
    i('A', 'epic', 'todo', 3),
    i('B', 'epic'),
    i('A1', 'A', 'done', 2),
    i('A2', 'A', 'todo', null),
  ]

  it('counts all depths, sums estimates, excludes the issue itself', () => {
    const r = computeRollups(fixture)
    expect(r.get('epic')).toEqual({ done: 1, total: 4, estimate: 5 })
    expect(r.get('A')).toEqual({ done: 1, total: 2, estimate: 2 })
  })

  it('leaves are absent', () => {
    const r = computeRollups(fixture)
    expect(r.has('B')).toBe(false)
    expect(r.has('A1')).toBe(false)
  })

  it('estimate is null when no descendant has one', () => {
    expect(computeRollups([i('p', null, 'todo', 7), i('c', 'p')]).get('p')).toEqual({ done: 0, total: 1, estimate: null })
  })

  it('does not hang on a cycle', () => {
    const r = computeRollups([i('x', 'y'), i('y', 'x')])
    expect(r.get('x')?.total).toBeGreaterThanOrEqual(1)
  })
})
