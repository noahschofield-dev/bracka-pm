import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { Issue } from '../../shared/issue.ts'
import { api, body, closeDatabase, resetDatabase, signUp } from '../test/helpers.ts'

beforeEach(resetDatabase)
afterAll(closeDatabase)

const json = (body: unknown) => ({ method: 'POST', body: JSON.stringify(body) })

describe('/api/issues', () => {
  it('rejects requests without a session', async () => {
    const res = await api('/api/issues')
    expect(res.status).toBe(401)
  })

  it('creates an issue and lists it', async () => {
    const { cookie } = await signUp()

    const created = await api('/api/issues', { ...json({ title: '  Fix login  ' }), cookie })
    expect(created.status).toBe(201)
    const { issue } = await body<{ issue: Issue }>(created)
    expect(issue).toMatchObject({ number: 1, title: 'Fix login', status: 'todo', description: null })

    const list = await api('/api/issues', { cookie })
    expect((await body<{ issues: Issue[] }>(list)).issues).toHaveLength(1)
  })

  it('rejects an empty title', async () => {
    const { cookie } = await signUp()
    const res = await api('/api/issues', { ...json({ title: '   ' }), cookie })
    expect(res.status).toBe(400)
    expect((await body<{ error: string }>(res)).error).toBe('Title is required')
  })

  it('moves an issue to another status', async () => {
    const { cookie } = await signUp()
    const { issue } = await body<{ issue: Issue }>(await api('/api/issues', { ...json({ title: 'Ship it' }), cookie }))

    const res = await api(`/api/issues/${issue.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'done' }),
      cookie,
    })
    expect(res.status).toBe(200)
    expect((await body<{ issue: Issue }>(res)).issue.status).toBe('done')
  })

  it('returns 404 for an id that is not a UUID', async () => {
    const { cookie } = await signUp()
    const res = await api('/api/issues/not-a-uuid', { method: 'PATCH', body: '{"status":"done"}', cookie })
    expect(res.status).toBe(404)
  })
})
