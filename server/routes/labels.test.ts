import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../db/index.ts'
import { label } from '../db/schema.ts'
import { api, body, closeDatabase, defaultProjectId, resetDatabase, signUp } from '../test/helpers.ts'
import { createIssue, send } from '../test/tree-helpers.ts'

beforeEach(resetDatabase)
afterAll(closeDatabase)

describe('GET /api/labels', () => {
  it('E1: 401 without a session', async () => {
    const res = await api('/api/labels')
    expect(res.status).toBe(401)
    expect(await body(res)).toEqual({ error: 'Unauthorized' })
  })

  it('lists labels sorted case-insensitively', async () => {
    const { cookie } = await signUp()
    await createIssue(cookie, { title: 'A', labels: ['beta', 'Alpha', 'Zed', 'apple'] })
    const res = await api('/api/labels', { cookie })
    expect(res.status).toBe(200)
    expect(await body(res)).toEqual({ labels: ['Alpha', 'apple', 'beta', 'Zed'] })
  })

  it('E15: clearing an issue labels keeps the label rows', async () => {
    const { cookie } = await signUp()
    const issue = await createIssue(cookie, { title: 'A', labels: ['Keep', 'api'] })
    const res = await api(`/api/issues/${issue.id}`, { ...send('PATCH', { labels: [] }), cookie })
    expect(res.status).toBe(200)
    expect((await body<{ issue: { labels: string[] } }>(res)).issue.labels).toEqual([])
    expect(await body(await api('/api/labels', { cookie }))).toEqual({ labels: ['api', 'Keep'] })
  })

  it('E16: two concurrent creates with the same new label both succeed with one label row', async () => {
    const { cookie } = await signUp()
    const projectId = await defaultProjectId()
    const results = await Promise.all(
      [1, 2, 3].map((n) =>
        api('/api/issues', { ...send('POST', { projectId, title: `T${n}`, labels: ['Urgent'] }), cookie }),
      ),
    )
    expect(results.map((r) => r.status)).toEqual([201, 201, 201])
    expect(await db.select().from(label)).toHaveLength(1)
  })
})
