import { describe, expect, it } from 'vitest'
import { ada, hierarchy, makeIssue, project, workflow } from '../../test/fixtures'
import { buildCardRecords } from './cardRecords'

const TODAY = '2026-12-18'
const IN_BRK = { projectId: project.id, sections: project.sections, workflow, workflows: [workflow] }

describe('buildCardRecords', () => {
  it('E54: assignee key and name come from the user; unassigned uses the fixed key', () => {
    const [assigned, unassigned] = buildCardRecords(
      [makeIssue({ assigneeId: ada.id }), makeIssue({ assigneeId: null })],
      [hierarchy],
      [ada],
      TODAY,
      IN_BRK,
    )
    expect(assigned).toMatchObject({ assigneeKey: ada.id, assigneeName: 'Ada Lovelace', assigneeInitials: 'AL' })
    expect(unassigned).toMatchObject({ assigneeKey: 'unassigned', assigneeName: 'Unassigned', assigneeInitials: null })
  })

  it('E54: an unknown user (or users not loaded) gives Unknown user', () => {
    const issue = makeIssue({ assigneeId: 'ghost' })
    expect(buildCardRecords([issue], [hierarchy], [ada], TODAY, IN_BRK)[0]).toMatchObject({
      assigneeKey: 'ghost',
      assigneeName: 'Unknown user',
      assigneeInitials: null,
    })
    expect(buildCardRecords([issue], [hierarchy], null, TODAY, IN_BRK)[0].assigneeName).toBe('Unknown user')
  })

  it('E52: overdue when the due date is before today and not done', () => {
    const [late, done, today, none] = buildCardRecords(
      [
        makeIssue({ dueDate: '2026-12-17' }),
        makeIssue({ dueDate: '2026-12-17', statusId: 'st-done', statusCategory: 'done' }),
        makeIssue({ dueDate: '2026-12-18' }),
        makeIssue({ dueDate: null }),
      ],
      [hierarchy],
      [],
      TODAY,
      IN_BRK,
    )
    expect(late.overdue).toBe(true)
    expect(late.dueLongLabel).toMatch(/, overdue$/)
    expect(late.dueLabel).toMatch(/^Due /)
    expect(done.overdue).toBe(false)
    expect(done.dueLongLabel).not.toMatch(/overdue/)
    expect(today.overdue).toBe(false)
    expect(none).toMatchObject({ overdue: false, dueLabel: null, dueLongLabel: null, dueDate: null })
  })

  it('carries priority, type info and the parent key', () => {
    const parent = makeIssue({ id: 'p', number: 41, typeId: 't-epic' })
    const child = makeIssue({ parentId: 'p', typeId: 't-story', priority: 'highest' })
    const rec = buildCardRecords([parent, child], [hierarchy], [], TODAY, IN_BRK)[1]
    expect(rec).toMatchObject({ priority: 'highest', typeName: 'Story', parentCode: 'BRK-41' })
  })

  it('has no type info when the hierarchy is null', () => {
    expect(buildCardRecords([makeIssue()], null, [], TODAY, IN_BRK)[0]).toMatchObject({
      typeName: null,
      typeIcon: null,
      typeColor: null,
    })
  })
})

describe('buildCardRecords: sections', () => {
  const sections = [
    { id: 's1', name: 'Doing', position: 0 },
    { id: 's2', name: 'Doing', position: 1 },
  ]

  it('E32: a child sits in its root item\'s section; two sections with the same name keep separate keys', () => {
    const rootA = makeIssue({ id: 'ra', sectionId: 's1' })
    const rootB = makeIssue({ id: 'rb', sectionId: 's2' })
    const child = makeIssue({ id: 'ca', parentId: 'ra' })
    const recs = buildCardRecords([rootA, rootB, child], [hierarchy], [], TODAY, { projectId: 'p-brk', sections, workflow, workflows: [workflow] })
    expect(recs.map((r) => [r.sectionKey, r.sectionName])).toEqual([
      ['s1', 'Doing'],
      ['s2', 'Doing'],
      ['s1', 'Doing'],
    ])
  })

  it('E32: an extra item uses its section in the open project', () => {
    const extra = makeIssue({
      id: 'x',
      sectionId: 's-brk-1',
      extraProjects: [{ projectId: 'p-ops', sectionId: 'o2', rank: 'z' }],
    })
    const recs = buildCardRecords([extra], [hierarchy], [], TODAY, {
      projectId: 'p-ops',
      workflow,
      workflows: [workflow],
      sections: [
        { id: 'o1', name: 'One', position: 0 },
        { id: 'o2', name: 'Two', position: 1 },
      ],
    })
    expect(recs[0]).toMatchObject({ sectionKey: 'o2', sectionName: 'Two' })
  })

  it('E32: a section that is not among the project\'s sections is "Unknown section"', () => {
    const lost = makeIssue({ sectionId: 'gone' })
    expect(buildCardRecords([lost], [hierarchy], [], TODAY, { projectId: 'p-brk', sections, workflow, workflows: [workflow] })[0]).toMatchObject({
      sectionKey: 'unknown',
      sectionName: 'Unknown section',
    })
  })
})
