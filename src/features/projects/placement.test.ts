import { describe, expect, it } from 'vitest'
import { makeIssue } from '../../test/fixtures'
import { rankIn, sectionIdsByIssue } from './placement'

describe('rankIn', () => {
  const extra = makeIssue({
    rank: 'a1',
    extraProjects: [{ projectId: 'p-ops', sectionId: 's-ops-1', rank: 'z9' }],
  })

  it('E19: uses the home rank in the home project and the extra rank in another', () => {
    expect(rankIn(extra, 'p-brk')).toBe('a1')
    expect(rankIn(extra, 'p-ops')).toBe('z9')
  })

  it('falls back to the home rank for a project the issue is not in', () => {
    expect(rankIn(extra, 'p-other')).toBe('a1')
  })
})

describe('sectionIdsByIssue', () => {
  it('E32: a root item has its section in that project; its sub-items follow it', () => {
    const root = makeIssue({ id: 'r', sectionId: 's-brk-2' })
    const child = makeIssue({ id: 'c', parentId: 'r' })
    const grand = makeIssue({ id: 'g', parentId: 'c' })
    const map = sectionIdsByIssue([grand, child, root], 'p-brk')
    expect(map.get('r')).toBe('s-brk-2')
    expect(map.get('c')).toBe('s-brk-2')
    expect(map.get('g')).toBe('s-brk-2')
  })

  it('E32: an extra item uses its section in the open project, and so do its children', () => {
    const extra = makeIssue({
      id: 'x',
      sectionId: 's-brk-1',
      extraProjects: [{ projectId: 'p-ops', sectionId: 's-ops-1', rank: 'z1' }],
    })
    const child = makeIssue({ id: 'xc', parentId: 'x' })
    const inOps = sectionIdsByIssue([extra, child], 'p-ops')
    expect(inOps.get('x')).toBe('s-ops-1')
    expect(inOps.get('xc')).toBe('s-ops-1')
    expect(sectionIdsByIssue([extra, child], 'p-brk').get('xc')).toBe('s-brk-1')
  })

  it('maps an issue whose root item is not loaded to null', () => {
    const orphan = makeIssue({ id: 'o', parentId: 'missing' })
    expect(sectionIdsByIssue([orphan], 'p-brk').get('o')).toBeNull()
  })

  it('is safe against parent cycles in bad data', () => {
    const a = makeIssue({ id: 'a', parentId: 'b' })
    const b = makeIssue({ id: 'b', parentId: 'a' })
    const map = sectionIdsByIssue([a, b], 'p-brk')
    expect(map.get('a')).toBeNull()
    expect(map.get('b')).toBeNull()
  })
})
