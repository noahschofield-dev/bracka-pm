import { describe, expect, it } from 'vitest'
import type { HierarchyScheme, TypeUsage } from '../../../shared/hierarchy.ts'
import { makeIssue, otherScheme, scheme } from '../../test/fixtures'
import { listedSchemes, schemeById, schemeOfType, suggestTypeMap } from './schemes'

const both = [scheme, otherScheme]

describe('schemeById and schemeOfType', () => {
  it('find a scheme by id, or by one of its type ids', () => {
    expect(schemeById(both, 'sch-2')).toBe(otherScheme)
    expect(schemeOfType(both, 't-story')).toBe(scheme)
    expect(schemeOfType(both, 't2-phase')).toBe(otherScheme)
  })

  it('return null for unknown ids, empty ids and unloaded schemes', () => {
    expect(schemeById(both, 'nope')).toBeNull()
    expect(schemeById(both, null)).toBeNull()
    expect(schemeById(both, undefined)).toBeNull()
    expect(schemeById(null, 'sch-1')).toBeNull()
    expect(schemeOfType(both, 'nope')).toBeNull()
    expect(schemeOfType(null, 't-story')).toBeNull()
  })
})

describe('listedSchemes', () => {
  it('E33: the project\'s scheme first, then other schemes used by the listed issues, each once', () => {
    const issues = [makeIssue({ typeId: 't2-phase' }), makeIssue({ typeId: 't-task' }), makeIssue({ typeId: 't2-task' })]
    expect(listedSchemes(both, issues, 'sch-1')?.map((s) => s.id)).toEqual(['sch-1', 'sch-2'])
    expect(listedSchemes(both, issues, 'sch-2')?.map((s) => s.id)).toEqual(['sch-2', 'sch-1'])
  })

  it('does not list a scheme no issue uses, and ignores unknown type ids', () => {
    expect(listedSchemes(both, [makeIssue({ typeId: 't-task' }), makeIssue({ typeId: 'ghost' })], 'sch-1')?.map((s) => s.id)).toEqual(['sch-1'])
  })

  it('still lists the schemes of the issues when the project scheme is unknown', () => {
    expect(listedSchemes(both, [makeIssue({ typeId: 't2-phase' })], 'missing')?.map((s) => s.id)).toEqual(['sch-2'])
  })

  it('is null while the schemes are not loaded', () => {
    expect(listedSchemes(null, [], 'sch-1')).toBeNull()
  })
})

describe('suggestTypeMap', () => {
  const used: TypeUsage[] = [
    { typeId: 't-epic', name: 'Epic', count: 1 },
    { typeId: 't-task', name: 'Task', count: 4 },
    { typeId: 't-story', name: 'Story', count: 2 },
  ]

  it('E37: preselects only same-named types, case-insensitively', () => {
    const target: HierarchyScheme = {
      ...otherScheme,
      levels: [{ ...otherScheme.levels[1], types: [{ ...otherScheme.levels[1].types[0], id: 'x-task', name: 'TASK' }] }],
    }
    expect(suggestTypeMap(used, target)).toEqual({ 't-task': 'x-task' })
  })

  it('leaves everything out when no name matches, and handles an empty usage', () => {
    expect(suggestTypeMap(used, { levels: [] })).toEqual({})
    expect(suggestTypeMap([], scheme)).toEqual({})
  })

  it('maps to itself when the target is the same scheme', () => {
    expect(suggestTypeMap(used, scheme)).toEqual({ 't-epic': 't-epic', 't-task': 't-task', 't-story': 't-story' })
  })
})
