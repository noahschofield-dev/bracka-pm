import { eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../db/index.ts'
import { user } from '../db/schema.ts'
import { api, body, closeDatabase, resetDatabase, signUp } from '../test/helpers.ts'

beforeEach(resetDatabase)
afterAll(closeDatabase)

describe('GET /api/users', () => {
  it('E1: 401 without a session', async () => {
    const res = await api('/api/users')
    expect(res.status).toBe(401)
    expect(await body(res)).toEqual({ error: 'Unauthorized' })
  })

  it('E2: every user, with exactly id, name and email', async () => {
    const a = await signUp('zed Last')
    await signUp('Ada First')
    const res = await api('/api/users', { cookie: a.cookie })
    expect(res.status).toBe(200)
    const { users } = await body<{ users: Record<string, unknown>[] }>(res)
    expect(users).toHaveLength(2)
    for (const u of users) expect(Object.keys(u).sort()).toEqual(['email', 'id', 'name'])
  })

  it('E2: sorted by name case-insensitively, then email', async () => {
    const { cookie } = await signUp('bob')
    await signUp('Alice')
    await signUp('Carl')
    await signUp('alice')
    const { users } = await body<{ users: { name: string; email: string }[] }>(
      await api('/api/users', { cookie }),
    )
    expect(users.map((u) => u.name.toLowerCase())).toEqual(['alice', 'alice', 'bob', 'carl'])
    const alices = users.filter((u) => u.name.toLowerCase() === 'alice').map((u) => u.email)
    expect(alices).toEqual([...alices].sort())
  })
})

describe('E28 (users directory sanity)', () => {
  it('a deleted user is no longer listed', async () => {
    const a = await signUp('One')
    const b = await signUp('Two')
    await db.delete(user).where(eq(user.email, b.email))
    const { users } = await body<{ users: unknown[] }>(await api('/api/users', { cookie: a.cookie }))
    expect(users).toHaveLength(1)
  })
})
