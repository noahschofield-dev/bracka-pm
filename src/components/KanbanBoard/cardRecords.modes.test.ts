// E33, E34 and E40: depth labels on board cards.
import { describe, expect, it } from 'vitest'
import type { Hierarchy } from '../../../shared/hierarchy.ts'
import { flexibleScheme, freeScheme, makeIssue, project, scheme, workflow } from '../../test/fixtures'
import { buildCardRecords } from './cardRecords'

const IN_BRK = { projectId: project.id, sections: project.sections, workflow, workflows: [workflow] }
const TODAY = '2026-12-18'
const labelled: Hierarchy = { ...freeScheme, depthLabels: ['Plan', 'Review'] }

describe('E33: depth labels on cards', () => {
  it('each depth gets its label; beyond the last label there is none', () => {
    const a = makeIssue({ id: 'a', typeId: 't3-task' })
    const b = makeIssue({ id: 'b', typeId: 't3-milestone', parentId: 'a' })
    const c = makeIssue({ id: 'c', typeId: 't3-approval', parentId: 'b' })
    const records = buildCardRecords([a, b, c], [labelled], [], TODAY, IN_BRK)
    expect(records.map((r) => r.depthLabel)).toEqual(['Plan', 'Review', null])
  })

  it('a free scheme without labels, and strict or flexible schemes, have no label', () => {
    const records = buildCardRecords(
      [makeIssue({ typeId: 't3-task' }), makeIssue({ typeId: 't-epic' }), makeIssue({ typeId: 't4-epic' })],
      [freeScheme, scheme, flexibleScheme],
      [],
      TODAY,
      IN_BRK,
    )
    expect(records.map((r) => r.depthLabel)).toEqual([null, null, null])
  })

  it('labels left on a scheme that is not free are ignored', () => {
    const stale: Hierarchy = { ...flexibleScheme, depthLabels: ['Plan'] }
    const [rec] = buildCardRecords([makeIssue({ typeId: 't4-epic' })], [stale], [], TODAY, IN_BRK)
    expect(rec.depthLabel).toBeNull()
  })

  it('schemes that could not be loaded give no label and no type info', () => {
    const [rec] = buildCardRecords([makeIssue({ typeId: 't3-task' })], null, [], TODAY, IN_BRK)
    expect(rec).toMatchObject({ depthLabel: null, typeName: null })
  })
})

describe('E34: an item follows its home scheme', () => {
  it('labels come from the scheme of the card\'s own type, not the open project\'s', () => {
    const freeItem = makeIssue({ id: 'f', typeId: 't3-task', projectId: 'p-ops' })
    const strictItem = makeIssue({ id: 's', typeId: 't-epic' })
    const records = buildCardRecords([freeItem, strictItem], [scheme, labelled], [], TODAY, IN_BRK)
    expect(records.find((r) => r.id === 'f')!.depthLabel).toBe('Plan')
    expect(records.find((r) => r.id === 's')!.depthLabel).toBeNull()
  })

  it('two free schemes with different labels each keep their own', () => {
    const other: Hierarchy = {
      ...labelled,
      levels: labelled.levels.map((l) => ({ ...l, types: l.types.map((t) => ({ ...t, id: `x-${t.id}` })) })),
      depthLabels: ['Phase'],
    }
    const a = makeIssue({ id: 'a', typeId: 't3-task' })
    const b = makeIssue({ id: 'b', typeId: 'x-t3-task' })
    const records = buildCardRecords([a, b], [labelled, other], [], TODAY, IN_BRK)
    expect(records.map((r) => r.depthLabel)).toEqual(['Plan', 'Phase'])
  })
})

describe('E40: parent cycles', () => {
  it('cards still build with a cycle and a label scheme', () => {
    const a = makeIssue({ id: 'a', typeId: 't3-task', parentId: 'b' })
    const b = makeIssue({ id: 'b', typeId: 't3-task', parentId: 'a' })
    const records = buildCardRecords([a, b], [labelled], [], TODAY, IN_BRK)
    expect(records).toHaveLength(2)
  })
})
