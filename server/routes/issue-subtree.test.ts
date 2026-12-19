// GET /api/issues/:id/subtree: E12 to E15 of "Fast trees and conversions" (Phase 3 of "Flexible hierarchy").
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Issue } from '../../shared/issue.ts'
import { api, body, closeDatabase, defaultTypeIds, defaultStatusIds, resetDatabase, signUp } from '../test/helpers.ts'
import { archiveProject } from '../test/project-helpers.ts'
import { createIssue, expectTreeConsistent, send, type ErrBody } from '../test/tree-helpers.ts'
import { defaultProjectId } from '../test/helpers.ts'

let statusIds: Awaited<ReturnType<typeof defaultStatusIds>>
beforeEach(async () => {
  await resetDatabase()
  statusIds = await defaultStatusIds()
})
afterEach(expectTreeConsistent)
afterAll(closeDatabase)

const UNKNOWN = '00000000-0000-4000-8000-000000000000'
const subtree = (cookie: string, id: string, query = '') => api(`/api/issues/${id}/subtree${query}`, { cookie })
const titles = async (res: Response) => (await body<{ issues: Issue[] }>(res)).issues.map((i) => i.title)

/** Epic > S1 (Sub 1a, Sub 1b), S2, S3 (Sub 3a). S3 is then moved before S1. */
async function tree(cookie: string) {
  const ids = await defaultTypeIds()
  const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
  const s1 = await createIssue(cookie, { title: 'S1', parentId: epic.id, estimate: 2 })
  const s2 = await createIssue(cookie, { title: 'S2', parentId: epic.id, statusId: statusIds.done, estimate: 3 })
  const s3 = await createIssue(cookie, { title: 'S3', parentId: epic.id })
  const a1 = await createIssue(cookie, { title: 'Sub 1a', parentId: s1.id, statusId: statusIds.done, estimate: 1 })
  const b1 = await createIssue(cookie, { title: 'Sub 1b', parentId: s1.id })
  const a3 = await createIssue(cookie, { title: 'Sub 3a', parentId: s3.id })
  const moved = await api(`/api/issues/${s3.id}/move`, { ...send('POST', { beforeId: s1.id }), cookie })
  expect(moved.status).toBe(200)
  return { ids, epic, s1, s2, s3, a1, b1, a3 }
}

describe('E12: the subtree', () => {
  it('E12: without depth -> the issue and every descendant, parents before children, siblings in rank order', async () => {
    const { cookie } = await signUp()
    const { epic } = await tree(cookie)
    const res = await subtree(cookie, epic.id)
    expect(res.status).toBe(200)
    // By depth, then rank (spec): S3 was moved before S1; the sub-tasks keep their creation ranks.
    expect(await titles(res)).toEqual(['Epic', 'S3', 'S1', 'S2', 'Sub 1a', 'Sub 1b', 'Sub 3a'])
  })

  it('E12: the first issue is the root itself, and every parent comes before its children', async () => {
    const { cookie } = await signUp()
    const { epic } = await tree(cookie)
    const { issues } = await body<{ issues: Issue[] }>(await subtree(cookie, epic.id))
    expect(issues[0].id).toBe(epic.id)
    const seen = new Set<string>()
    for (const issue of issues) {
      if (issue.id !== epic.id) expect(seen.has(issue.parentId!)).toBe(true)
      seen.add(issue.id)
    }
  })

  it('E12: depth=1 -> the issue and its direct children only', async () => {
    const { cookie } = await signUp()
    const { epic, s1 } = await tree(cookie)
    expect(await titles(await subtree(cookie, epic.id, '?depth=1'))).toEqual(['Epic', 'S3', 'S1', 'S2'])
    expect(await titles(await subtree(cookie, s1.id, '?depth=1'))).toEqual(['S1', 'Sub 1a', 'Sub 1b'])
  })

  it('E12: depth=2 stops two levels below, and a depth beyond the tree returns everything', async () => {
    const { cookie } = await signUp()
    const { epic } = await tree(cookie)
    expect(await titles(await subtree(cookie, epic.id, '?depth=2'))).toHaveLength(7)
    expect(await titles(await subtree(cookie, epic.id, '?depth=1000'))).toEqual(['Epic', 'S3', 'S1', 'S2', 'Sub 1a', 'Sub 1b', 'Sub 3a'])
  })

  it('E12: a subtree from the middle of the tree is the issue and what is under it', async () => {
    const { cookie } = await signUp()
    const { s3 } = await tree(cookie)
    expect(await titles(await subtree(cookie, s3.id))).toEqual(['S3', 'Sub 3a'])
  })
})

describe('E13: an issue without children', () => {
  it('E13: only that issue, with a null rollup', async () => {
    const { cookie } = await signUp()
    const { s2 } = await tree(cookie)
    const res = await subtree(cookie, s2.id)
    expect(res.status).toBe(200)
    const { issues } = await body<{ issues: Issue[] }>(res)
    expect(issues.map((i) => i.id)).toEqual([s2.id])
    expect(issues[0].rollup).toBeNull()
  })
})

describe('E14: an issue cut off by depth keeps its full rollup', () => {
  it('E14: depth=1 -> the children that hold more still show every descendant they have', async () => {
    const { cookie } = await signUp()
    const { epic, s1 } = await tree(cookie)
    const { issues } = await body<{ issues: Issue[] }>(await subtree(cookie, epic.id, '?depth=1'))
    const byTitle = Object.fromEntries(issues.map((i) => [i.title, i]))
    expect(byTitle['Epic'].rollup).toEqual({ done: 2, total: 6, estimate: 6 })
    expect(byTitle['S1'].rollup).toEqual({ done: 1, total: 2, estimate: 1 })
    expect(byTitle['S3'].rollup).toEqual({ done: 0, total: 1, estimate: null })
    expect(byTitle['S2'].rollup).toBeNull()
    expect(issues.find((i) => i.id === s1.id)).toBeDefined()
    // The full subtree reports the same figures.
    const full = await body<{ issues: Issue[] }>(await subtree(cookie, epic.id))
    expect(full.issues.find((i) => i.title === 'S1')!.rollup).toEqual(byTitle['S1'].rollup)
  })
})

describe('E15: bad input, unknown ids and archived projects', () => {
  it.each(['0', '-1', '1.5', 'abc', '', '1001', '1e2', ' 1', '01x'])('E15: depth=%j -> 400 with the message', async (value) => {
    const { cookie } = await signUp()
    const { epic } = await tree(cookie)
    const res = await subtree(cookie, epic.id, `?depth=${encodeURIComponent(value)}`)
    expect(res.status).toBe(400)
    expect(await body<ErrBody>(res)).toEqual({ error: 'Depth must be a whole number from 1 to 1000', field: 'depth' })
  })

  it('E15: depth=1 and depth=1000 are accepted', async () => {
    const { cookie } = await signUp()
    const { epic } = await tree(cookie)
    expect((await subtree(cookie, epic.id, '?depth=1')).status).toBe(200)
    expect((await subtree(cookie, epic.id, '?depth=1000')).status).toBe(200)
  })

  it('E15: an unknown id and a malformed id -> 404 Not found', async () => {
    const { cookie } = await signUp()
    for (const id of [UNKNOWN, 'not-a-uuid']) {
      const res = await subtree(cookie, id)
      expect(res.status).toBe(404)
      expect(await body<ErrBody>(res)).toEqual({ error: 'Not found' })
    }
  })

  it('E15: a bad depth on an unknown id -> still a refusal (400 or 404, never 500)', async () => {
    const { cookie } = await signUp()
    expect([400, 404]).toContain((await subtree(cookie, UNKNOWN, '?depth=0')).status)
  })

  it('E15: an archived project -> 200', async () => {
    const { cookie } = await signUp()
    const { epic } = await tree(cookie)
    expect((await archiveProject(cookie, await defaultProjectId())).status).toBe(200)
    const res = await subtree(cookie, epic.id)
    expect(res.status).toBe(200)
    expect(await titles(res)).toHaveLength(7)
  })

  it('E15: no session -> 401', async () => {
    const { cookie } = await signUp()
    const { epic } = await tree(cookie)
    expect((await api(`/api/issues/${epic.id}/subtree`)).status).toBe(401)
  })
})
