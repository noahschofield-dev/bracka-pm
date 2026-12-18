import { describe, expect, it } from 'vitest'
import { otherProject, project } from '../../test/fixtures'
import { findProjectByKey, pickDefaultProject, projectPageOf } from './projectLookup'

const renamed = { ...project, key: 'NEW', previousKeys: ['BRK', 'OLD'] }
const archived = { ...otherProject, archivedAt: '2026-12-10T10:00:00.000Z' }

describe('findProjectByKey', () => {
  it('finds a current key in any letter case', () => {
    expect(findProjectByKey([renamed, otherProject], 'new')).toBe(renamed)
    expect(findProjectByKey([renamed, otherProject], 'OPS')).toBe(otherProject)
  })
  it('finds a former key', () => {
    expect(findProjectByKey([renamed, otherProject], 'brk')).toBe(renamed)
  })
  it('returns undefined for an unknown key', () => {
    expect(findProjectByKey([renamed], 'XYZ')).toBeUndefined()
  })
})

describe('pickDefaultProject', () => {
  it('E36: the last-used active project', () => {
    expect(pickDefaultProject([project, otherProject], 'p-ops')).toBe(otherProject)
  })
  it('E36: an archived last-used project falls back to the first active one', () => {
    expect(pickDefaultProject([project, archived], 'p-ops')).toBe(project)
  })
  it('E36: a last-used project that is gone falls back to the first active one', () => {
    expect(pickDefaultProject([project, otherProject], 'p-gone')).toBe(project)
    expect(pickDefaultProject([project, otherProject], null)).toBe(project)
  })
  it('E36: no active project gives null', () => {
    expect(pickDefaultProject([archived], 'p-ops')).toBeNull()
    expect(pickDefaultProject([], null)).toBeNull()
  })
})

describe('projectPageOf', () => {
  it('reads the page after the project key', () => {
    expect(projectPageOf('/p/BRK/board')).toBe('board')
    expect(projectPageOf('/p/BRK/list')).toBe('list')
    expect(projectPageOf('/p/BRK/list/')).toBe('list')
  })
  it('returns null elsewhere', () => {
    expect(projectPageOf('/projects')).toBeNull()
    expect(projectPageOf('/p/BRK')).toBeNull()
    expect(projectPageOf('/p/BRK/boardx')).toBeNull()
  })
})
