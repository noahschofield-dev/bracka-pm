import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { Hierarchy } from '../../shared/hierarchy.ts'
import { api, body, closeDatabase, defaultTypeIds, resetDatabase, signUp } from '../test/helpers.ts'
import { createIssue, expectContiguous, getHierarchy, hierarchyPath, levelNames, send, type ErrBody } from '../test/tree-helpers.ts'

beforeEach(resetDatabase)
afterAll(closeDatabase)

type H = { hierarchy: Hierarchy }
const lvl = (h: Hierarchy, name: string) => h.levels.find((l) => l.name === name)!
const typ = (h: Hierarchy, name: string) => h.levels.flatMap((l) => l.types).find((t) => t.name === name)!

describe('E1: hierarchy routes need a session', () => {
  const id = '00000000-0000-4000-8000-000000000000'
  const base = `/api/hierarchy-schemes/${id}`
  const calls: [string, string][] = [
    ['GET', '/api/hierarchy-schemes'],
    ['GET', base],
    ['POST', '/api/hierarchy-schemes'],
    ['PATCH', base],
    ['DELETE', base],
    ['POST', `${base}/levels`],
    ['PATCH', `${base}/levels/${id}`],
    ['DELETE', `${base}/levels/${id}`],
    ['POST', `${base}/types`],
    ['PATCH', `${base}/types/${id}`],
    ['DELETE', `${base}/types/${id}`],
  ]
  for (const [method, path] of calls) {
    it(`E1: ${method} ${path} returns 401`, async () => {
      const res = await api(path, { method, body: method === 'GET' || method === 'DELETE' ? undefined : '{}' })
      expect(res.status).toBe(401)
      expect(await body<ErrBody>(res)).toEqual({ error: 'Unauthorized' })
    })
  }
})

describe('E2: GET /api/hierarchy-schemes/:id', () => {
  it('E2: returns the seeded default hierarchy', async () => {
    const { cookie } = await signUp()
    const h = await getHierarchy(cookie)
    expect(h.levels.map((l) => [l.name, l.position])).toEqual([
      ['Epic', 0],
      ['Standard', 1],
      ['Sub-task', 2],
    ])
    expect(lvl(h, 'Standard').types.map((t) => [t.name, t.icon, t.color, t.isDefault, t.issueCount])).toEqual([
      ['Story', 'bookmark-simple', '#16a34a', false, 0],
      ['Task', 'check-square', '#2563eb', true, 0],
      ['Bug', 'bug', '#dc2626', false, 0],
    ])
    expect(lvl(h, 'Epic').types[0]).toMatchObject({ name: 'Epic', icon: 'lightning', color: '#7c3aed' })
    expect(lvl(h, 'Sub-task').types[0]).toMatchObject({ name: 'Sub-task', icon: 'tree-structure', color: '#0284c7' })
  })

  it('E2: issueCount reflects the issues present', async () => {
    const { cookie } = await signUp()
    await createIssue(cookie, { title: 'A' })
    await createIssue(cookie, { title: 'B' })
    expect(typ(await getHierarchy(cookie), 'Task').issueCount).toBe(2)
  })
})

describe('E3: names', () => {
  it('E3: blank level name -> 400 Name is required with field name', async () => {
    const { cookie } = await signUp()
    for (const name of ['', '   ']) {
      const res = await api(`${await hierarchyPath()}/levels`, { ...send('POST', { name, position: 3 }), cookie })
      expect(res.status).toBe(400)
      expect(await body<ErrBody>(res)).toEqual({ error: 'Name is required', field: 'name' })
    }
  })

  it('E3: 51 characters refused, exactly 50 accepted (level and type)', async () => {
    const { cookie } = await signUp()
    const h = await getHierarchy(cookie)
    const tooLong = await api(`${await hierarchyPath()}/levels`, { ...send('POST', { name: 'x'.repeat(51), position: 3 }), cookie })
    expect(tooLong.status).toBe(400)
    expect((await body<ErrBody>(tooLong)).error).toBe('Name must be 50 characters or fewer')
    const ok = await api(`${await hierarchyPath()}/levels`, { ...send('POST', { name: 'y'.repeat(50), position: 3 }), cookie })
    expect(ok.status).toBe(201)

    const typeBase = { levelId: lvl(h, 'Epic').id, icon: 'flag', color: '#2563eb' }
    const t1 = await api(`${await hierarchyPath()}/types`, { ...send('POST', { ...typeBase, name: ' ' }), cookie })
    expect(t1.status).toBe(400)
    expect(await body<ErrBody>(t1)).toEqual({ error: 'Name is required', field: 'name' })
    const t2 = await api(`${await hierarchyPath()}/types`, { ...send('POST', { ...typeBase, name: 'z'.repeat(51) }), cookie })
    expect(t2.status).toBe(400)
    const t3 = await api(`${await hierarchyPath()}/types`, { ...send('POST', { ...typeBase, name: 'z'.repeat(50) }), cookie })
    expect(t3.status).toBe(201)
  })
})

describe('E4: duplicate names', () => {
  it('E4: duplicate level name differing in case/whitespace -> 400', async () => {
    const { cookie } = await signUp()
    const res = await api(`${await hierarchyPath()}/levels`, { ...send('POST', { name: '  ePiC ', position: 3 }), cookie })
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).error).toBe('A level named "ePiC" already exists.')
  })

  it('E4: renaming a level to its own name in another case -> 200', async () => {
    const { cookie } = await signUp()
    const h = await getHierarchy(cookie)
    const res = await api(`${await hierarchyPath()}/levels/${lvl(h, 'Epic').id}`, { ...send('PATCH', { name: 'EPIC' }), cookie })
    expect(res.status).toBe(200)
    expect(levelNames((await body<H>(res)).hierarchy)).toEqual(['EPIC', 'Standard', 'Sub-task'])
  })
})

describe('E5: positions', () => {
  it('E5: create level with -1, 1.5, > n -> 400, nothing changes', async () => {
    const { cookie } = await signUp()
    for (const position of [-1, 1.5, 4]) {
      const res = await api(`${await hierarchyPath()}/levels`, { ...send('POST', { name: 'New', position }), cookie })
      expect(res.status).toBe(400)
      expect((await body<ErrBody>(res)).error).toBe(
        position === 1.5 ? 'Position must be a whole number' : 'Position is out of range',
      )
    }
    expect((await getHierarchy(cookie)).levels).toHaveLength(3)
  })

  it('E5: level PATCH position > n-1 -> 400', async () => {
    const { cookie } = await signUp()
    const h = await getHierarchy(cookie)
    const res = await api(`${await hierarchyPath()}/levels/${lvl(h, 'Epic').id}`, { ...send('PATCH', { position: 3 }), cookie })
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).error).toBe('Position is out of range')
    expect(levelNames(await getHierarchy(cookie))).toEqual(['Epic', 'Standard', 'Sub-task'])
  })

  it('E5: a failed level PATCH does not keep a rename made in the same request', async () => {
    const { cookie } = await signUp()
    const h = await getHierarchy(cookie)
    const res = await api(`${await hierarchyPath()}/levels/${lvl(h, 'Epic').id}`, {
      ...send('PATCH', { name: 'Renamed', position: 9 }),
      cookie,
    })
    expect(res.status).toBe(400)
    expect(levelNames(await getHierarchy(cookie))).toEqual(['Epic', 'Standard', 'Sub-task'])
  })

  it('E5: type position out of range -> 400', async () => {
    const { cookie } = await signUp()
    const h = await getHierarchy(cookie)
    const res = await api(`${await hierarchyPath()}/types`, {
      ...send('POST', { levelId: lvl(h, 'Epic').id, name: 'Theme', icon: 'flag', color: '#2563eb', position: 5 }),
      cookie,
    })
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).error).toBe('Position is out of range')
  })
})

describe('E6: add a level at the ends', () => {
  it('E6: add at 0 and at n while links exist -> 201, contiguous, order kept', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    await createIssue(cookie, { title: 'Story', parentId: epic.id })

    const top = await api(`${await hierarchyPath()}/levels`, { ...send('POST', { name: 'Theme', position: 0 }), cookie })
    expect(top.status).toBe(201)
    expect(levelNames((await body<H>(top)).hierarchy)).toEqual(['Theme', 'Epic', 'Standard', 'Sub-task'])
    const bottom = await api(`${await hierarchyPath()}/levels`, { ...send('POST', { name: 'Check', position: 4 }), cookie })
    expect(bottom.status).toBe(201)
    const h = (await body<H>(bottom)).hierarchy
    expect(levelNames(h)).toEqual(['Theme', 'Epic', 'Standard', 'Sub-task', 'Check'])
    expectContiguous(h)
  })
})

describe('E7: add a level between', () => {
  it('E7: refused when Standard->Epic links exist, with conflicts ordered by number', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const s1 = await createIssue(cookie, { title: 'S1', parentId: epic.id })
    const s2 = await createIssue(cookie, { title: 'S2', parentId: epic.id })
    const res = await api(`${await hierarchyPath()}/levels`, { ...send('POST', { name: 'Middle', position: 1 }), cookie })
    expect(res.status).toBe(400)
    const b = await body<ErrBody>(res)
    expect(b.error).toBe(
      `Can't add a level between "Epic" and "Standard": 2 issues on "Standard" have a parent on "Epic". Remove those parent links first.`,
    )
    expect(b.conflicts?.count).toBe(2)
    expect(b.conflicts?.issues.map((i) => i.number)).toEqual([s1.number, s2.number])
    expect(levelNames(await getHierarchy(cookie))).toEqual(['Epic', 'Standard', 'Sub-task'])
  })

  it('E7: allowed when no Standard->Epic links exist', async () => {
    const { cookie } = await signUp()
    await createIssue(cookie, { title: 'Loose task' })
    const res = await api(`${await hierarchyPath()}/levels`, { ...send('POST', { name: 'Middle', position: 1 }), cookie })
    expect(res.status).toBe(201)
    const h = (await body<H>(res)).hierarchy
    expect(levelNames(h)).toEqual(['Epic', 'Middle', 'Standard', 'Sub-task'])
    expectContiguous(h)
  })
})

describe('E8: move a level', () => {
  it('E8: refused when links would break; order unchanged', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    await createIssue(cookie, { title: 'Story', parentId: epic.id })
    const h = await getHierarchy(cookie)
    const res = await api(`${await hierarchyPath()}/levels/${lvl(h, 'Epic').id}`, { ...send('PATCH', { position: 1 }), cookie })
    expect(res.status).toBe(400)
    const b = await body<ErrBody>(res)
    expect(b.error).toBe(
      `Can't move the "Epic" level there: 1 issue would no longer be one level below their parent. Remove those parent links first.`,
    )
    expect(b.conflicts?.count).toBe(1)
    expect(levelNames(await getHierarchy(cookie))).toEqual(['Epic', 'Standard', 'Sub-task'])
  })

  it('E8: allowed when no links; positions renumbered with no gaps', async () => {
    const { cookie } = await signUp()
    const h = await getHierarchy(cookie)
    const res = await api(`${await hierarchyPath()}/levels/${lvl(h, 'Sub-task').id}`, { ...send('PATCH', { position: 0 }), cookie })
    expect(res.status).toBe(200)
    const next = (await body<H>(res)).hierarchy
    expect(levelNames(next)).toEqual(['Sub-task', 'Epic', 'Standard'])
    expectContiguous(next)
  })
})

describe('E9/E10: bad PATCH bodies and ids', () => {
  it('E9: level PATCH with {} or unknown keys only -> 400 Nothing to update', async () => {
    const { cookie } = await signUp()
    const h = await getHierarchy(cookie)
    for (const payload of [{}, { colour: 'x' }]) {
      const res = await api(`${await hierarchyPath()}/levels/${lvl(h, 'Epic').id}`, { ...send('PATCH', payload), cookie })
      expect(res.status).toBe(400)
      expect((await body<ErrBody>(res)).error).toBe('Nothing to update')
    }
  })

  it('E9: type PATCH with {} -> 400 Nothing to update', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const res = await api(`${await hierarchyPath()}/types/${ids.Bug}`, { ...send('PATCH', {}), cookie })
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).error).toBe('Nothing to update')
  })

  it('E10: unknown uuid and non-uuid ids -> 404 Not found', async () => {
    const { cookie } = await signUp()
    const unknown = '11111111-1111-4111-8111-111111111111'
    for (const id of [unknown, 'nope']) {
      for (const [method, path, payload] of [
        ['PATCH', `levels/${id}`, { name: 'X' }],
        ['DELETE', `levels/${id}`, undefined],
        ['PATCH', `types/${id}`, { name: 'X' }],
        ['DELETE', `types/${id}`, undefined],
      ] as const) {
        const res = await api(`${await hierarchyPath()}/${path}`, { ...send(method, payload), cookie })
        expect(res.status, `${method} ${path}`).toBe(404)
        expect(await body<ErrBody>(res)).toEqual({ error: 'Not found' })
      }
    }
  })
})

describe('E11: delete a level', () => {
  it('E11: the only level -> 400', async () => {
    const { cookie } = await signUp()
    let h = await getHierarchy(cookie)
    // Move the default type to the Epic level so that levels without it can be deleted.
    const ids = await defaultTypeIds()
    expect((await api(`${await hierarchyPath()}/types/${ids.Task}`, { ...send('PATCH', { levelId: lvl(h, 'Epic').id }), cookie })).status).toBe(200)
    h = await getHierarchy(cookie)
    for (const name of ['Standard', 'Sub-task']) {
      const r = await api(`${await hierarchyPath()}/levels/${lvl(h, name).id}`, { ...send('DELETE'), cookie })
      // Standard still has Story/Bug with no issues, so it is deletable.
      expect(r.status).toBe(200)
    }
    h = await getHierarchy(cookie)
    expect(h.levels).toHaveLength(1)
    const res = await api(`${await hierarchyPath()}/levels/${h.levels[0].id}`, { ...send('DELETE'), cookie })
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).error).toBe("Can't delete the only level.")
  })

  it('E11: the level holding the default type -> 400 even with no issues', async () => {
    const { cookie } = await signUp()
    const h = await getHierarchy(cookie)
    const res = await api(`${await hierarchyPath()}/levels/${lvl(h, 'Standard').id}`, { ...send('DELETE'), cookie })
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).error).toBe(
      `Can't delete the "Standard" level because it holds the default type "Task". Make a type on another level the default first.`,
    )
  })

  it('E11: a level whose types have issues -> 400 with count and conflicts', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    await createIssue(cookie, { title: 'An epic', typeId: ids.Epic })
    await createIssue(cookie, { title: 'Another epic', typeId: ids.Epic })
    const h = await getHierarchy(cookie)
    const res = await api(`${await hierarchyPath()}/levels/${lvl(h, 'Epic').id}`, { ...send('DELETE'), cookie })
    expect(res.status).toBe(400)
    const b = await body<ErrBody>(res)
    expect(b.error).toBe(`Can't delete the "Epic" level: 2 issues use its types. Change their type first.`)
    expect(b.conflicts?.count).toBe(2)
    expect(b.conflicts?.issues.map((i) => i.title)).toEqual(['An epic', 'Another epic'])
  })

  it('E11: an empty non-default level -> 200, types gone, positions renumbered', async () => {
    const { cookie } = await signUp()
    const h = await getHierarchy(cookie)
    const res = await api(`${await hierarchyPath()}/levels/${lvl(h, 'Epic').id}`, { ...send('DELETE'), cookie })
    expect(res.status).toBe(200)
    const next = (await body<H>(res)).hierarchy
    expect(levelNames(next)).toEqual(['Standard', 'Sub-task'])
    expectContiguous(next)
    expect(typ(next, 'Epic')).toBeUndefined()
  })
})

describe('E12: create a type', () => {
  const base = (levelId: string) => ({ levelId, name: 'Spike', icon: 'flag', color: '#2563eb' })

  it('E12: unknown icon -> 400 Unknown icon, field icon', async () => {
    const { cookie } = await signUp()
    const h = await getHierarchy(cookie)
    const res = await api(`${await hierarchyPath()}/types`, { ...send('POST', { ...base(lvl(h, 'Epic').id), icon: 'banana' }), cookie })
    expect(res.status).toBe(400)
    expect(await body<ErrBody>(res)).toEqual({ error: 'Unknown icon', field: 'icon' })
  })

  it('E12: bad colors -> 400 colour message', async () => {
    const { cookie } = await signUp()
    const h = await getHierarchy(cookie)
    for (const color of ['red', '#12345']) {
      const res = await api(`${await hierarchyPath()}/types`, { ...send('POST', { ...base(lvl(h, 'Epic').id), color }), cookie })
      expect(res.status).toBe(400)
      expect(await body<ErrBody>(res)).toEqual({ error: 'Color must be a hex value like #4f46e5', field: 'color' })
    }
  })

  it('E12: uppercase hex is stored lowercase', async () => {
    const { cookie } = await signUp()
    const h = await getHierarchy(cookie)
    const res = await api(`${await hierarchyPath()}/types`, { ...send('POST', { ...base(lvl(h, 'Epic').id), color: '#ABCDEF' }), cookie })
    expect(res.status).toBe(201)
    expect(typ((await body<H>(res)).hierarchy, 'Spike').color).toBe('#abcdef')
  })

  it('E12: unknown levelId -> 400 Level not found', async () => {
    const { cookie } = await signUp()
    const res = await api(`${await hierarchyPath()}/types`, {
      ...send('POST', base('11111111-1111-4111-8111-111111111111')),
      cookie,
    })
    expect(res.status).toBe(400)
    expect(await body<ErrBody>(res)).toEqual({ error: 'Level not found', field: 'levelId' })
  })

  it('E12: duplicate type name anywhere in the hierarchy -> 400', async () => {
    const { cookie } = await signUp()
    const h = await getHierarchy(cookie)
    const res = await api(`${await hierarchyPath()}/types`, {
      ...send('POST', { ...base(lvl(h, 'Epic').id), name: ' bug ' }),
      cookie,
    })
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).error).toBe('An issue type named "bug" already exists.')
  })
})

describe('E13: default type', () => {
  it('E13: isDefault true on Bug makes exactly one default', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const res = await api(`${await hierarchyPath()}/types/${ids.Bug}`, { ...send('PATCH', { isDefault: true }), cookie })
    expect(res.status).toBe(200)
    const h = (await body<H>(res)).hierarchy
    const defaults = h.levels.flatMap((l) => l.types).filter((t) => t.isDefault)
    expect(defaults.map((t) => t.name)).toEqual(['Bug'])
  })

  it('E13: isDefault false -> 400', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const res = await api(`${await hierarchyPath()}/types/${ids.Task}`, { ...send('PATCH', { isDefault: false }), cookie })
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).error).toBe('To change the default type, make another type the default.')
  })

  it('E10 (S2 regression): isDefault false on an unknown type id -> 404; on an existing type -> 400 with field isDefault', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const unknown = await api(`${await hierarchyPath()}/types/00000000-0000-4000-8000-000000000000`, {
      ...send('PATCH', { isDefault: false }),
      cookie,
    })
    expect(unknown.status).toBe(404)
    const known = await api(`${await hierarchyPath()}/types/${ids.Task}`, { ...send('PATCH', { isDefault: false }), cookie })
    expect(known.status).toBe(400)
    expect((await body<{ field?: string }>(known)).field).toBe('isDefault')
  })
})

describe('E14: move a type to another level', () => {
  it('E14: refused when links break; nothing changes', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const story = await createIssue(cookie, { title: 'Story', parentId: epic.id })
    await createIssue(cookie, { title: 'Sub', parentId: story.id })
    const before = await getHierarchy(cookie)
    const res = await api(`${await hierarchyPath()}/types/${ids.Story}`, {
      ...send('PATCH', { levelId: lvl(before, 'Sub-task').id }),
      cookie,
    })
    expect(res.status).toBe(400)
    const b = await body<ErrBody>(res)
    expect(b.error).toBe(
      `Can't move the "Story" type to "Sub-task": 1 issue of that type have a parent or child issues that would no longer be one level apart. Remove those links first.`,
    )

    expect(b.conflicts?.count).toBe(1)
    expect(await getHierarchy(cookie)).toEqual(before)
  })

  it('E14: a type with no linked issues moves to the end of the target level; both levels renumbered', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const h = await getHierarchy(cookie)
    const res = await api(`${await hierarchyPath()}/types/${ids.Story}`, {
      ...send('PATCH', { levelId: lvl(h, 'Sub-task').id }),
      cookie,
    })
    expect(res.status).toBe(200)
    const next = (await body<H>(res)).hierarchy
    expect(lvl(next, 'Sub-task').types.map((t) => t.name)).toEqual(['Sub-task', 'Story'])
    expect(lvl(next, 'Standard').types.map((t) => t.name)).toEqual(['Task', 'Bug'])
    expectContiguous(next)
  })

  it('E14: position is honoured', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const h = await getHierarchy(cookie)
    const res = await api(`${await hierarchyPath()}/types/${ids.Story}`, {
      ...send('PATCH', { levelId: lvl(h, 'Sub-task').id, position: 0 }),
      cookie,
    })
    expect(res.status).toBe(200)
    const next = (await body<H>(res)).hierarchy
    expect(lvl(next, 'Sub-task').types.map((t) => t.name)).toEqual(['Story', 'Sub-task'])
    expectContiguous(next)
  })

  it('E14: reordering within a level works', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const res = await api(`${await hierarchyPath()}/types/${ids.Bug}`, { ...send('PATCH', { position: 0 }), cookie })
    expect(res.status).toBe(200)
    expect(lvl((await body<H>(res)).hierarchy, 'Standard').types.map((t) => t.name)).toEqual(['Bug', 'Story', 'Task'])
  })
})

describe('E15: delete a type', () => {
  it('E15: a type in use -> 400 with count and conflicts', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    await createIssue(cookie, { title: 'A bug', typeId: ids.Bug })
    const res = await api(`${await hierarchyPath()}/types/${ids.Bug}`, { ...send('DELETE'), cookie })
    expect(res.status).toBe(400)
    const b = await body<ErrBody>(res)
    expect(b.error).toBe(`Can't delete the "Bug" type: 1 issue use it. Change their type first.`)
    expect(b.conflicts).toMatchObject({ count: 1 })
  })

  it('E15: the default type -> 400', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const res = await api(`${await hierarchyPath()}/types/${ids.Task}`, { ...send('DELETE'), cookie })
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).error).toBe(
      `Can't delete the "Task" type because it's the default type. Make another type the default first.`,
    )
  })

  it('E15: unused non-default type -> 200, renumbered', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const res = await api(`${await hierarchyPath()}/types/${ids.Story}`, { ...send('DELETE'), cookie })
    expect(res.status).toBe(200)
    const h = (await body<H>(res)).hierarchy
    expect(lvl(h, 'Standard').types.map((t) => [t.name, t.position])).toEqual([
      ['Task', 0],
      ['Bug', 1],
    ])
  })
})

describe('E16: concurrency', () => {
  it('E16: two concurrent POST /levels with the same name -> one 201, one 400', async () => {
    const { cookie } = await signUp()
    const path = await hierarchyPath()
    const calls = [0, 1].map(() => api(`${path}/levels`, { ...send('POST', { name: 'Race', position: 3 }), cookie }))
    const results = await Promise.all(calls)
    expect(results.map((r) => r.status).sort()).toEqual([201, 400])
    const failed = results.find((r) => r.status === 400)!
    expect((await body<ErrBody>(failed)).error).toBe('A level named "Race" already exists.')
    expect((await getHierarchy(cookie)).levels.filter((l) => l.name === 'Race')).toHaveLength(1)
  })
})

describe('E17: conflict list limit', () => {
  it('E17: 55 conflicts -> count 55, 50 listed, ordered by number', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    for (let i = 0; i < 55; i++) await createIssue(cookie, { title: `S${i}`, parentId: epic.id })
    const res = await api(`${await hierarchyPath()}/levels`, { ...send('POST', { name: 'Middle', position: 1 }), cookie })
    expect(res.status).toBe(400)
    const b = await body<ErrBody>(res)
    expect(b.conflicts?.count).toBe(55)
    expect(b.conflicts?.issues).toHaveLength(50)
    const nums = b.conflicts!.issues.map((i) => i.number)
    expect(nums).toEqual([...nums].sort((a, c) => a - c))
  }, 30_000)
})
