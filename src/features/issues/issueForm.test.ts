import { describe, expect, it } from 'vitest'
import { hierarchy, makeIssue } from '../../test/fixtures'
import {
  ancestorsOf,
  childrenOf,
  dateOrderError,
  filterParentOptions,
  isBlankHtml,
  parentOptions,
  parseEstimate,
  type ParentOption,
} from './issueForm'

describe('parentOptions', () => {
  const epicA = makeIssue({ id: 'ea', number: 1, typeId: 't-epic' })
  const epicB = makeIssue({ id: 'eb', number: 7, typeId: 't-epic' })
  const story = makeIssue({ id: 's', number: 3, typeId: 't-story' })
  it('lists issues on the level above, newest first', () => {
    expect(parentOptions([epicA, story, epicB], hierarchy, 't-story', 'p-brk').map((o) => o.id)).toEqual(['eb', 'ea'])
  })
  it('lists the Standard level for a Sub-task', () => {
    expect(parentOptions([epicA, story], hierarchy, 't-sub', 'p-brk').map((o) => o.id)).toEqual(['s'])
  })
  it('is empty for a top-level type', () => {
    expect(parentOptions([epicA, story], hierarchy, 't-epic', 'p-brk')).toEqual([])
  })
})

describe('filterParentOptions', () => {
  const opt = (number: number, title: string): ParentOption => ({
    id: `o${number}`,
    key: `BRK-${number}`,
    number,
    title,
    typeName: 'Epic',
    typeIcon: 'flag',
    typeColor: '#000',
  })
  const options = [opt(12, 'Payments'), opt(2, 'Login flow'), opt(120, 'Search')]
  it('matches the key', () => expect(filterParentOptions(options, 'BRK-12').map((o) => o.number)).toEqual([120, 12]))
  it('matches the bare number', () => expect(filterParentOptions(options, '12').map((o) => o.number)).toEqual([120, 12]))
  it('matches the title case-insensitively', () => expect(filterParentOptions(options, 'LOGIN').map((o) => o.number)).toEqual([2]))
  it('sorts newest first and caps at 50', () => {
    const many = Array.from({ length: 80 }, (_, n) => opt(n + 1, `T${n}`))
    const out = filterParentOptions(many, '')
    expect(out).toHaveLength(50)
    expect(out[0].number).toBe(80)
  })
})

describe('parseEstimate', () => {
  it('empty means none', () => expect(parseEstimate('  ')).toEqual({ value: null }))
  it.each([
    ['0', 0],
    ['9999', 9999],
    [' 5 ', 5],
  ])('accepts %j', (raw, value) => expect(parseEstimate(raw)).toEqual({ value }))
  it.each(['-1', '1.5', '10000', 'abc', '1e3'])('rejects %j', (raw) =>
    expect(parseEstimate(raw)).toEqual({ error: 'Estimate must be a whole number from 0 to 9999' }),
  )
})

describe('dateOrderError', () => {
  it('flags due before start', () =>
    expect(dateOrderError('2026-02-01', '2026-01-01')).toBe("Due date can't be before the start date."))
  it('allows equal, missing and ordered dates', () => {
    expect(dateOrderError('2026-02-01', '2026-02-01')).toBeNull()
    expect(dateOrderError(null, '2026-01-01')).toBeNull()
    expect(dateOrderError('2026-01-01', null)).toBeNull()
    expect(dateOrderError('2026-01-01', '2026-02-01')).toBeNull()
  })
})

describe('ancestorsOf and childrenOf', () => {
  const root = makeIssue({ id: 'r' })
  const mid = makeIssue({ id: 'm', parentId: 'r' })
  const leaf = makeIssue({ id: 'l', parentId: 'm' })
  it('walks root first, excluding the issue', () => {
    expect(ancestorsOf([leaf, mid, root], 'l').map((i) => i.id)).toEqual(['r', 'm'])
  })
  it('is empty for a root and for an unknown id', () => {
    expect(ancestorsOf([root], 'r')).toEqual([])
    expect(ancestorsOf([root], 'nope')).toEqual([])
  })
  it('is cycle-safe', () => {
    const a = makeIssue({ id: 'a', parentId: 'b' })
    const b = makeIssue({ id: 'b', parentId: 'a' })
    expect(ancestorsOf([a, b], 'a').map((i) => i.id)).toEqual(['b'])
  })
  it('childrenOf sorts by rank', () => {
    const c1 = makeIssue({ id: 'c1', parentId: 'p', rank: 'b' })
    const c2 = makeIssue({ id: 'c2', parentId: 'p', rank: 'a' })
    const other = makeIssue({ id: 'x', parentId: 'q', rank: 'a' })
    expect(childrenOf([c1, c2, other], 'p').map((i) => i.id)).toEqual(['c2', 'c1'])
  })
})

describe('isBlankHtml', () => {
  it.each(['', '<p><br></p>', '<p>&nbsp;</p>', '  '])('%j is blank', (h) => expect(isBlankHtml(h)).toBe(true))
  it.each(['<p>x</p>', '<hr>'])('%j is not blank', (h) => expect(isBlankHtml(h)).toBe(false))
})

describe('parentOptions: other projects\' items', () => {
  it('E39: only issues whose home is the project are offered', () => {
    const own = makeIssue({ id: 'own', typeId: 't-epic', number: 1 })
    const foreign = makeIssue({ id: 'foreign', typeId: 't-epic', number: 2, projectId: 'p-ops', key: 'OPS-2' })
    expect(parentOptions([own, foreign], hierarchy, 't-story', 'p-brk').map((o) => o.id)).toEqual(['own'])
    expect(parentOptions([own, foreign], hierarchy, 't-story', 'p-ops').map((o) => o.id)).toEqual(['foreign'])
  })
})
