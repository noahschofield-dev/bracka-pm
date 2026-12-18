import { describe, expect, it } from 'vitest'
import {
  brokenLinks,
  defaultType,
  findType,
  ISSUE_TYPE_COLORS,
  ISSUE_TYPE_ICON_LABELS,
  ISSUE_TYPE_ICONS,
  isParentLevel,
  levelIndexByType,
  typesOnLevelAbove,
  typesOnLevelBelow,
  type Hierarchy,
  type TypeLink,
} from './hierarchy.ts'

const type = (id: string, levelId: string, position: number, isDefault = false) => ({
  id,
  levelId,
  name: id,
  icon: 'flag' as const,
  color: '#2563eb',
  position,
  isDefault,
  issueCount: 0,
})
const h: Hierarchy = {
  levels: [
    { id: 'L0', name: 'Epic', position: 0, types: [type('epic', 'L0', 0)] },
    { id: 'L1', name: 'Standard', position: 1, types: [type('story', 'L1', 0), type('task', 'L1', 1, true)] },
    { id: 'L2', name: 'Sub', position: 2, types: [type('sub', 'L2', 0)] },
    { id: 'L3', name: 'Empty', position: 3, types: [] },
  ],
}

describe('hierarchy helpers', () => {
  it('levelIndexByType maps type ids to level indexes', () => {
    expect(Object.fromEntries(levelIndexByType(h))).toEqual({ epic: 0, story: 1, task: 1, sub: 2 })
  })

  it('findType and defaultType', () => {
    expect(findType(h, 'sub')).toMatchObject({ levelIndex: 2 })
    expect(findType(h, 'nope')).toBeNull()
    expect(defaultType(h)?.id).toBe('task')
    expect(defaultType({ levels: [] })).toBeNull()
  })

  it('isParentLevel is true only when the parent is exactly one above', () => {
    expect(isParentLevel(1, 0)).toBe(true)
    expect(isParentLevel(1, 1)).toBe(false)
    expect(isParentLevel(1, 2)).toBe(false)
    expect(isParentLevel(0, -1)).toBe(true) // callers never pass -1; documents the formula
  })

  it('brokenLinks: level reorder, insert between, type move', () => {
    const links: TypeLink[] = [
      { childTypeId: 'story', parentTypeId: 'epic', count: 2 },
      { childTypeId: 'sub', parentTypeId: 'story', count: 1 },
    ]
    expect(brokenLinks(links, levelIndexByType(h))).toEqual([])
    // swap Epic and Standard
    const swapped: Hierarchy = { levels: [h.levels[1], h.levels[0], h.levels[2], h.levels[3]] }
    expect(brokenLinks(links, levelIndexByType(swapped))).toEqual(links)
    // insert a level between Epic and Standard
    const inserted: Hierarchy = {
      levels: [h.levels[0], { id: 'X', name: 'X', position: 1, types: [] }, h.levels[1], h.levels[2]],
    }
    expect(brokenLinks(links, levelIndexByType(inserted))).toEqual([links[0]])
    // move 'story' to the Sub level
    const moved = levelIndexByType(h)
    moved.set('story', 2)
    expect(brokenLinks(links, moved)).toEqual(links)
    // unknown type counts as broken
    expect(brokenLinks([{ childTypeId: 'ghost', parentTypeId: 'epic', count: 1 }], levelIndexByType(h))).toHaveLength(1)
  })

  it('typesOnLevelBelow handles bottom level, empty level below and unknown type', () => {
    expect(typesOnLevelBelow(h, 'epic').map((t) => t.id)).toEqual(['story', 'task'])
    expect(typesOnLevelBelow(h, 'sub')).toEqual([]) // level below is empty
    const bottom: Hierarchy = { levels: h.levels.slice(0, 3) }
    expect(typesOnLevelBelow(bottom, 'sub')).toEqual([]) // no level below
    expect(typesOnLevelBelow(h, 'nope')).toEqual([])
  })

  it('constants: every icon has a label, colors are lowercase hex', () => {
    for (const icon of ISSUE_TYPE_ICONS) expect(ISSUE_TYPE_ICON_LABELS[icon]).toBeTruthy()
    expect(Object.keys(ISSUE_TYPE_ICON_LABELS).sort()).toEqual([...ISSUE_TYPE_ICONS].sort())
    for (const c of ISSUE_TYPE_COLORS) expect(c.value).toMatch(/^#[0-9a-f]{6}$/)
    expect(ISSUE_TYPE_COLORS).toHaveLength(11)
  })
})

describe('typesOnLevelAbove', () => {
  it('returns [] for a top-level type', () => expect(typesOnLevelAbove(h, 'epic')).toEqual([]))
  it('returns the level above for a middle level', () =>
    expect(typesOnLevelAbove(h, 'story').map((t) => t.id)).toEqual(['epic']))
  it('returns the level above for the bottom level', () =>
    expect(typesOnLevelAbove(h, 'sub').map((t) => t.id)).toEqual(['story', 'task']))
  it('returns [] for an unknown type', () => expect(typesOnLevelAbove(h, 'nope')).toEqual([]))
})
