import { describe, expect, it } from 'vitest'
import { makeIssue } from '../../test/fixtures'
import { issueDepths, subtreeOf } from './issueDepth'

const mk = (id: string, parentId: string | null = null) => makeIssue({ id, parentId })

describe('issueDepths', () => {
  it('depth 0 for an issue without a parent, 1 for its children, and so on', () => {
    const issues = [mk('c', 'b'), mk('a'), mk('b', 'a'), mk('d', 'c'), mk('x')]
    const depths = issueDepths(issues)
    expect(Object.fromEntries(depths)).toEqual({ a: 0, b: 1, c: 2, d: 3, x: 0 })
  })

  it('an issue whose parent is not loaded counts as depth 0', () => {
    const depths = issueDepths([mk('child', 'missing'), mk('grand', 'child')])
    expect(depths.get('child')).toBe(0)
    expect(depths.get('grand')).toBe(1)
  })

  it('an empty list gives an empty map', () => {
    expect(issueDepths([]).size).toBe(0)
  })

  it('E40: a parent cycle in bad data terminates and gives every issue a depth', () => {
    const issues = [mk('a', 'c'), mk('b', 'a'), mk('c', 'b'), mk('self', 'self'), mk('tail', 'a')]
    const depths = issueDepths(issues)
    expect(depths.size).toBe(5)
    for (const issue of issues) expect(Number.isInteger(depths.get(issue.id))).toBe(true)
  })

  it('handles a deep chain without a stack overflow', () => {
    const issues = Array.from({ length: 5000 }, (_, i) => mk(`n${i}`, i === 0 ? null : `n${i - 1}`))
    expect(issueDepths(issues).get('n4999')).toBe(4999)
  })
})

describe('subtreeOf', () => {
  it('an issue without children spans one level', () => {
    const { ids, levels } = subtreeOf([mk('a'), mk('b')], 'a')
    expect([...ids]).toEqual(['a'])
    expect(levels).toBe(1)
  })

  it('the issue and every descendant, and how many levels they span', () => {
    const issues = [mk('a'), mk('b', 'a'), mk('c', 'a'), mk('d', 'b'), mk('e', 'd'), mk('other'), mk('o2', 'other')]
    const { ids, levels } = subtreeOf(issues, 'a')
    expect([...ids].sort()).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(levels).toBe(4)
    expect(subtreeOf(issues, 'b').levels).toBe(3)
  })

  it('an unknown id still returns that id and one level', () => {
    const { ids, levels } = subtreeOf([mk('a')], 'ghost')
    expect([...ids]).toEqual(['ghost'])
    expect(levels).toBe(1)
  })

  it('E40: a parent cycle terminates', () => {
    const issues = [mk('a', 'c'), mk('b', 'a'), mk('c', 'b')]
    const { ids, levels } = subtreeOf(issues, 'a')
    expect([...ids].sort()).toEqual(['a', 'b', 'c'])
    expect(levels).toBeGreaterThanOrEqual(1)
    expect(levels).toBeLessThanOrEqual(3)
  })
})
