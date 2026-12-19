import { afterAll, beforeEach, describe, expect, it, afterEach } from 'vitest'
import type { Issue } from '../../shared/issue.ts'
import { api, body, closeDatabase, defaultTypeIds, resetDatabase, signUp } from '../test/helpers.ts'
import { createIssue, listIssues, send, type ErrBody, expectTreeConsistent } from '../test/tree-helpers.ts'

beforeEach(resetDatabase)
afterEach(expectTreeConsistent)
afterAll(closeDatabase)

const move = (cookie: string, id: string, payload: unknown) =>
  api(`/api/issues/${id}/move`, { ...send('POST', payload), cookie })
const find = async (cookie: string, id: string) => (await listIssues(cookie)).find((i) => i.id === id)!

describe('E17: drop scenarios through POST /:id/move', () => {
  it('E17: a Story afterId a Story under another Epic changes parent and sits right after it', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const e1 = await createIssue(cookie, { title: 'E1', typeId: ids.Epic })
    const e2 = await createIssue(cookie, { title: 'E2', typeId: ids.Epic })
    const s = await createIssue(cookie, { title: 'S', parentId: e1.id })
    const t1 = await createIssue(cookie, { title: 'T1', parentId: e2.id })
    const t2 = await createIssue(cookie, { title: 'T2', parentId: e2.id })
    const res = await move(cookie, s.id, { parentId: e2.id, afterId: t1.id })
    expect(res.status).toBe(200)
    const out = (await body<{ issue: Issue }>(res)).issue
    expect(out.parentId).toBe(e2.id)
    const kids = (await listIssues(cookie)).filter((i) => i.parentId === e2.id).map((i) => i.id)
    expect(kids).toEqual([t1.id, s.id, t2.id])
  })

  it('E17: a Sub-task under an Epic is refused with the D1 message and nothing changes', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const story = await createIssue(cookie, { title: 'Story', parentId: epic.id })
    const sub = await createIssue(cookie, { title: 'Sub', parentId: story.id })
    const res = await move(cookie, sub.id, { parentId: epic.id })
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).error).toBe(
      `BRK-${epic.number} is on the "Epic" level. A Sub-task's parent must be on the "Standard" level.`,
    )
    const after = await find(cookie, sub.id)
    expect(after.parentId).toBe(story.id)
    expect(after.rank).toBe(sub.rank)
  })

  it('E17: an Epic given a parent is refused with the top-level message', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const e1 = await createIssue(cookie, { title: 'E1', typeId: ids.Epic })
    const e2 = await createIssue(cookie, { title: 'E2', typeId: ids.Epic })
    const res = await move(cookie, e2.id, { parentId: e1.id })
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).error).toBe(
      'Epic issues are on the top level ("Epic"), so they can\'t have a parent.',
    )
    const after = await find(cookie, e2.id)
    expect(after.parentId).toBeNull()
    expect(after.rank).toBe(e2.rank)
  })

  it('E17: parentId null with beforeId on a root makes a Sub-task parentless and places it before that root', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const story = await createIssue(cookie, { title: 'Story', parentId: epic.id })
    const sub = await createIssue(cookie, { title: 'Sub', parentId: story.id })
    const root = await createIssue(cookie, { title: 'Root task', typeId: ids.Task })
    const res = await move(cookie, sub.id, { parentId: null, beforeId: root.id })
    expect(res.status).toBe(200)
    const all = await listIssues(cookie)
    const now = all.find((i) => i.id === sub.id)!
    expect(now.parentId).toBeNull()
    expect(all.findIndex((i) => i.id === sub.id)).toBeLessThan(all.findIndex((i) => i.id === root.id))
    expect(now.rank < root.rank).toBe(true)
  })
})

describe('E18: sibling must share the target parent', () => {
  it('E18: beforeId with a different parent gives 400 and leaves the issue unchanged', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const e1 = await createIssue(cookie, { title: 'E1', typeId: ids.Epic })
    const e2 = await createIssue(cookie, { title: 'E2', typeId: ids.Epic })
    const s = await createIssue(cookie, { title: 'S', parentId: e1.id })
    const other = await createIssue(cookie, { title: 'Other', parentId: e2.id })
    const res = await move(cookie, s.id, { parentId: e1.id, beforeId: other.id })
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).error).toBe(`BRK-${other.number} doesn't have the same parent.`)
    const after = await find(cookie, s.id)
    expect(after.parentId).toBe(e1.id)
    expect(after.rank).toBe(s.rank)
  })
})
