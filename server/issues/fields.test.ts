import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../db/index.ts'
import { issueLabel, label } from '../db/schema.ts'
import { closeDatabase, resetDatabase, signUp } from '../test/helpers.ts'
import { createIssue } from '../test/tree-helpers.ts'
import { addLabelsToIssues, ensureLabels, getLabelsByIssue, issuesOverLabelLimit, removeLabelsFromIssues } from './fields.ts'

beforeEach(resetDatabase)
afterAll(closeDatabase)

describe('label helpers', () => {
  it('ensureLabels: returns an id per distinct label, creates missing ones once, case-insensitive', async () => {
    const first = await ensureLabels(db, ['Bug', 'bug ', 'Ui'])
    expect(first).toHaveLength(2)
    const again = await ensureLabels(db, ['BUG', 'New'])
    expect(again).toHaveLength(2)
    expect(await db.select().from(label)).toHaveLength(3)
    expect(await ensureLabels(db, [])).toEqual([])
  })

  it('addLabelsToIssues: adds every pair in one go and is idempotent', async () => {
    const { cookie } = await signUp()
    const a = await createIssue(cookie, { title: 'A', labels: ['x'] })
    const b = await createIssue(cookie, { title: 'B' })
    await addLabelsToIssues(db, [a.id, b.id], ['x', 'y'])
    await addLabelsToIssues(db, [a.id, b.id], ['x', 'y'])
    const map = await getLabelsByIssue(db, [a.id, b.id])
    expect(map.get(a.id)).toEqual(['x', 'y'])
    expect(map.get(b.id)).toEqual(['x', 'y'])
    expect(await db.select().from(issueLabel)).toHaveLength(4)
  })

  it('addLabelsToIssues: no ids or no names does nothing', async () => {
    await addLabelsToIssues(db, [], ['x'])
    const { cookie } = await signUp()
    const a = await createIssue(cookie, { title: 'A' })
    await addLabelsToIssues(db, [a.id], [])
    expect(await db.select().from(label)).toHaveLength(0)
  })

  it('removeLabelsFromIssues: case-insensitive, only the named labels and issues', async () => {
    const { cookie } = await signUp()
    const a = await createIssue(cookie, { title: 'A', labels: ['Front', 'Keep'] })
    const b = await createIssue(cookie, { title: 'B', labels: ['Front'] })
    const c = await createIssue(cookie, { title: 'C', labels: ['Front'] })
    await removeLabelsFromIssues(db, [a.id, b.id], ['front', 'ghost'])
    const map = await getLabelsByIssue(db, [a.id, b.id, c.id])
    expect(map.get(a.id)).toEqual(['Keep'])
    expect(map.get(b.id)).toBeUndefined()
    expect(map.get(c.id)).toEqual(['Front'])
    await removeLabelsFromIssues(db, [], ['x'])
    await removeLabelsFromIssues(db, [a.id], [])
  })

  it('issuesOverLabelLimit: lists only issues with more than 20 labels, in number order', async () => {
    const { cookie } = await signUp()
    const names = Array.from({ length: 20 }, (_, i) => `l${i}`)
    const a = await createIssue(cookie, { title: 'A', labels: names })
    const b = await createIssue(cookie, { title: 'B', labels: names.slice(0, 5) })
    const c = await createIssue(cookie, { title: 'C', labels: names })
    expect(await issuesOverLabelLimit(db, [a.id, b.id, c.id])).toEqual([])
    await addLabelsToIssues(db, [a.id, b.id, c.id], ['extra'])
    const over = await issuesOverLabelLimit(db, [c.id, b.id, a.id])
    expect(over).toEqual([
      { id: a.id, number: a.number },
      { id: c.id, number: c.number },
    ])
    expect(await issuesOverLabelLimit(db, [])).toEqual([])
  })
})
