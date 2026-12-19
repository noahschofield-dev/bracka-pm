import { eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { Issue } from '../../shared/issue.ts'
import { db } from '../db/index.ts'
import { issue as issueTable, label, user } from '../db/schema.ts'
import { api, body, closeDatabase, defaultProjectId, defaultTypeIds, defaultStatusIds, resetDatabase, signUp } from '../test/helpers.ts'
import { createIssue, send, type ErrBody } from '../test/tree-helpers.ts'

let statusIds: Awaited<ReturnType<typeof defaultStatusIds>>
beforeEach(async () => {
  await resetDatabase()
  statusIds = await defaultStatusIds()
})
afterAll(closeDatabase)

const post = async (cookie: string, payload: object) =>
  api('/api/issues', { ...send('POST', { projectId: await defaultProjectId(), ...payload }), cookie })
const patch = (cookie: string, id: string, payload: unknown) =>
  api(`/api/issues/${id}`, { ...send('PATCH', payload), cookie })
const meId = async (cookie: string) =>
  (await body<{ user: { id: string } }>(await api('/api/me', { cookie }))).user.id

async function expect400(res: Response, field: string, error: string) {
  expect(res.status).toBe(400)
  const b = await body<ErrBody>(res)
  expect(b.field).toBe(field)
  expect(b.error).toBe(error)
}

describe('E1 and E3: auth and shared workspace', () => {
  it('E1: no session gives 401 on POST and PATCH with the new fields', async () => {
    const r1 = await api('/api/issues', send('POST', { title: 'x', priority: 'high' }))
    expect(r1.status).toBe(401)
    expect(await body(r1)).toEqual({ error: 'Unauthorized' })
    const r2 = await api('/api/issues/00000000-0000-4000-8000-000000000000', send('PATCH', { priority: 'low' }))
    expect(r2.status).toBe(401)
  })

  it('E3: another user can set every field on an issue they did not create', async () => {
    const a = await signUp('A')
    const b = await signUp('B')
    const issue = await createIssue(a.cookie, { title: 'Mine' })
    const bId = await meId(b.cookie)
    const res = await patch(b.cookie, issue.id, {
      assigneeId: bId, priority: 'highest', startDate: '2026-01-01', dueDate: '2026-02-01', estimate: 5, labels: ['x'],
    })
    expect(res.status).toBe(200)
    const out = (await body<{ issue: Issue }>(res)).issue
    expect(out).toMatchObject({ assigneeId: bId, priority: 'highest', startDate: '2026-01-01', dueDate: '2026-02-01', estimate: 5, labels: ['x'] })
  })
})

describe('E4-E11: create', () => {
  it('E4: title only gives defaults', async () => {
    const { cookie } = await signUp()
    const me = await meId(cookie)
    const res = await post(cookie, { title: 'Only' })
    expect(res.status).toBe(201)
    const i = (await body<{ issue: Issue }>(res)).issue
    expect(i).toMatchObject({
      priority: 'medium', descriptionFormat: 'text', description: null, assigneeId: null, reporterId: me,
      startDate: null, dueDate: null, estimate: null, labels: [], rollup: null,
    })
  })

  it('E5: every field round-trips, dates without shift', async () => {
    const a = await signUp('A')
    const b = await signUp('B')
    const [aId, bId] = [await meId(a.cookie), await meId(b.cookie)]
    const res = await post(a.cookie, {
      title: 'Full', description: '<p>Hi <strong>there</strong></p>', descriptionFormat: 'html',
      assigneeId: aId, reporterId: bId, priority: 'low', startDate: '2026-12-31', dueDate: '2027-01-15',
      labels: ['One', 'Two'], estimate: 8,
    })
    expect(res.status).toBe(201)
    const i = (await body<{ issue: Issue }>(res)).issue
    expect(i).toMatchObject({
      title: 'Full', description: '<p>Hi <strong>there</strong></p>', descriptionFormat: 'html', assigneeId: aId,
      reporterId: bId, priority: 'low', startDate: '2026-12-31', dueDate: '2027-01-15', labels: ['One', 'Two'], estimate: 8,
    })
    const again = await api(`/api/issues?projectId=${await defaultProjectId()}`, { cookie: a.cookie })
    const listed = (await body<{ issues: Issue[] }>(again)).issues.find((x) => x.id === i.id)
    expect(listed?.startDate).toBe('2026-12-31')
  })

  it('E6: reporter variants', async () => {
    const a = await signUp('A')
    const b = await signUp('B')
    const bId = await meId(b.cookie)
    expect((await body<{ issue: Issue }>(await post(a.cookie, { title: 't', reporterId: bId }))).issue.reporterId).toBe(bId)
    await expect400(await post(a.cookie, { title: 't', reporterId: null }), 'reporterId', 'Reporter is required')
    await expect400(await post(a.cookie, { title: 't', reporterId: 'nope' }), 'reporterId', 'User not found')
  })

  it('E7: assignee variants', async () => {
    const { cookie } = await signUp()
    await expect400(await post(cookie, { title: 't', assigneeId: 'nope' }), 'assigneeId', 'User not found')
    await expect400(await post(cookie, { title: 't', assigneeId: '' }), 'assigneeId', 'Invalid user id')
    const res = await post(cookie, { title: 't', assigneeId: null })
    expect(res.status).toBe(201)
    expect((await body<{ issue: Issue }>(res)).issue.assigneeId).toBeNull()
  })

  it('E8: unknown priority', async () => {
    const { cookie } = await signUp()
    await expect400(await post(cookie, { title: 't', priority: 'urgent' }), 'priority', 'Unknown priority')
  })

  it.each([['2026-02-30'], ['2026-12-31T00:00:00Z'], ['31/12/2026']])('E9: invalid date %s', async (d) => {
    const { cookie } = await signUp()
    await expect400(await post(cookie, { title: 't', startDate: d }), 'startDate', 'Use a valid date like 2026-12-31')
    await expect400(await post(cookie, { title: 't', dueDate: d }), 'dueDate', 'Use a valid date like 2026-12-31')
  })

  it('E9: due before start is refused; equal and single dates are fine', async () => {
    const { cookie } = await signUp()
    await expect400(
      await post(cookie, { title: 't', startDate: '2026-02-01', dueDate: '2026-01-01' }),
      'dueDate',
      "Due date can't be before the start date.",
    )
    expect((await post(cookie, { title: 't', startDate: '2026-02-01', dueDate: '2026-02-01' })).status).toBe(201)
    expect((await post(cookie, { title: 't', startDate: '2026-02-01' })).status).toBe(201)
    expect((await post(cookie, { title: 't', dueDate: '2026-02-01' })).status).toBe(201)
  })

  it.each([[0], [9999]])('E10: estimate %i accepted', async (n) => {
    const { cookie } = await signUp()
    const res = await post(cookie, { title: 't', estimate: n })
    expect(res.status).toBe(201)
    expect((await body<{ issue: Issue }>(res)).issue.estimate).toBe(n)
  })

  it.each([[-1], [1.5], [10000], ['3']])('E10: estimate %j refused', async (n) => {
    const { cookie } = await signUp()
    await expect400(await post(cookie, { title: 't', estimate: n }), 'estimate', 'Estimate must be a whole number from 0 to 9999')
  })

  it('E11: title length', async () => {
    const { cookie } = await signUp()
    expect((await post(cookie, { title: 'a'.repeat(200) })).status).toBe(201)
    await expect400(await post(cookie, { title: 'a'.repeat(201) }), 'title', 'Title must be 200 characters or fewer')
    await expect400(await post(cookie, { title: '   ' }), 'title', 'Title is required')
  })
})

describe('E12-E17: labels', () => {
  it('E12: normalizes, dedupes case-insensitively and sorts', async () => {
    const { cookie } = await signUp()
    const i = await createIssue(cookie, { title: 't', labels: ['  Front   end ', 'front end', 'API'] })
    expect(i.labels).toEqual(['API', 'Front end'])
    expect(await db.select().from(label)).toHaveLength(2)
  })

  it('E13: reuses an existing label by case-insensitive match', async () => {
    const { cookie } = await signUp()
    await createIssue(cookie, { title: 'a', labels: ['Backend'] })
    const second = await createIssue(cookie, { title: 'b', labels: ['backend'] })
    expect(second.labels).toEqual(['Backend'])
    expect(await db.select().from(label)).toHaveLength(1)
  })

  it('E14: invalid labels', async () => {
    const { cookie } = await signUp()
    await expect400(await post(cookie, { title: 't', labels: [''] }), 'labels', "Labels can't be empty")
    await expect400(await post(cookie, { title: 't', labels: ['   '] }), 'labels', "Labels can't be empty")
    await expect400(await post(cookie, { title: 't', labels: ['a'.repeat(51)] }), 'labels', 'Labels must be 50 characters or fewer')
    await expect400(
      await post(cookie, { title: 't', labels: Array.from({ length: 21 }, (_, n) => `l${n}`) }),
      'labels',
      'An issue can have at most 20 labels',
    )
    await expect400(await post(cookie, { title: 't', labels: 'x' }), 'labels', 'Labels must be a list')
    expect((await post(cookie, { title: 't', labels: ['a'.repeat(50)] })).status).toBe(201)
    expect((await post(cookie, { title: 't', labels: Array.from({ length: 20 }, (_, n) => `m${n}`) })).status).toBe(201)
  })

  it('E15: PATCH labels [] clears them', async () => {
    const { cookie } = await signUp()
    const i = await createIssue(cookie, { title: 't', labels: ['a', 'b'] })
    const out = (await body<{ issue: Issue }>(await patch(cookie, i.id, { labels: [] }))).issue
    expect(out.labels).toEqual([])
  })

  it('E17: a labels-only PATCH changes updatedAt', async () => {
    const { cookie } = await signUp()
    const i = await createIssue(cookie, { title: 't' })
    await new Promise((r) => setTimeout(r, 20))
    const out = (await body<{ issue: Issue }>(await patch(cookie, i.id, { labels: ['x'] }))).issue
    expect(out.updatedAt > i.updatedAt).toBe(true)
  })
})

describe('E18-E23: descriptions over the API', () => {
  it('E18: text with markup is stored literally', async () => {
    const { cookie } = await signUp()
    const i = await createIssue(cookie, { title: 't', description: '<b>hi</b>' })
    expect(i.description).toBe('<b>hi</b>')
    expect(i.descriptionFormat).toBe('text')
  })

  it('E19: html is sanitized before it is stored', async () => {
    const { cookie } = await signUp()
    const i = await createIssue(cookie, {
      title: 't',
      descriptionFormat: 'html',
      description: '<script>alert(1)</script><p onclick="x()">Hi <a href="javascript:alert(1)">x</a><img src=x onerror=alert(1)></p>',
    })
    expect(i.descriptionFormat).toBe('html')
    expect(i.description).toContain('<p>Hi')
    expect(i.description).not.toMatch(/<script|onclick|onerror|javascript:|<img|alert\(1\)/)
  })

  it('E21: empty html becomes null text', async () => {
    const { cookie } = await signUp()
    for (const d of ['<p><br></p>', '<p>&nbsp;</p>']) {
      const i = await createIssue(cookie, { title: 't', description: d, descriptionFormat: 'html' })
      expect(i.description).toBeNull()
      expect(i.descriptionFormat).toBe('text')
    }
  })

  it('E22: length limits', async () => {
    const { cookie } = await signUp()
    await expect400(await post(cookie, { title: 't', description: 'a'.repeat(5001) }), 'description', 'Description must be 5000 characters or fewer')
    await expect400(await post(cookie, { title: 't', description: 'a'.repeat(100_001) }), 'description', 'Description is too long')
    await expect400(
      await post(cookie, { title: 't', description: `<p>${'a'.repeat(50_001)}</p>`, descriptionFormat: 'html' }),
      'description',
      'Description is too long',
    )
  })

  it('E23: PATCH format rules', async () => {
    const { cookie } = await signUp()
    const i = await createIssue(cookie, { title: 't', description: 'x' })
    await expect400(await patch(cookie, i.id, { descriptionFormat: 'html' }), 'descriptionFormat', 'Send descriptionFormat together with description')
    await expect400(await patch(cookie, i.id, { description: 'y', descriptionFormat: 'markdown' }), 'descriptionFormat', 'Unknown description format')
    const out = (await body<{ issue: Issue }>(await patch(cookie, i.id, { description: null }))).issue
    expect(out.description).toBeNull()
    expect(out.descriptionFormat).toBe('text')
  })
})

describe('E24-E29: patch', () => {
  it('E24: date order is checked against the stored row', async () => {
    const { cookie } = await signUp()
    const i = await createIssue(cookie, { title: 't', startDate: '2026-02-01' })
    await expect400(await patch(cookie, i.id, { dueDate: '2026-01-01' }), 'dueDate', "Due date can't be before the start date.")
    const j = await createIssue(cookie, { title: 'u', dueDate: '2026-02-01' })
    await expect400(await patch(cookie, j.id, { startDate: '2026-03-01' }), 'startDate', "Due date can't be before the start date.")
    const k = await createIssue(cookie, { title: 'v', startDate: '2026-02-01', dueDate: '2026-03-01' })
    const res = await patch(cookie, k.id, { startDate: null })
    expect(res.status).toBe(200)
    expect((await body<{ issue: Issue }>(res)).issue.startDate).toBeNull()
  })

  it('E25: reporter cannot be cleared; assignee can', async () => {
    const { cookie } = await signUp()
    const me = await meId(cookie)
    const i = await createIssue(cookie, { title: 't', assigneeId: me })
    await expect400(await patch(cookie, i.id, { reporterId: null }), 'reporterId', 'Reporter is required')
    const out = (await body<{ issue: Issue }>(await patch(cookie, i.id, { assigneeId: null }))).issue
    expect(out.assigneeId).toBeNull()
  })

  it('E26: a refused tree change leaves other fields unchanged', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'E', typeId: ids.Epic })
    const story = await createIssue(cookie, { title: 'S', parentId: epic.id })
    // A child can't become an Epic (top level) while it has a parent.
    const res = await patch(cookie, story.id, { typeId: ids.Epic, priority: 'highest' })
    expect(res.status).toBe(400)
    const [row] = await db.select().from(issueTable).where(eq(issueTable.id, story.id))
    expect(row.priority).toBe('medium')
    expect(row.typeId).toBe(story.typeId)
  })

  it('E27: unknown and malformed ids give 404', async () => {
    const { cookie } = await signUp()
    expect((await patch(cookie, '00000000-0000-4000-8000-000000000000', { priority: 'low' })).status).toBe(404)
    expect((await patch(cookie, 'not-a-uuid', { priority: 'low' })).status).toBe(404)
  })

  it('E28: deleting the assignee and reporter nulls them', async () => {
    const a = await signUp('A')
    const b = await signUp('B')
    const bId = await meId(b.cookie)
    const i = await createIssue(a.cookie, { title: 't', assigneeId: bId, reporterId: bId })
    await db.delete(user).where(eq(user.id, bId))
    const res = await api(`/api/issues?projectId=${await defaultProjectId()}`, { cookie: a.cookie })
    const found = (await body<{ issues: Issue[] }>(res)).issues.find((x) => x.id === i.id)
    expect(found?.assigneeId).toBeNull()
    expect(found?.reporterId).toBeNull()
  })

  it('E29: a status-only PATCH still works', async () => {
    const { cookie } = await signUp()
    const i = await createIssue(cookie, { title: 't' })
    const res = await patch(cookie, i.id, { statusId: statusIds.done })
    expect(res.status).toBe(200)
    expect((await body<{ issue: Issue }>(res)).issue.statusId).toBe(statusIds.done)
  })

  it('PATCH with an unknown assignee is refused', async () => {
    const { cookie } = await signUp()
    const i = await createIssue(cookie, { title: 't' })
    await expect400(await patch(cookie, i.id, { assigneeId: 'ghost' }), 'assigneeId', 'User not found')
  })
})

describe('E30: roll-up estimates', () => {
  it('sums descendant estimates, excluding the issue itself', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic, estimate: 100 })
    const a = await createIssue(cookie, { title: 'A', parentId: epic.id, estimate: 3 })
    await createIssue(cookie, { title: 'B', parentId: epic.id })
    await createIssue(cookie, { title: 'A1', parentId: a.id, typeId: ids['Sub-task'], estimate: 2 })
    await createIssue(cookie, { title: 'A2', parentId: a.id, typeId: ids['Sub-task'], statusId: statusIds.done })
    const all = (await body<{ issues: Issue[] }>(await api(`/api/issues?projectId=${await defaultProjectId()}`, { cookie }))).issues
    const byTitle = (t: string) => all.find((i) => i.title === t)!
    expect(byTitle('Epic').rollup).toEqual({ done: 1, total: 4, estimate: 5 })
    expect(byTitle('A').rollup).toEqual({ done: 1, total: 2, estimate: 2 })
    expect(byTitle('B').rollup).toBeNull()
  })

  it('estimate is null when no descendant has one', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic, estimate: 9 })
    await createIssue(cookie, { title: 'A', parentId: epic.id })
    const all = (await body<{ issues: Issue[] }>(await api(`/api/issues?projectId=${await defaultProjectId()}`, { cookie }))).issues
    expect(all.find((i) => i.title === 'Epic')!.rollup).toEqual({ done: 0, total: 1, estimate: null })
  })
})
