import { eq, inArray } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { Issue } from '../../shared/issue.ts'
import { rankBetween } from '../../shared/rank.ts'
import { db } from '../db/index.ts'
import { issue as issueTable, label } from '../db/schema.ts'
import { api, body, closeDatabase, defaultProjectId, defaultSectionId, defaultTypeIds, defaultStatusIds, resetDatabase, signUp } from '../test/helpers.ts'
import { createIssue, listIssues, send, type ErrBody } from '../test/tree-helpers.ts'

let statusIds: Awaited<ReturnType<typeof defaultStatusIds>>
beforeEach(async () => {
  await resetDatabase()
  statusIds = await defaultStatusIds()
})
afterAll(closeDatabase)

const bulk = (cookie: string, payload: unknown) => api('/api/issues/bulk', { ...send('POST', payload), cookie })
const patch = (cookie: string, id: string, payload: unknown) =>
  api(`/api/issues/${id}`, { ...send('PATCH', payload), cookie })
const meId = async (cookie: string) =>
  (await body<{ user: { id: string } }>(await api('/api/me', { cookie }))).user.id
const get = async (cookie: string, id: string) => (await listIssues(cookie)).find((i) => i.id === id)!
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000'

async function expect400(res: Response, field: string | undefined, error: string) {
  expect(res.status).toBe(400)
  const b = await body<ErrBody>(res)
  expect(b.error).toBe(error)
  expect(b.field).toBe(field)
}

async function three() {
  const { cookie } = await signUp()
  const a = await createIssue(cookie, { title: 'A' })
  const b = await createIssue(cookie, { title: 'B' })
  const c = await createIssue(cookie, { title: 'C' })
  return { cookie, a, b, c }
}

describe('bulk: auth and happy path', () => {
  it('E1: no session gives 401', async () => {
    const res = await api('/api/issues/bulk', send('POST', { ids: [UNKNOWN_ID], statusId: statusIds.done }))
    expect(res.status).toBe(401)
    expect(await body(res)).toEqual({ error: 'Unauthorized' })
  })

  it('E2: sets status on exactly the chosen issues, moves updatedAt, returns them in rank order with extras', async () => {
    const { cookie, a, b, c } = await three()
    const res = await bulk(cookie, { ids: [b.id, a.id], statusId: statusIds.done })
    expect(res.status).toBe(200)
    const out = (await body<{ issues: Issue[] }>(res)).issues
    expect(out.map((i) => i.id)).toEqual([a.id, b.id])
    expect(out.every((i) => i.statusId === statusIds.done)).toBe(true)
    expect(out[0].labels).toEqual([])
    expect(out[0]).toHaveProperty('rollup')
    const all = await listIssues(cookie)
    const byId = new Map(all.map((i) => [i.id, i]))
    expect(byId.get(a.id)!.statusId).toBe(statusIds.done)
    expect(byId.get(b.id)!.statusId).toBe(statusIds.done)
    expect(byId.get(c.id)!.statusId).toBe(statusIds.todo)
    expect(new Date(byId.get(a.id)!.updatedAt).getTime()).toBeGreaterThan(new Date(a.updatedAt).getTime())
    expect(byId.get(c.id)!.updatedAt).toBe(c.updatedAt)
  })

  it('priority is set on every issue', async () => {
    const { cookie, a, b } = await three()
    const res = await bulk(cookie, { ids: [a.id, b.id], priority: 'highest' })
    expect(res.status).toBe(200)
    expect((await get(cookie, a.id)).priority).toBe('highest')
    expect((await get(cookie, b.id)).priority).toBe('highest')
  })
})

describe('bulk: assignee', () => {
  it('E3: assigns, then unassigns with null', async () => {
    const { cookie, a, b } = await three()
    const me = await meId(cookie)
    expect((await bulk(cookie, { ids: [a.id, b.id], assigneeId: me })).status).toBe(200)
    expect((await get(cookie, a.id)).assigneeId).toBe(me)
    expect((await get(cookie, b.id)).assigneeId).toBe(me)
    expect((await bulk(cookie, { ids: [a.id, b.id], assigneeId: null })).status).toBe(200)
    expect((await get(cookie, a.id)).assigneeId).toBeNull()
    expect((await get(cookie, b.id)).assigneeId).toBeNull()
  })

  it('E3: unknown user gives 400 and nothing changes, including status in the same body', async () => {
    const { cookie, a, b } = await three()
    const res = await bulk(cookie, { ids: [a.id, b.id], statusId: statusIds.done, assigneeId: 'no-such-user' })
    await expect400(res, 'assigneeId', 'User not found')
    expect((await get(cookie, a.id)).statusId).toBe(statusIds.todo)
    expect((await get(cookie, b.id)).statusId).toBe(statusIds.todo)
  })
})

describe('bulk: validation', () => {
  it('E4: unknown priority and status', async () => {
    const { cookie, a } = await three()
    await expect400(await bulk(cookie, { ids: [a.id], priority: 'urgent' }), 'priority', 'Unknown priority')
    await expect400(await bulk(cookie, { ids: [a.id], statusId: 'blocked' }), 'statusId', 'Invalid status id')
  })

  it('E5: empty or missing ids, too many, invalid id', async () => {
    const { cookie } = await three()
    await expect400(await bulk(cookie, { ids: [], statusId: statusIds.done }), 'ids', 'Select at least one issue')
    await expect400(await bulk(cookie, { statusId: statusIds.done }), 'ids', 'Select at least one issue')
    const many = Array.from({ length: 501 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`)
    await expect400(
      await bulk(cookie, { ids: many, statusId: statusIds.done }),
      'ids',
      'You can change at most 500 issues at once',
    )
    await expect400(await bulk(cookie, { ids: ['x'], statusId: statusIds.done }), 'ids', 'Invalid issue id')
  })

  it('E5: exactly 500 valid ids returns 200', async () => {
    const { cookie, a } = await three()
    const fillers = Array.from({ length: 499 }, (_, i) => `10000000-0000-4000-8000-${String(i).padStart(12, '0')}`)
    const ids = await defaultTypeIds()
    const projectId = await defaultProjectId()
    const sectionId = await defaultSectionId()
    const all = await listIssues(cookie)
    let prev: string = all[all.length - 1].rank
    const rows: (typeof issueTable.$inferInsert)[] = []
    for (let i = 0; i < 499; i++) {
      prev = rankBetween(prev, null)
      rows.push({ id: fillers[i], projectId, number: 1000 + i, title: `F${i}`, typeId: ids.Task, rank: prev, sectionId, statusId: statusIds.todo })
    }
    await db.insert(issueTable).values(rows)
    const res = await bulk(cookie, { ids: [a.id, ...fillers], statusId: statusIds.done })
    expect(res.status).toBe(200)
    expect((await body<{ issues: Issue[] }>(res)).issues).toHaveLength(500)
  })

  it('E6: nothing to update, even with an unknown key or empty addLabels; title untouched', async () => {
    const { cookie, a } = await three()
    await expect400(await bulk(cookie, { ids: [a.id] }), undefined, 'Nothing to update')
    await expect400(await bulk(cookie, { ids: [a.id], title: 'x' }), undefined, 'Nothing to update')
    await expect400(await bulk(cookie, { ids: [a.id], addLabels: [] }), undefined, 'Nothing to update')
    expect((await get(cookie, a.id)).title).toBe('A')
  })

  it('E7: a missing id gives 400 on ids and changes nothing', async () => {
    const { cookie, a, b } = await three()
    const res = await bulk(cookie, { ids: [a.id, UNKNOWN_ID, b.id], statusId: statusIds.done })
    await expect400(res, 'ids', 'Some of the selected issues no longer exist. Reload the list and try again.')
    expect((await get(cookie, a.id)).statusId).toBe(statusIds.todo)
    expect((await get(cookie, b.id)).statusId).toBe(statusIds.todo)
  })

  it('E8: duplicate ids are treated as one', async () => {
    const { cookie, a, b } = await three()
    const res = await bulk(cookie, { ids: [a.id, a.id, b.id], statusId: statusIds.in_progress })
    expect(res.status).toBe(200)
    expect((await body<{ issues: Issue[] }>(res)).issues).toHaveLength(2)
  })
})

describe('bulk: labels', () => {
  it('E9: added labels collapse case-insensitively to one label row, with one label per issue', async () => {
    const { cookie, a, b } = await three()
    await patch(cookie, a.id, { labels: ['urgent'] })
    const res = await bulk(cookie, { ids: [a.id, b.id], addLabels: ['Urgent', ' urgent '] })
    expect(res.status).toBe(200)
    const outA = await get(cookie, a.id)
    const outB = await get(cookie, b.id)
    expect(outA.labels).toHaveLength(1)
    expect(outB.labels).toHaveLength(1)
    expect(outA.labels[0].toLowerCase()).toBe('urgent')
    expect(outA.labels[0]).toBe(outB.labels[0])
    expect(await db.select().from(label)).toHaveLength(1)
  })

  it('E10: removeLabels is case-insensitive, ignores missing labels, keeps the label row', async () => {
    const { cookie, a, b, c } = await three()
    await patch(cookie, a.id, { labels: ['Frontend', 'Keep'] })
    await patch(cookie, b.id, { labels: ['Keep'] })
    const res = await bulk(cookie, { ids: [a.id, b.id, c.id], removeLabels: ['frontend', 'nonexistent'] })
    expect(res.status).toBe(200)
    expect((await get(cookie, a.id)).labels).toEqual(['Keep'])
    expect((await get(cookie, b.id)).labels).toEqual(['Keep'])
    expect((await get(cookie, c.id)).labels).toEqual([])
    const names = (await db.select().from(label)).map((l) => l.name).sort()
    expect(names).toEqual(['Frontend', 'Keep'])
  })

  it('E11: same label added and removed gives 400', async () => {
    const { cookie, a } = await three()
    await expect400(
      await bulk(cookie, { ids: [a.id], addLabels: ['Bug'], removeLabels: ['bug'] }),
      'removeLabels',
      "A label can't be added and removed at once",
    )
  })

  it('E12: over 20 labels rolls the whole batch back', async () => {
    const { cookie, a, b } = await three()
    await patch(cookie, a.id, { labels: Array.from({ length: 19 }, (_, i) => `l${i}`) })
    const res = await bulk(cookie, { ids: [a.id, b.id], statusId: statusIds.done, addLabels: ['n1', 'n2'] })
    await expect400(res, 'addLabels', `BRK-${a.number} would have more than 20 labels.`)
    expect((await get(cookie, a.id)).labels).toHaveLength(19)
    expect((await get(cookie, b.id)).labels).toEqual([])
    expect((await get(cookie, a.id)).statusId).toBe(statusIds.todo)
    expect((await get(cookie, b.id)).statusId).toBe(statusIds.todo)
  })

  it('E12: with 7 issues over the limit the message lists 5 keys and ", and 2 more"', async () => {
    const { cookie } = await signUp()
    const issues: Issue[] = []
    for (let i = 0; i < 7; i++) {
      issues.push(
        await createIssue(cookie, { title: `I${i}`, labels: Array.from({ length: 20 }, (_, j) => `l${j}`) }),
      )
    }
    const res = await bulk(cookie, { ids: issues.map((i) => i.id), addLabels: ['extra'] })
    const keys = issues
      .slice(0, 5)
      .map((i) => `BRK-${i.number}`)
      .join(', ')
    await expect400(res, 'addLabels', `${keys}, and 2 more would have more than 20 labels.`)
  })

  it('E13: label validation errors use the addLabels field and the Phase 2 wording', async () => {
    const { cookie, a } = await three()
    const tooMany = await bulk(cookie, { ids: [a.id], addLabels: Array.from({ length: 21 }, (_, i) => `l${i}`) })
    expect(tooMany.status).toBe(400)
    expect((await body<ErrBody>(tooMany)).field).toBe('addLabels')
    const empty = await bulk(cookie, { ids: [a.id], addLabels: [''] })
    expect(empty.status).toBe(400)
    expect((await body<ErrBody>(empty)).field).toBe('addLabels')
    const long = await bulk(cookie, { ids: [a.id], addLabels: ['x'.repeat(51)] })
    expect(long.status).toBe(400)
    const longBody = await body<ErrBody>(long)
    expect(longBody.field).toBe('addLabels')
    const viaPatch = await body<ErrBody>(await patch(cookie, a.id, { labels: ['x'.repeat(51)] }))
    expect(longBody.error).toBe(viaPatch.error)
  })
})

describe('bulk: timestamps, concurrency, rollups', () => {
  it('E14: two overlapping bulk requests both succeed (no deadlock)', async () => {
    const { cookie, a, b, c } = await three()
    const [r1, r2] = await Promise.all([
      bulk(cookie, { ids: [a.id, b.id, c.id], statusId: statusIds.done, addLabels: ['x', 'y'] }),
      bulk(cookie, { ids: [c.id, b.id, a.id], statusId: statusIds.in_progress, addLabels: ['y', 'z'] }),
    ])
    expect(r1.status).toBe(200)
    expect(r2.status).toBe(200)
    const all = await listIssues(cookie)
    const statuses = new Set(all.map((i) => i.statusId))
    expect(statuses.size).toBe(1)
    expect([statusIds.done, statusIds.in_progress]).toContain([...statuses][0])
  })

  it('E15: a labels-only bulk request moves updatedAt', async () => {
    const { cookie, a, b } = await three()
    const res = await bulk(cookie, { ids: [a.id, b.id], addLabels: ['one'] })
    expect(res.status).toBe(200)
    for (const orig of [a, b]) {
      const now = await get(cookie, orig.id)
      expect(new Date(now.updatedAt).getTime()).toBeGreaterThan(new Date(orig.updatedAt).getTime())
    }
  })

  it('E16: bulk Done on children shows in the parent rollup on next GET', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const s1 = await createIssue(cookie, { title: 'S1', parentId: epic.id })
    const s2 = await createIssue(cookie, { title: 'S2', parentId: epic.id })
    await createIssue(cookie, { title: 'S3', parentId: epic.id })
    expect((await get(cookie, epic.id)).rollup).toMatchObject({ done: 0, total: 3 })
    expect((await bulk(cookie, { ids: [s1.id, s2.id], statusId: statusIds.done })).status).toBe(200)
    expect((await get(cookie, epic.id)).rollup).toMatchObject({ done: 2, total: 3 })
  })

  it('untouched issues stay unchanged in the database', async () => {
    const { cookie, a, b } = await three()
    await bulk(cookie, { ids: [a.id], statusId: statusIds.done })
    const rows = await db.select().from(issueTable).where(inArray(issueTable.id, [b.id]))
    expect(rows[0].statusId).toBe(statusIds.todo)
    expect(await db.select().from(issueTable).where(eq(issueTable.id, a.id))).toHaveLength(1)
  })
})
