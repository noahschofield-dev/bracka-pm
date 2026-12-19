// The mode helpers of shared/hierarchy.ts in all three modes (Phase 2 of "Flexible hierarchy").
import { describe, expect, it } from 'vitest'
import {
  brokenLinks,
  canHaveChild,
  childTypes,
  defaultChildType,
  depthLabelAt,
  depthLimitRefusal,
  fittingTypes,
  levelIndexByType,
  maxDepthOf,
  modeOf,
  parentLevelAllowed,
  parentRefusal,
  parentTypes,
  typesOnLevelAbove,
  typesOnLevelBelow,
  type Hierarchy,
  type HierarchyMode,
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
const levels: Hierarchy['levels'] = [
  { id: 'L0', name: 'Epic', position: 0, types: [type('epic', 'L0', 0)] },
  { id: 'L1', name: 'Standard', position: 1, types: [type('story', 'L1', 0), type('task', 'L1', 1, true)] },
  { id: 'L2', name: 'Empty', position: 2, types: [] },
  { id: 'L3', name: 'Sub', position: 3, types: [type('sub', 'L3', 0)] },
]
const withMode = (mode: HierarchyMode, extra: Partial<Hierarchy> = {}): Hierarchy => ({ levels, mode, ...extra })
const strict = withMode('strict')
const flexible = withMode('flexible')
const free = withMode('free', { maxDepth: 3, depthLabels: ['Plan', 'Review'] })
const names = (types: { id: string }[]) => types.map((t) => t.id)

describe('modeOf and maxDepthOf', () => {
  it('a missing mode means strict', () => {
    expect(modeOf({ levels })).toBe('strict')
    expect(modeOf(flexible)).toBe('flexible')
    expect(modeOf(free)).toBe('free')
  })

  it('maxDepthOf is null unless the scheme is free', () => {
    expect(maxDepthOf({ levels, maxDepth: 4 })).toBeNull()
    expect(maxDepthOf(withMode('flexible', { maxDepth: 4 }))).toBeNull()
    expect(maxDepthOf(free)).toBe(3)
    expect(maxDepthOf(withMode('free'))).toBeNull()
    expect(maxDepthOf(withMode('free', { maxDepth: null }))).toBeNull()
  })
})

describe('parentLevelAllowed', () => {
  it('strict: only the level directly above', () => {
    expect(parentLevelAllowed('strict', 2, 1)).toBe(true)
    expect(parentLevelAllowed('strict', 2, 0)).toBe(false)
    expect(parentLevelAllowed('strict', 2, 2)).toBe(false)
    expect(parentLevelAllowed('strict', 2, 3)).toBe(false)
  })

  it('flexible: any level above, never the same or a lower level', () => {
    expect(parentLevelAllowed('flexible', 2, 1)).toBe(true)
    expect(parentLevelAllowed('flexible', 3, 0)).toBe(true)
    expect(parentLevelAllowed('flexible', 2, 2)).toBe(false)
    expect(parentLevelAllowed('flexible', 1, 2)).toBe(false)
    expect(parentLevelAllowed('flexible', 0, 0)).toBe(false)
  })

  it('free: always', () => {
    expect(parentLevelAllowed('free', 0, 0)).toBe(true)
    expect(parentLevelAllowed('free', 0, 3)).toBe(true)
    expect(parentLevelAllowed('free', 3, 0)).toBe(true)
  })
})

describe('brokenLinks per mode', () => {
  const levelIndex = levelIndexByType(strict)
  const link = (childTypeId: string, parentTypeId: string): TypeLink => ({ childTypeId, parentTypeId, count: 1 })
  const links = [link('story', 'epic'), link('sub', 'epic'), link('task', 'story'), link('sub', 'sub')]

  it('defaults to strict', () => {
    expect(brokenLinks(links, levelIndex)).toEqual(brokenLinks(links, levelIndex, 'strict'))
  })

  it('strict breaks every link that is not exactly one level up', () => {
    expect(brokenLinks(links, levelIndex, 'strict')).toEqual([link('sub', 'epic'), link('task', 'story'), link('sub', 'sub')])
  })

  it('flexible breaks only links that are not above', () => {
    expect(brokenLinks(links, levelIndex, 'flexible')).toEqual([link('task', 'story'), link('sub', 'sub')])
  })

  it('free breaks nothing, not even an unknown type', () => {
    expect(brokenLinks(links, levelIndex, 'free')).toEqual([])
    expect(brokenLinks([link('ghost', 'epic')], levelIndex, 'free')).toEqual([])
  })

  it('an unknown type still counts as broken in strict and flexible', () => {
    for (const mode of ['strict', 'flexible'] as const) {
      expect(brokenLinks([link('ghost', 'epic')], levelIndex, mode)).toHaveLength(1)
      expect(brokenLinks([link('story', 'ghost')], levelIndex, mode)).toHaveLength(1)
    }
  })
})

describe('childTypes and parentTypes', () => {
  it('strict matches typesOnLevelBelow and typesOnLevelAbove', () => {
    for (const id of ['epic', 'story', 'task', 'sub']) {
      expect(childTypes(strict, id)).toEqual(typesOnLevelBelow(strict, id))
      expect(parentTypes(strict, id)).toEqual(typesOnLevelAbove(strict, id))
    }
  })

  it('a missing mode behaves like strict', () => {
    expect(names(childTypes({ levels }, 'story'))).toEqual([])
    expect(names(childTypes({ levels }, 'epic'))).toEqual(['story', 'task'])
  })

  it('flexible: every type on a level below, or above, in level and then type order', () => {
    expect(names(childTypes(flexible, 'epic'))).toEqual(['story', 'task', 'sub'])
    expect(names(childTypes(flexible, 'story'))).toEqual(['sub'])
    expect(names(childTypes(flexible, 'sub'))).toEqual([])
    expect(names(parentTypes(flexible, 'sub'))).toEqual(['epic', 'story', 'task'])
    expect(names(parentTypes(flexible, 'task'))).toEqual(['epic'])
    expect(names(parentTypes(flexible, 'epic'))).toEqual([])
  })

  it('free: every type, in level and then type order, including the type itself', () => {
    for (const id of ['epic', 'story', 'sub']) {
      expect(names(childTypes(free, id))).toEqual(['epic', 'story', 'task', 'sub'])
      expect(names(parentTypes(free, id))).toEqual(['epic', 'story', 'task', 'sub'])
    }
  })

  it('an unknown type has no child or parent types in any mode', () => {
    for (const h of [strict, flexible, free]) {
      expect(childTypes(h, 'ghost')).toEqual([])
      expect(parentTypes(h, 'ghost')).toEqual([])
    }
  })
})

describe('defaultChildType', () => {
  it('strict: the first type on the level below, null when it is empty or there is none', () => {
    expect(defaultChildType(strict, 'epic')?.id).toBe('story')
    expect(defaultChildType(strict, 'story')).toBeNull()
    expect(defaultChildType(strict, 'sub')).toBeNull()
  })

  it('flexible: the first type on the nearest level below that has types', () => {
    expect(defaultChildType(flexible, 'epic')?.id).toBe('story')
    expect(defaultChildType(flexible, 'story')?.id).toBe('sub')
    expect(defaultChildType(flexible, 'sub')).toBeNull()
  })

  it('free: the scheme default type, for any parent type', () => {
    for (const id of ['epic', 'story', 'sub']) expect(defaultChildType(free, id)?.id).toBe('task')
  })

  it('free without a default type -> null; an unknown type -> null in every mode', () => {
    const noDefault = withMode('free', { levels: [{ id: 'L', name: 'Only', position: 0, types: [type('a', 'L', 0)] }] })
    expect(defaultChildType(noDefault, 'a')).toBeNull()
    for (const h of [strict, flexible, free]) expect(defaultChildType(h, 'ghost')).toBeNull()
  })
})

describe('canHaveChild', () => {
  it('strict and flexible follow the child types, whatever the depth', () => {
    expect(canHaveChild(strict, 'epic', 0)).toBe(true)
    expect(canHaveChild(strict, 'story', 5)).toBe(false)
    expect(canHaveChild(flexible, 'story', 5)).toBe(true)
    expect(canHaveChild(flexible, 'sub', 0)).toBe(false)
    expect(canHaveChild(strict, 'ghost', 0)).toBe(false)
  })

  it('free without a limit: always, except for an unknown type', () => {
    const open = withMode('free')
    expect(canHaveChild(open, 'sub', 40)).toBe(true)
    expect(canHaveChild(open, 'ghost', 0)).toBe(false)
  })

  it('free with a limit: a child at depth + 1 must be within it', () => {
    const limited = withMode('free', { maxDepth: 3 })
    expect(canHaveChild(limited, 'task', 0)).toBe(true) // child on item level 2
    expect(canHaveChild(limited, 'task', 1)).toBe(true) // child on item level 3
    expect(canHaveChild(limited, 'task', 2)).toBe(false) // child would be on level 4
    expect(canHaveChild(withMode('free', { maxDepth: 1 }), 'task', 0)).toBe(false)
  })
})

describe('parentRefusal', () => {
  const parent = (typeId: string, key = 'ABC-1') => ({ key, typeId })

  it('returns null when the parent fits', () => {
    expect(parentRefusal(strict, 'story', parent('epic'))).toBeNull()
    expect(parentRefusal(flexible, 'sub', parent('epic'))).toBeNull()
    expect(parentRefusal(flexible, 'sub', parent('story'))).toBeNull()
    expect(parentRefusal(free, 'epic', parent('sub'))).toBeNull()
    expect(parentRefusal(free, 'story', parent('story'))).toBeNull()
  })

  it('the top-level message, in strict and flexible, and never in free', () => {
    const message = 'epic issues are on the top level ("Epic"), so they can\'t have a parent.'
    const named = { levels: [{ ...levels[0], types: [{ ...levels[0].types[0], name: 'epic' }] }, ...levels.slice(1)] }
    expect(parentRefusal({ ...named, mode: 'strict' }, 'epic', parent('story'))).toBe(message)
    expect(parentRefusal({ ...named, mode: 'flexible' }, 'epic', parent('story'))).toBe(message)
    expect(parentRefusal({ ...named, mode: 'free' }, 'epic', parent('story'))).toBeNull()
  })

  it('the strict level message is today\'s, word for word', () => {
    expect(parentRefusal(strict, 'sub', parent('epic', 'ABC-7'))).toBe(
      'ABC-7 is on the "Epic" level. A sub\'s parent must be on the "Empty" level.',
    )
  })

  it('the flexible message ends with "must be on a level above"', () => {
    expect(parentRefusal(flexible, 'task', parent('story', 'ABC-3'))).toBe(
      'ABC-3 is on the "Standard" level. A task\'s parent must be on a level above "Standard".',
    )
    expect(parentRefusal(flexible, 'story', parent('sub', 'ABC-4'))).toBe(
      'ABC-4 is on the "Sub" level. A story\'s parent must be on a level above "Standard".',
    )
  })

  it('an unknown parent type is "unknown" in strict and flexible', () => {
    expect(parentRefusal(strict, 'story', parent('ghost', 'ABC-9'))).toContain('ABC-9 is on the "unknown" level.')
    expect(parentRefusal(flexible, 'story', parent('ghost', 'ABC-9'))).toContain('ABC-9 is on the "unknown" level.')
  })

  it('an unknown child type -> null (the caller reports it)', () => {
    for (const h of [strict, flexible, free]) expect(parentRefusal(h, 'ghost', parent('epic'))).toBeNull()
  })
})

describe('depthLimitRefusal', () => {
  it('null without a limit, and for a tree that fits', () => {
    expect(depthLimitRefusal(strict, 99)).toBeNull()
    expect(depthLimitRefusal(withMode('flexible', { maxDepth: 2 }), 99)).toBeNull()
    expect(depthLimitRefusal(withMode('free'), 99)).toBeNull()
    expect(depthLimitRefusal(free, 3)).toBeNull()
    expect(depthLimitRefusal(free, 1)).toBeNull()
  })

  it('the exact message when the tree is too deep', () => {
    expect(depthLimitRefusal(free, 4)).toBe('That would make the tree 4 levels deep. This hierarchy allows at most 3.')
    expect(depthLimitRefusal(withMode('free', { maxDepth: 5 }), 6)).toBe('That would make the tree 6 levels deep. This hierarchy allows at most 5.')
  })
})

describe('depthLabelAt', () => {
  it('the label at that depth in a free scheme', () => {
    expect(depthLabelAt(free, 0)).toBe('Plan')
    expect(depthLabelAt(free, 1)).toBe('Review')
  })

  it('null past the last label, for a negative depth, and without labels', () => {
    expect(depthLabelAt(free, 2)).toBeNull()
    expect(depthLabelAt(free, -1)).toBeNull()
    expect(depthLabelAt(withMode('free'), 0)).toBeNull()
  })

  it('null unless the scheme is free, even when labels are present', () => {
    expect(depthLabelAt(withMode('strict', { depthLabels: ['A'] }), 0)).toBeNull()
    expect(depthLabelAt(withMode('flexible', { depthLabels: ['A'] }), 0)).toBeNull()
    expect(depthLabelAt({ levels, depthLabels: ['A'] }, 0)).toBeNull()
  })
})

describe('fittingTypes', () => {
  it('top level: every type fits when there are no children, in every mode', () => {
    for (const h of [strict, flexible, free]) {
      expect(names(fittingTypes(h, null, []))).toEqual(['epic', 'story', 'task', 'sub'])
    }
  })

  it('strict: under an epic only the level directly below; the next level is empty so nothing fits under a story', () => {
    expect(names(fittingTypes(strict, 'epic', []))).toEqual(['story', 'task'])
    expect(names(fittingTypes(strict, 'story', []))).toEqual([])
    expect(names(fittingTypes(strict, 'sub', []))).toEqual([])
  })

  it('flexible: under a parent any type on a lower level; the same or a higher level never', () => {
    expect(names(fittingTypes(flexible, 'epic', []))).toEqual(['story', 'task', 'sub'])
    expect(names(fittingTypes(flexible, 'story', []))).toEqual(['sub'])
    expect(names(fittingTypes(flexible, 'sub', []))).toEqual([])
  })

  it('free: every type fits under any parent', () => {
    expect(names(fittingTypes(free, 'sub', []))).toEqual(['epic', 'story', 'task', 'sub'])
    expect(names(fittingTypes(free, 'epic', ['sub', 'epic']))).toEqual(['epic', 'story', 'task', 'sub'])
  })

  it('children: only types whose level can still hold every child', () => {
    expect(names(fittingTypes(flexible, null, ['sub']))).toEqual(['epic', 'story', 'task'])
    expect(names(fittingTypes(flexible, 'epic', ['sub']))).toEqual(['story', 'task'])
    expect(names(fittingTypes(flexible, null, ['story']))).toEqual(['epic'])
    expect(names(fittingTypes(strict, null, ['story']))).toEqual(['epic'])
    expect(names(fittingTypes(strict, null, ['sub']))).toEqual([])
  })

  it('unknown types: an unknown parent or child fits nothing, except in free mode', () => {
    expect(fittingTypes(strict, 'nope', [])).toEqual([])
    expect(fittingTypes(flexible, 'nope', [])).toEqual([])
    expect(names(fittingTypes(strict, null, ['nope']))).toEqual([])
    expect(names(fittingTypes(flexible, null, ['nope']))).toEqual([])
    expect(names(fittingTypes(free, 'nope', ['nope']))).toEqual(['epic', 'story', 'task', 'sub'])
  })
})
