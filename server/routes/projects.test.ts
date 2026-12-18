import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { PROJECT_KEY_MESSAGE } from '../../shared/project.ts'
import type { Project } from '../../shared/project.ts'
import { api, body, closeDatabase, defaultProjectId, resetDatabase, signUp } from '../test/helpers.ts'
import {
  archiveProject,
  byKey,
  createProject,
  listProjects,
  patchProject,
  restoreProject,
} from '../test/project-helpers.ts'
import { createIssue, send, type ErrBody } from '../test/tree-helpers.ts'

beforeEach(resetDatabase)
afterAll(closeDatabase)

const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000'
const post = (cookie: string, payload: unknown) => api('/api/projects', { ...send('POST', payload), cookie })

describe('E5: projects routes need a session', () => {
  const calls: [string, string][] = [
    ['GET', '/api/projects'],
    ['POST', '/api/projects'],
    ['PATCH', `/api/projects/${UNKNOWN_ID}`],
    ['POST', `/api/projects/${UNKNOWN_ID}/archive`],
    ['POST', `/api/projects/${UNKNOWN_ID}/restore`],
  ]
  for (const [method, path] of calls) {
    it(`E5: ${method} ${path} returns 401`, async () => {
      const res = await api(path, { method, body: method === 'GET' ? undefined : '{}' })
      expect(res.status).toBe(401)
    })
  }
})

describe('projects: happy path', () => {
  it('lists the seeded Bracka project', async () => {
    const { cookie } = await signUp()
    const projects = await listProjects(cookie)
    expect(projects).toHaveLength(1)
    expect(projects[0]).toMatchObject({
      name: 'Bracka',
      key: 'BRK',
      icon: 'folder',
      color: '#4f46e5',
      description: null,
      archivedAt: null,
      previousKeys: [],
    })
  })

  it('creates a project with defaults, then edits and lists it', async () => {
    const { cookie } = await signUp()
    const res = await post(cookie, { name: '  Operations  ', key: 'ops', description: '  Run things  ' })
    expect(res.status).toBe(201)
    const { project } = await body<{ project: Project }>(res)
    expect(project).toMatchObject({
      name: 'Operations',
      key: 'OPS',
      description: 'Run things',
      icon: 'folder',
      color: '#4f46e5',
      archivedAt: null,
      previousKeys: [],
    })

    const patched = await patchProject(cookie, project.id, { name: 'Ops', color: '#AABBCC', description: null, icon: 'bug' })
    expect(patched.status).toBe(200)
    expect((await body<{ project: Project }>(patched)).project).toMatchObject({
      name: 'Ops',
      color: '#aabbcc',
      description: null,
      icon: 'bug',
    })
    expect((await listProjects(cookie)).map((p) => p.key)).toEqual(['BRK', 'OPS'])
  })

  it('lists projects ordered by name (case-insensitive), then key', async () => {
    const { cookie } = await signUp()
    await createProject(cookie, { name: 'alpha', key: 'ZZ' })
    await createProject(cookie, { name: 'Alpha', key: 'AA' })
    await createProject(cookie, { name: 'Zed', key: 'ZED' })
    expect((await listProjects(cookie)).map((p) => `${p.name}:${p.key}`)).toEqual([
      'Alpha:AA',
      'alpha:ZZ',
      'Bracka:BRK',
      'Zed:ZED',
    ])
  })

  it('a blank description is stored as null', async () => {
    const { cookie } = await signUp()
    const res = await post(cookie, { name: 'Ops', key: 'OPS', description: '   ' })
    expect((await body<{ project: Project }>(res)).project.description).toBeNull()
  })
})

describe('E6: key format', () => {
  for (const key of ['a', '1AB', 'AB-C', 'ABCDEFGHIJK', '', '   ']) {
    it(`E6: key ${JSON.stringify(key)} -> 400 on key`, async () => {
      const { cookie } = await signUp()
      const res = await post(cookie, { name: 'Ops', key })
      expect(res.status).toBe(400)
      expect(await body<ErrBody>(res)).toEqual({ error: PROJECT_KEY_MESSAGE, field: 'key' })
    })
  }

  it('E6: a missing key -> 400 on key', async () => {
    const { cookie } = await signUp()
    const res = await post(cookie, { name: 'Ops' })
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).field).toBe('key')
  })

  it('E6: " ops " is stored as OPS', async () => {
    const { cookie } = await signUp()
    expect((await createProject(cookie, { name: 'Ops', key: ' ops ' })).key).toBe('OPS')
  })

  it('E6: a 10-character key and a 2-character key are allowed', async () => {
    const { cookie } = await signUp()
    expect((await createProject(cookie, { name: 'Long', key: 'ABCDEFGHIJ' })).key).toBe('ABCDEFGHIJ')
    expect((await createProject(cookie, { name: 'Short', key: 'a1' })).key).toBe('A1')
  })

  it('E6: a bad key on PATCH -> 400 on key, nothing changed', async () => {
    const { cookie } = await signUp()
    const id = await defaultProjectId()
    const res = await patchProject(cookie, id, { key: 'x' })
    expect(res.status).toBe(400)
    expect(await body<ErrBody>(res)).toEqual({ error: PROJECT_KEY_MESSAGE, field: 'key' })
    expect((await listProjects(cookie))[0].key).toBe('BRK')
  })
})

describe('E7: key used by another project', () => {
  it('E7: create with a key in use, in any letter case -> 400 naming that project', async () => {
    const { cookie } = await signUp()
    for (const key of ['BRK', 'brk', 'Brk']) {
      const res = await post(cookie, { name: 'Other', key })
      expect(res.status).toBe(400)
      expect(await body<ErrBody>(res)).toEqual({ error: 'The key "BRK" is already used by Bracka.', field: 'key' })
    }
    expect(await listProjects(cookie)).toHaveLength(1)
  })

  it('E7: PATCH to another project\'s key -> 400', async () => {
    const { cookie } = await signUp()
    const ops = await createProject(cookie, { name: 'Operations', key: 'OPS' })
    const res = await patchProject(cookie, ops.id, { key: 'brk' })
    expect(res.status).toBe(400)
    expect(await body<ErrBody>(res)).toEqual({ error: 'The key "BRK" is already used by Bracka.', field: 'key' })
  })
})

describe('E8: key retired by another project', () => {
  it('E8: create and PATCH with a retired key -> 400 "used to belong to"', async () => {
    const { cookie } = await signUp()
    const brk = await defaultProjectId()
    await patchProject(cookie, brk, { key: 'NEW' })
    const message = 'The key "BRK" used to belong to Bracka, and its old links still use it. Choose another key.'

    const create = await post(cookie, { name: 'Other', key: 'brk' })
    expect(create.status).toBe(400)
    expect(await body<ErrBody>(create)).toEqual({ error: message, field: 'key' })

    const ops = await createProject(cookie, { name: 'Operations', key: 'OPS' })
    const patch = await patchProject(cookie, ops.id, { key: 'BRK' })
    expect(patch.status).toBe(400)
    expect(await body<ErrBody>(patch)).toEqual({ error: message, field: 'key' })
    expect((await listProjects(cookie)).find((p) => p.id === ops.id)?.key).toBe('OPS')
  })
})

describe('E9: key changes and aliases', () => {
  it('E9: BRK -> NEW -> BRK is allowed; NEW is the only alias; both resolve', async () => {
    const { cookie } = await signUp()
    const id = await defaultProjectId()
    const issue = await createIssue(cookie, { title: 'One' })

    const first = await patchProject(cookie, id, { key: 'new' })
    expect(first.status).toBe(200)
    const afterFirst = (await body<{ project: Project }>(first)).project
    expect(afterFirst.key).toBe('NEW')
    expect(afterFirst.previousKeys).toEqual(['BRK'])

    const second = await patchProject(cookie, id, { key: 'BRK' })
    expect(second.status).toBe(200)
    const afterSecond = (await body<{ project: Project }>(second)).project
    expect(afterSecond.key).toBe('BRK')
    expect(afterSecond.previousKeys).toEqual(['NEW'])

    for (const key of ['BRK-1', 'NEW-1']) {
      const res = await byKey(cookie, key)
      expect(res.status).toBe(200)
      const found = (await body<{ issue: { id: string; key: string } }>(res)).issue
      expect(found.id).toBe(issue.id)
      expect(found.key).toBe('BRK-1')
    }
  })

  it('E9: previousKeys are sorted', async () => {
    const { cookie } = await signUp()
    const id = await defaultProjectId()
    await patchProject(cookie, id, { key: 'ZED' })
    await patchProject(cookie, id, { key: 'ALPHA' })
    const project = (await listProjects(cookie))[0]
    expect(project.key).toBe('ALPHA')
    expect(project.previousKeys).toEqual(['BRK', 'ZED'])
  })
})

describe('E10: same key', () => {
  it('E10: PATCH with the same key -> 200, no alias', async () => {
    const { cookie } = await signUp()
    const id = await defaultProjectId()
    const res = await patchProject(cookie, id, { key: 'brk', name: 'Bracka 2' })
    expect(res.status).toBe(200)
    expect((await body<{ project: Project }>(res)).project).toMatchObject({
      key: 'BRK',
      name: 'Bracka 2',
      previousKeys: [],
    })
  })
})

describe('E11: validation', () => {
  const cases: [string, unknown, string][] = [
    ['blank name', { name: '   ', key: 'OPS' }, 'name'],
    ['101-character name', { name: 'n'.repeat(101), key: 'OPS' }, 'name'],
    ['2001-character description', { name: 'Ops', key: 'OPS', description: 'd'.repeat(2001) }, 'description'],
    ['unknown icon', { name: 'Ops', key: 'OPS', icon: 'not-an-icon' }, 'icon'],
    ['bad color', { name: 'Ops', key: 'OPS', color: 'red' }, 'color'],
    ['3-digit color', { name: 'Ops', key: 'OPS', color: '#fff' }, 'color'],
  ]
  for (const [label, payload, field] of cases) {
    it(`E11: create with ${label} -> 400 on ${field}`, async () => {
      const { cookie } = await signUp()
      const res = await post(cookie, payload)
      expect(res.status).toBe(400)
      expect((await body<ErrBody>(res)).field).toBe(field)
      expect(await listProjects(cookie)).toHaveLength(1)
    })
  }

  it('E11: the boundary values 100 and 2000 are accepted', async () => {
    const { cookie } = await signUp()
    const res = await post(cookie, { name: 'n'.repeat(100), key: 'OPS', description: 'd'.repeat(2000) })
    expect(res.status).toBe(201)
  })

  it('E11: PATCH with bad fields -> 400 with the field', async () => {
    const { cookie } = await signUp()
    const id = await defaultProjectId()
    expect((await body<ErrBody>(await patchProject(cookie, id, { name: ' ' }))).field).toBe('name')
    expect((await body<ErrBody>(await patchProject(cookie, id, { color: 'x' }))).field).toBe('color')
    expect((await body<ErrBody>(await patchProject(cookie, id, { icon: 'nope' }))).field).toBe('icon')
    expect((await body<ErrBody>(await patchProject(cookie, id, { description: 'd'.repeat(2001) }))).field).toBe('description')
  })

  it('E11: an empty PATCH -> 400 "Nothing to update" with no field', async () => {
    const { cookie } = await signUp()
    const res = await patchProject(cookie, await defaultProjectId(), {})
    expect(res.status).toBe(400)
    const b = await body<ErrBody>(res)
    expect(b.error).toBe('Nothing to update')
    expect(b.field).toBeUndefined()
  })

  it('E11: a malformed JSON body -> 400', async () => {
    const { cookie } = await signUp()
    const res = await api('/api/projects', { method: 'POST', body: 'not json', cookie })
    expect(res.status).toBe(400)
  })
})

describe('E12: unknown or malformed ids', () => {
  for (const id of [UNKNOWN_ID, 'not-a-uuid']) {
    for (const [method, suffix] of [['PATCH', ''], ['POST', '/archive'], ['POST', '/restore']] as const) {
      it(`E12: ${method} /api/projects/${id}${suffix} -> 404`, async () => {
        const { cookie } = await signUp()
        const res = await api(`/api/projects/${id}${suffix}`, { ...send(method, method === 'PATCH' ? { name: 'x' } : undefined), cookie })
        expect(res.status).toBe(404)
        expect(await body<ErrBody>(res)).toEqual({ error: 'Not found' })
      })
    }
  }
})

describe('E13: one shared workspace', () => {
  it('E13: two users see and can edit the same projects', async () => {
    const a = await signUp('Ada')
    const b = await signUp('Bob')
    const ops = await createProject(a.cookie, { name: 'Operations', key: 'OPS' })
    expect((await listProjects(b.cookie)).map((p) => p.key)).toContain('OPS')
    const res = await patchProject(b.cookie, ops.id, { name: 'Renamed by Bob' })
    expect(res.status).toBe(200)
    expect((await listProjects(a.cookie)).find((p) => p.id === ops.id)?.name).toBe('Renamed by Bob')
    expect((await archiveProject(b.cookie, ops.id)).status).toBe(200)
    expect((await restoreProject(a.cookie, ops.id)).status).toBe(200)
  })
})

describe('E14: concurrent creates with the same key', () => {
  it('E14: one 201 and one 400, never a 500', async () => {
    const { cookie } = await signUp()
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) => post(cookie, { name: `P${i}`, key: 'RACE' })),
    )
    const statuses = results.map((r) => r.status).sort()
    expect(statuses).toEqual([201, 400, 400, 400, 400, 400])
    expect((await listProjects(cookie)).filter((p) => p.key === 'RACE')).toHaveLength(1)
  })
})

describe('E15: archive and restore', () => {
  it('E15: PATCH on an archived project -> 400 archived message', async () => {
    const { cookie } = await signUp()
    const ops = await createProject(cookie, { name: 'Operations', key: 'OPS' })
    expect((await archiveProject(cookie, ops.id)).status).toBe(200)
    const res = await patchProject(cookie, ops.id, { name: 'Nope' })
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).error).toBe("Operations is archived, so it can't be changed. Restore it first.")
    expect((await listProjects(cookie)).find((p) => p.id === ops.id)?.name).toBe('Operations')
  })

  it('E15: archiving twice keeps the first archivedAt; restoring twice is unchanged', async () => {
    const { cookie } = await signUp()
    const ops = await createProject(cookie, { name: 'Operations', key: 'OPS' })
    const first = (await body<{ project: Project }>(await archiveProject(cookie, ops.id))).project
    expect(first.archivedAt).not.toBeNull()
    await new Promise((r) => setTimeout(r, 15))
    const secondRes = await archiveProject(cookie, ops.id)
    expect(secondRes.status).toBe(200)
    expect((await body<{ project: Project }>(secondRes)).project.archivedAt).toBe(first.archivedAt)

    const restored = await restoreProject(cookie, ops.id)
    expect(restored.status).toBe(200)
    const r1 = (await body<{ project: Project }>(restored)).project
    expect(r1.archivedAt).toBeNull()
    const again = await restoreProject(cookie, ops.id)
    expect(again.status).toBe(200)
    expect((await body<{ project: Project }>(again)).project).toEqual(r1)
  })

  it('E15: a restored project can be edited again; archived projects stay in the list', async () => {
    const { cookie } = await signUp()
    const ops = await createProject(cookie, { name: 'Operations', key: 'OPS' })
    await archiveProject(cookie, ops.id)
    expect((await listProjects(cookie)).find((p) => p.id === ops.id)?.archivedAt).not.toBeNull()
    await restoreProject(cookie, ops.id)
    expect((await patchProject(cookie, ops.id, { name: 'Back' })).status).toBe(200)
  })

  it('E15: an archived project\'s key can still not be taken by another project', async () => {
    const { cookie } = await signUp()
    const ops = await createProject(cookie, { name: 'Operations', key: 'OPS' })
    await archiveProject(cookie, ops.id)
    expect((await post(cookie, { name: 'Other', key: 'OPS' })).status).toBe(400)
  })
})

describe('E19: creating an issue does not change the project updatedAt', () => {
  it('E19: updatedAt is identical before and after creating issues', async () => {
    const { cookie } = await signUp()
    const ops = await createProject(cookie, { name: 'Operations', key: 'OPS' })
    await new Promise((r) => setTimeout(r, 15))
    await createIssue(cookie, { title: 'First', projectId: ops.id })
    await createIssue(cookie, { title: 'Second', projectId: ops.id })
    const after = (await listProjects(cookie)).find((p) => p.id === ops.id)!
    expect(after.updatedAt).toBe(ops.updatedAt)
  })
})
