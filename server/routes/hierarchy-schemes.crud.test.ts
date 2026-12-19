// Hierarchy schemes API: E4 to E14 and E17 of the "Hierarchy schemes per project" spec.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { Hierarchy, HierarchyScheme } from '../../shared/hierarchy.ts'
import { api, body, closeDatabase, defaultSchemeId, resetDatabase, signUp } from '../test/helpers.ts'
import { archiveProject, createProject } from '../test/project-helpers.ts'
import { addType, copyOfDefault, flatScheme, levelIds, typeIds } from '../test/scheme-helpers.ts'
import { createIssue, createScheme, getHierarchy, send, type ErrBody } from '../test/tree-helpers.ts'

beforeEach(resetDatabase)
afterAll(closeDatabase)

const UNKNOWN = '00000000-0000-4000-8000-000000000000'
const post = (cookie: string, path: string, payload?: unknown) => api(path, { ...send('POST', payload), cookie })
const patch = (cookie: string, path: string, payload?: unknown) => api(path, { ...send('PATCH', payload), cookie })
const del = (cookie: string, path: string) => api(path, { ...send('DELETE'), cookie })
const scheme = async (res: Response) => (await body<{ scheme: HierarchyScheme }>(res)).scheme
const schemes = async (cookie: string) =>
  (await body<{ schemes: HierarchyScheme[] }>(await api('/api/hierarchy-schemes', { cookie }))).schemes
const shape = (h: Hierarchy) =>
  h.levels.map((l) => ({
    name: l.name,
    position: l.position,
    types: l.types.map((t) => ({ name: t.name, icon: t.icon, color: t.color, position: t.position, isDefault: t.isDefault })),
  }))

describe('schemes API: list and read', () => {
  it('lists the default scheme first, then by name (case-insensitive), with project counts', async () => {
    const { cookie } = await signUp()
    await createScheme(cookie, { name: 'zebra' })
    await createScheme(cookie, { name: 'Alpha' })
    await createScheme(cookie, { name: 'beta' })
    const list = await schemes(cookie)
    expect(list.map((s) => s.name)).toEqual(['Default (Jira-style)', 'Alpha', 'beta', 'zebra'])
    expect(list[0]).toMatchObject({ isDefault: true, projectCount: 1 })
    expect(list.slice(1).every((s) => !s.isDefault && s.projectCount === 0)).toBe(true)
  })

  it('projectCount includes archived projects', async () => {
    const { cookie } = await signUp()
    const flat = await flatScheme(cookie)
    const p = await createProject(cookie, { name: 'Operations', key: 'OPS', schemeId: flat.id })
    await archiveProject(cookie, p.id)
    expect((await schemes(cookie)).find((s) => s.id === flat.id)!.projectCount).toBe(1)
  })
})

describe('E4: authentication and the removed route', () => {
  it('E4: GET /api/hierarchy (the old route) -> 404 with a session', async () => {
    const { cookie } = await signUp()
    expect((await api('/api/hierarchy', { cookie })).status).toBe(404)
    expect((await api('/api/hierarchy/levels', { ...send('POST', { name: 'X', position: 0 }), cookie })).status).toBe(404)
  })

  it('E4: GET /api/hierarchy -> 401 or 404, never the old hierarchy, without a session', async () => {
    const res = await api('/api/hierarchy')
    expect([401, 404]).toContain(res.status)
    expect(await res.text()).not.toContain('levels')
  })

  const id = UNKNOWN
  const calls: [string, string][] = [
    ['GET', `/api/projects/${id}/type-usage`],
    ['POST', `/api/projects/${id}/scheme`],
  ]
  for (const [method, path] of calls) {
    it(`E4: ${method} ${path} -> 401 without a session`, async () => {
      const res = await api(path, { method, body: method === 'POST' ? '{}' : undefined })
      expect(res.status).toBe(401)
      expect(await body<ErrBody>(res)).toEqual({ error: 'Unauthorized' })
    })
  }
})

describe('E5: scheme names', () => {
  it('E5: blank name -> 400 field name (create and rename)', async () => {
    const { cookie } = await signUp()
    const created = await post(cookie, '/api/hierarchy-schemes', { name: '   ' })
    expect(created.status).toBe(400)
    expect(await body<ErrBody>(created)).toMatchObject({ error: 'Name is required', field: 'name' })
    const flat = await flatScheme(cookie)
    const renamed = await patch(cookie, `/api/hierarchy-schemes/${flat.id}`, { name: '' })
    expect(renamed.status).toBe(400)
    expect((await body<ErrBody>(renamed)).field).toBe('name')
  })

  it('E5: 51 characters -> 400 field name, exactly 50 -> 201', async () => {
    const { cookie } = await signUp()
    const long = await post(cookie, '/api/hierarchy-schemes', { name: 'x'.repeat(51) })
    expect(long.status).toBe(400)
    expect(await body<ErrBody>(long)).toMatchObject({ error: 'Name must be 50 characters or fewer', field: 'name' })
    const ok = await post(cookie, '/api/hierarchy-schemes', { name: 'y'.repeat(50) })
    expect(ok.status).toBe(201)
    expect((await scheme(ok)).name).toHaveLength(50)
  })

  it('E5: a duplicate in another letter case or with spaces -> 400 field name, also against the default scheme', async () => {
    const { cookie } = await signUp()
    await createScheme(cookie, { name: 'Support' })
    for (const name of ['support', '  SUPPORT ', 'default (JIRA-style)']) {
      const res = await post(cookie, '/api/hierarchy-schemes', { name })
      expect(res.status, name).toBe(400)
      expect(await body<ErrBody>(res)).toMatchObject({ error: `A hierarchy scheme named "${name.trim()}" already exists.`, field: 'name' })
    }
    expect(await schemes(cookie)).toHaveLength(2) // default + Support
  })

  it('E5: renaming to another scheme\'s name -> 400; to its own name in another case -> 200', async () => {
    const { cookie } = await signUp()
    const a = await createScheme(cookie, { name: 'Support' })
    await createScheme(cookie, { name: 'Billing' })
    const dup = await patch(cookie, `/api/hierarchy-schemes/${a.id}`, { name: 'billing' })
    expect(dup.status).toBe(400)
    expect((await body<ErrBody>(dup)).field).toBe('name')
    const own = await patch(cookie, `/api/hierarchy-schemes/${a.id}`, { name: 'SUPPORT' })
    expect(own.status).toBe(200)
    expect((await scheme(own)).name).toBe('SUPPORT')
  })

  it('E5: the default scheme can be renamed', async () => {
    const { cookie } = await signUp()
    const res = await patch(cookie, `/api/hierarchy-schemes/${await defaultSchemeId()}`, { name: 'Standard work' })
    expect(res.status).toBe(200)
    expect(await scheme(res)).toMatchObject({ name: 'Standard work', isDefault: true })
  })

  it('E5: a malformed copyFromId -> 400 Invalid scheme id', async () => {
    const { cookie } = await signUp()
    const res = await post(cookie, '/api/hierarchy-schemes', { name: 'X', copyFromId: 'nope' })
    expect(res.status).toBe(400)
    expect(await body<ErrBody>(res)).toMatchObject({ error: 'Invalid scheme id', field: 'copyFromId' })
  })
})

describe('E6: an empty scheme', () => {
  it('E6: one level "Standard", one default type "Task", projectCount 0, not the default', async () => {
    const { cookie } = await signUp()
    const res = await post(cookie, '/api/hierarchy-schemes', { name: 'Flat' })
    expect(res.status).toBe(201)
    const s = await scheme(res)
    expect(s).toMatchObject({ name: 'Flat', isDefault: false, projectCount: 0 })
    expect(s.levels).toHaveLength(1)
    expect(s.levels[0]).toMatchObject({ name: 'Standard', position: 0 })
    expect(s.levels[0].types).toHaveLength(1)
    expect(s.levels[0].types[0]).toMatchObject({ name: 'Task', icon: 'check-square', color: '#2563eb', isDefault: true, issueCount: 0 })
  })
})

describe('E7: a copy', () => {
  it('E7: same structure with new ids; never the default', async () => {
    const { cookie } = await signUp()
    const source = await getHierarchy(cookie)
    const copy = await copyOfDefault(cookie, 'Copy of default')
    expect(copy.isDefault).toBe(false)
    expect(copy.projectCount).toBe(0)
    expect(shape(copy)).toEqual(shape(source))
    const sourceIds = new Set([...source.levels.map((l) => l.id), ...source.levels.flatMap((l) => l.types.map((t) => t.id))])
    for (const id of [...copy.levels.map((l) => l.id), ...copy.levels.flatMap((l) => l.types.map((t) => t.id))]) {
      expect(sourceIds.has(id)).toBe(false)
    }
    expect(copy.levels.flatMap((l) => l.types).every((t) => t.issueCount === 0)).toBe(true)
  })

  it('E7: editing the copy never changes the source, and the reverse', async () => {
    const { cookie } = await signUp()
    const before = shape(await getHierarchy(cookie))
    const copy = await copyOfDefault(cookie)
    // Edit the copy.
    const ids = typeIds(copy)
    expect((await patch(cookie, `/api/hierarchy-schemes/${copy.id}/types/${ids.Bug}`, { name: 'Defect', isDefault: true })).status).toBe(200)
    expect((await post(cookie, `/api/hierarchy-schemes/${copy.id}/levels`, { name: 'Theme', position: 0 })).status).toBe(201)
    expect(shape(await getHierarchy(cookie))).toEqual(before)
    // Edit the source.
    const source = await getHierarchy(cookie)
    const copyBefore = shape(await getHierarchy(cookie, copy.id))
    expect((await patch(cookie, `/api/hierarchy-schemes/${await defaultSchemeId()}/types/${typeIds(source).Story}`, { name: 'Feature' })).status).toBe(200)
    expect(shape(await getHierarchy(cookie, copy.id))).toEqual(copyBefore)
  })

  it('E7: a copy of an empty scheme is also empty and independent', async () => {
    const { cookie } = await signUp()
    const flat = await flatScheme(cookie)
    const copy = await createScheme(cookie, { name: 'Flat 2', copyFromId: flat.id })
    expect(shape(copy)).toEqual(shape(flat))
  })
})

describe('E8: unknown ids', () => {
  it('E8: unknown copyFromId -> 400 Scheme not found, field copyFromId; nothing created', async () => {
    const { cookie } = await signUp()
    const res = await post(cookie, '/api/hierarchy-schemes', { name: 'X', copyFromId: UNKNOWN })
    expect(res.status).toBe(400)
    expect(await body<ErrBody>(res)).toMatchObject({ error: 'Scheme not found', field: 'copyFromId' })
    expect(await schemes(cookie)).toHaveLength(1)
  })

  it('E8: unknown or malformed scheme id in the path -> 404 Not found (every method)', async () => {
    const { cookie } = await signUp()
    for (const id of [UNKNOWN, 'not-a-uuid']) {
      const base = `/api/hierarchy-schemes/${id}`
      const calls: [string, string, unknown][] = [
        ['GET', base, undefined],
        ['PATCH', base, { name: 'X' }],
        ['DELETE', base, undefined],
        ['POST', `${base}/levels`, { name: 'X', position: 0 }],
        ['POST', `${base}/types`, { levelId: UNKNOWN, name: 'X', icon: 'flag', color: '#2563eb' }],
        ['PATCH', `${base}/levels/${UNKNOWN}`, { name: 'X' }],
        ['DELETE', `${base}/types/${UNKNOWN}`, undefined],
      ]
      for (const [method, path, payload] of calls) {
        const res = await api(path, { ...send(method, payload), cookie })
        expect(res.status, `${method} ${path}`).toBe(404)
        expect(await body<ErrBody>(res)).toEqual({ error: 'Not found' })
      }
    }
  })
})

describe('E9: deleting a scheme', () => {
  it('E9: the default scheme -> 400 with its name; still there', async () => {
    const { cookie } = await signUp()
    const res = await del(cookie, `/api/hierarchy-schemes/${await defaultSchemeId()}`)
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).error).toBe(`Can't delete "Default (Jira-style)" because it's the default scheme.`)
    expect(await schemes(cookie)).toHaveLength(1)
  })

  it('E9: used only by an archived project -> 400 naming it as archived', async () => {
    const { cookie } = await signUp()
    const flat = await flatScheme(cookie)
    const p = await createProject(cookie, { name: 'Support', key: 'SUP', schemeId: flat.id })
    await archiveProject(cookie, p.id)
    const res = await del(cookie, `/api/hierarchy-schemes/${flat.id}`)
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).error).toBe(`Can't delete "Flat": it's used by Support (archived). Switch them to another scheme first.`)
    expect((await schemes(cookie)).some((s) => s.id === flat.id)).toBe(true)
  })

  it('E9: used by more than five projects -> five names, then ", and N more"', async () => {
    const { cookie } = await signUp()
    const flat = await flatScheme(cookie)
    for (const n of [1, 2, 3, 4, 5, 6, 7]) await createProject(cookie, { name: `Project ${n}`, key: `PR${n}`, schemeId: flat.id })
    const res = await del(cookie, `/api/hierarchy-schemes/${flat.id}`)
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).error).toBe(
      `Can't delete "Flat": it's used by Project 1, Project 2, Project 3, Project 4, Project 5, and 2 more. Switch them to another scheme first.`,
    )
  })

  it('E9: an unused scheme -> 200 { ok: true }; its levels and types are gone', async () => {
    const { cookie } = await signUp()
    const copy = await copyOfDefault(cookie)
    const res = await del(cookie, `/api/hierarchy-schemes/${copy.id}`)
    expect(res.status).toBe(200)
    expect(await body(res)).toEqual({ ok: true })
    expect((await api(`/api/hierarchy-schemes/${copy.id}`, { cookie })).status).toBe(404)
    // The old level and type ids are gone, and the default scheme is untouched.
    const { db } = await import('../db/index.ts')
    const { hierarchyLevel, issueType } = await import('../db/schema.ts')
    expect(await db.select().from(hierarchyLevel)).toHaveLength(3)
    expect(await db.select().from(issueType)).toHaveLength(5)
    expect(await schemes(cookie)).toHaveLength(1)
  })

  it('E9: after the project moved to another scheme the old one can be deleted', async () => {
    const { cookie } = await signUp()
    const flat = await flatScheme(cookie)
    const p = await createProject(cookie, { name: 'Support', key: 'SUP', schemeId: flat.id })
    expect((await del(cookie, `/api/hierarchy-schemes/${flat.id}`)).status).toBe(400)
    expect((await post(cookie, `/api/projects/${p.id}/scheme`, { schemeId: await defaultSchemeId() })).status).toBe(200)
    expect((await del(cookie, `/api/hierarchy-schemes/${flat.id}`)).status).toBe(200)
  })
})

describe('E10: concurrency', () => {
  it('E10: two concurrent creates with the same name -> one 201 and one 400', async () => {
    const { cookie } = await signUp()
    const calls = [0, 1].map(() => post(cookie, '/api/hierarchy-schemes', { name: 'Race' }))
    const statuses = (await Promise.all(calls)).map((r) => r.status).sort()
    expect(statuses).toEqual([201, 400])
    expect((await schemes(cookie)).filter((s) => s.name === 'Race')).toHaveLength(1)
  })

  it('E10: deleting a scheme while creating a project on it -> never a 500, never a project without a scheme', async () => {
    const { cookie } = await signUp()
    for (let round = 0; round < 5; round++) {
      const flat = await createScheme(cookie, { name: `Race ${round}` })
      const [deleted, created] = await Promise.all([
        del(cookie, `/api/hierarchy-schemes/${flat.id}`),
        post(cookie, '/api/projects', { name: `Race project ${round}`, key: `RC${round}`, schemeId: flat.id }),
      ])
      expect([200, 400]).toContain(deleted.status)
      expect([201, 400]).toContain(created.status)
      // Exactly one of the two wins: the scheme is gone (project refused) or the project uses it (delete refused).
      if (deleted.status === 200) expect(created.status).toBe(400)
      else expect(created.status).toBe(201)
    }
    const projects = (await body<{ projects: { schemeId: string }[] }>(await api('/api/projects', { cookie }))).projects
    const ids = new Set((await schemes(cookie)).map((s) => s.id))
    for (const p of projects) expect(ids.has(p.schemeId)).toBe(true)
  })
})

describe('E11: names are unique within a scheme only', () => {
  it('E11: the same level and type names in two schemes are allowed (a copy has them all)', async () => {
    const { cookie } = await signUp()
    const copy = await copyOfDefault(cookie)
    const defaults = await getHierarchy(cookie)
    expect(shape(copy)).toEqual(shape(defaults))
    // Add a level and a type with names that exist in the other scheme.
    const flat = await flatScheme(cookie)
    expect((await post(cookie, `/api/hierarchy-schemes/${flat.id}/levels`, { name: 'Epic', position: 0 })).status).toBe(201)
    const h = await getHierarchy(cookie, flat.id)
    expect((await post(cookie, `/api/hierarchy-schemes/${flat.id}/types`, { levelId: levelIds(h).Epic, name: 'Bug', icon: 'bug', color: '#dc2626' })).status).toBe(201)
  })

  it('E11: duplicates within one scheme -> 400, as today (level and type)', async () => {
    const { cookie } = await signUp()
    const copy = await copyOfDefault(cookie)
    const base = `/api/hierarchy-schemes/${copy.id}`
    const level = await post(cookie, `${base}/levels`, { name: 'epic', position: 0 })
    expect(level.status).toBe(400)
    expect((await body<ErrBody>(level)).field).toBe('name')
    const type = await post(cookie, `${base}/types`, { levelId: levelIds(copy).Epic, name: 'bug', icon: 'bug', color: '#dc2626' })
    expect(type.status).toBe(400)
    expect((await body<ErrBody>(type)).field).toBe('name')
    expect(shape(await getHierarchy(cookie, copy.id))).toEqual(shape(copy))
  })
})

describe('E12: "Make default" is per scheme', () => {
  it('E12: making Bug the default in scheme B leaves scheme A\'s default type alone, and the reverse', async () => {
    const { cookie } = await signUp()
    const b = await copyOfDefault(cookie)
    const res = await patch(cookie, `/api/hierarchy-schemes/${b.id}/types/${typeIds(b).Bug}`, { isDefault: true })
    expect(res.status).toBe(200)
    const defaultsOf = (h: Hierarchy) => h.levels.flatMap((l) => l.types).filter((t) => t.isDefault).map((t) => t.name)
    expect(defaultsOf(await getHierarchy(cookie, b.id))).toEqual(['Bug'])
    expect(defaultsOf(await getHierarchy(cookie))).toEqual(['Task'])
    const a = await getHierarchy(cookie)
    await patch(cookie, `/api/hierarchy-schemes/${await defaultSchemeId()}/types/${typeIds(a).Story}`, { isDefault: true })
    expect(defaultsOf(await getHierarchy(cookie))).toEqual(['Story'])
    expect(defaultsOf(await getHierarchy(cookie, b.id))).toEqual(['Bug'])
  })
})

describe('E13: link checks only look at the scheme being edited', () => {
  it('E13: reordering, inserting and moving in B is never blocked by links in A', async () => {
    const { cookie } = await signUp()
    const a = await getHierarchy(cookie)
    const ids = typeIds(a)
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const story = await createIssue(cookie, { title: 'Story', typeId: ids.Story, parentId: epic.id })
    await createIssue(cookie, { title: 'Sub', typeId: ids['Sub-task'], parentId: story.id })

    const b = await copyOfDefault(cookie)
    const base = `/api/hierarchy-schemes/${b.id}`
    const bl = levelIds(b)
    const bt = typeIds(b)
    // Insert a level between Epic and Standard.
    expect((await post(cookie, `${base}/levels`, { name: 'Middle', position: 1 })).status).toBe(201)
    // Move a level.
    expect((await patch(cookie, `${base}/levels/${bl['Sub-task']}`, { position: 0 })).status).toBe(200)
    // Move a type to another level, and reorder.
    expect((await patch(cookie, `${base}/types/${bt.Story}`, { levelId: bl.Epic })).status).toBe(200)
    expect((await patch(cookie, `${base}/types/${bt.Bug}`, { position: 0 })).status).toBe(200)
    // A is as it was, and its links survive.
    expect(shape(await getHierarchy(cookie))).toEqual(shape(a))
  })

  it('E13: the same edits in A are still refused by A\'s own links', async () => {
    const { cookie } = await signUp()
    const a = await getHierarchy(cookie)
    const ids = typeIds(a)
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    await createIssue(cookie, { title: 'Story', typeId: ids.Story, parentId: epic.id })
    await copyOfDefault(cookie)
    const base = `/api/hierarchy-schemes/${await defaultSchemeId()}`
    const res = await post(cookie, `${base}/levels`, { name: 'Middle', position: 1 })
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).conflicts?.count).toBe(1)
    const move = await patch(cookie, `${base}/levels/${levelIds(a).Epic}`, { position: 1 })
    expect(move.status).toBe(400)
  })
})

describe('E14: ids of another scheme', () => {
  it('E14: a level or type id of A under B\'s path -> 404; a levelId of A in B\'s body -> 400', async () => {
    const { cookie } = await signUp()
    const a = await getHierarchy(cookie)
    const b = await copyOfDefault(cookie)
    const base = `/api/hierarchy-schemes/${b.id}`
    const aLevel = levelIds(a).Epic
    const aType = typeIds(a).Bug
    for (const [method, path, payload] of [
      ['PATCH', `${base}/levels/${aLevel}`, { name: 'Renamed' }],
      ['DELETE', `${base}/levels/${aLevel}`, undefined],
      ['PATCH', `${base}/types/${aType}`, { name: 'Renamed' }],
      ['PATCH', `${base}/types/${aType}`, { isDefault: true }],
      ['DELETE', `${base}/types/${aType}`, undefined],
    ] as [string, string, unknown][]) {
      const res = await api(path, { ...send(method, payload), cookie })
      expect(res.status, `${method} ${path}`).toBe(404)
      expect(await body<ErrBody>(res)).toEqual({ error: 'Not found' })
    }
    const create = await post(cookie, `${base}/types`, { levelId: aLevel, name: 'Odd', icon: 'flag', color: '#2563eb' })
    expect(create.status).toBe(400)
    expect(await body<ErrBody>(create)).toMatchObject({ error: 'Level not found', field: 'levelId' })
    const move = await patch(cookie, `${base}/types/${typeIds(b).Bug}`, { levelId: aLevel })
    expect(move.status).toBe(400)
    expect(await body<ErrBody>(move)).toMatchObject({ error: 'Level not found', field: 'levelId' })
    // Nothing changed anywhere.
    expect(shape(await getHierarchy(cookie))).toEqual(shape(a))
    expect(shape(await getHierarchy(cookie, b.id))).toEqual(shape(a))
  })
})

describe('E17: a shared scheme lists conflicts from every project that uses it', () => {
  it('E17: a refused type delete lists items of both projects, with their own keys', async () => {
    const { cookie } = await signUp()
    const shared = await copyOfDefault(cookie, 'Shared')
    const ids = typeIds(shared)
    const one = await createProject(cookie, { name: 'Alpha', key: 'ALP', schemeId: shared.id })
    const two = await createProject(cookie, { name: 'Bravo', key: 'BRV', schemeId: shared.id })
    await createIssue(cookie, { title: 'Bug A', typeId: ids.Bug, projectId: one.id })
    await createIssue(cookie, { title: 'Bug B', typeId: ids.Bug, projectId: two.id })
    const res = await del(cookie, `/api/hierarchy-schemes/${shared.id}/types/${ids.Bug}`)
    expect(res.status).toBe(400)
    const b = await body<ErrBody>(res)
    expect(b.conflicts?.count).toBe(2)
    expect(b.conflicts?.issues.map((i) => i.key).sort()).toEqual(['ALP-1', 'BRV-1'])
  })

  it('E17: a refused level move lists the child items from both projects', async () => {
    const { cookie } = await signUp()
    const shared = await copyOfDefault(cookie, 'Shared')
    const ids = typeIds(shared)
    const projects = [
      await createProject(cookie, { name: 'Alpha', key: 'ALP', schemeId: shared.id }),
      await createProject(cookie, { name: 'Bravo', key: 'BRV', schemeId: shared.id }),
    ]
    for (const p of projects) {
      const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic, projectId: p.id })
      await createIssue(cookie, { title: 'Story', typeId: ids.Story, parentId: epic.id, projectId: p.id })
    }
    const res = await patch(cookie, `/api/hierarchy-schemes/${shared.id}/levels/${levelIds(shared).Epic}`, { position: 1 })
    expect(res.status).toBe(400)
    const b = await body<ErrBody>(res)
    expect(b.conflicts?.count).toBe(2)
    expect(b.conflicts?.issues.map((i) => i.key).sort()).toEqual(['ALP-2', 'BRV-2'])
  })
})

describe('helper sanity', () => {
  it('addType builds a type in an empty scheme', async () => {
    const { cookie } = await signUp()
    const flat = await flatScheme(cookie)
    const h = await addType(cookie, flat.id, levelIds(flat).Standard, 'Chore')
    expect(h.levels[0].types.map((t) => t.name)).toEqual(['Task', 'Chore'])
  })
})

describe('I15: every scheme keeps a level and exactly one default type', () => {
  it('a non-default scheme can\'t lose its only level, its default type, or the level holding it', async () => {
    const { cookie } = await signUp()
    const flat = await flatScheme(cookie)
    const base = `/api/hierarchy-schemes/${flat.id}`
    const h = await getHierarchy(cookie, flat.id)
    expect((await del(cookie, `${base}/levels/${h.levels[0].id}`)).status).toBe(400)
    expect((await del(cookie, `${base}/types/${typeIds(h).Task}`)).status).toBe(400)
    expect((await patch(cookie, `${base}/types/${typeIds(h).Task}`, { isDefault: false })).status).toBe(400)
    expect(shape(await getHierarchy(cookie, flat.id))).toEqual(shape(h))
  })

  it('every scheme in the list has exactly one default type after edits in several schemes', async () => {
    const { cookie } = await signUp()
    const copy = await copyOfDefault(cookie)
    const flat = await flatScheme(cookie)
    await addType(cookie, flat.id, levelIds(flat).Standard, 'Chore')
    await patch(cookie, `/api/hierarchy-schemes/${flat.id}/types/${typeIds(await getHierarchy(cookie, flat.id)).Chore}`, { isDefault: true })
    await patch(cookie, `/api/hierarchy-schemes/${copy.id}/types/${typeIds(copy).Bug}`, { isDefault: true })
    for (const s of await schemes(cookie)) {
      expect(s.levels.flatMap((l) => l.types).filter((t) => t.isDefault), s.name).toHaveLength(1)
    }
  })
})
