import { describe, expect, it } from 'vitest'
import { makeIssue, otherScheme, project, scheme, workflow } from '../../test/fixtures'
import { buildCardRecords } from './cardRecords'

const IN_BRK = { projectId: project.id, sections: project.sections, workflow, workflows: [workflow] }
const TODAY = '2026-12-18'

describe('buildCardRecords with two schemes', () => {
  it('E33: each card gets the name, icon and color of its own scheme\'s type, even when names repeat', () => {
    const own = makeIssue({ typeId: 't-task' })
    const foreign = makeIssue({ typeId: 't2-task' })
    const phase = makeIssue({ typeId: 't2-phase' })
    const schemes = [
      scheme,
      {
        ...otherScheme,
        levels: otherScheme.levels.map((l) => ({
          ...l,
          types: l.types.map((t) => ({ ...t, icon: 'bug' as const, color: '#dc2626' })),
        })),
      },
    ]
    const [a, b, c] = buildCardRecords([own, foreign, phase], schemes, [], TODAY, IN_BRK)
    expect(a).toMatchObject({ typeName: 'Task', typeIcon: 'flag', typeColor: '#2563eb' })
    expect(b).toMatchObject({ typeName: 'Task', typeIcon: 'bug', typeColor: '#dc2626' })
    expect(c).toMatchObject({ typeName: 'Phase', typeIcon: 'bug' })
  })

  it('E33: a type that is in no loaded scheme has no type info', () => {
    const [rec] = buildCardRecords([makeIssue({ typeId: 'ghost' })], [scheme, otherScheme], [], TODAY, IN_BRK)
    expect(rec).toMatchObject({ typeName: null, typeIcon: null, typeColor: null })
  })
})
