import { describe, expect, it } from 'vitest'
import { ada, hierarchy, makeIssue } from '../../test/fixtures'
import { buildCardRecords } from './cardRecords'

const TODAY = '2026-12-18'

describe('buildCardRecords', () => {
  it('E54: assignee key and name come from the user; unassigned uses the fixed key', () => {
    const [assigned, unassigned] = buildCardRecords(
      [makeIssue({ assigneeId: ada.id }), makeIssue({ assigneeId: null })],
      hierarchy,
      [ada],
      TODAY,
    )
    expect(assigned).toMatchObject({ assigneeKey: ada.id, assigneeName: 'Ada Lovelace', assigneeInitials: 'AL' })
    expect(unassigned).toMatchObject({ assigneeKey: 'unassigned', assigneeName: 'Unassigned', assigneeInitials: null })
  })

  it('E54: an unknown user (or users not loaded) gives Unknown user', () => {
    const issue = makeIssue({ assigneeId: 'ghost' })
    expect(buildCardRecords([issue], hierarchy, [ada], TODAY)[0]).toMatchObject({
      assigneeKey: 'ghost',
      assigneeName: 'Unknown user',
      assigneeInitials: null,
    })
    expect(buildCardRecords([issue], hierarchy, null, TODAY)[0].assigneeName).toBe('Unknown user')
  })

  it('E52: overdue when the due date is before today and not done', () => {
    const [late, done, today, none] = buildCardRecords(
      [
        makeIssue({ dueDate: '2026-12-17' }),
        makeIssue({ dueDate: '2026-12-17', status: 'done' }),
        makeIssue({ dueDate: '2026-12-18' }),
        makeIssue({ dueDate: null }),
      ],
      hierarchy,
      [],
      TODAY,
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
    const rec = buildCardRecords([parent, child], hierarchy, [], TODAY)[1]
    expect(rec).toMatchObject({ priority: 'highest', typeName: 'Story', parentCode: 'BRK-41' })
  })

  it('has no type info when the hierarchy is null', () => {
    expect(buildCardRecords([makeIssue()], null, [], TODAY)[0]).toMatchObject({
      typeName: null,
      typeIcon: null,
      typeColor: null,
    })
  })
})
