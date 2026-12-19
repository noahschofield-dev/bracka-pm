import { afterAll, beforeEach, describe, expect, it, afterEach } from 'vitest'
import type { Hierarchy } from '../../shared/hierarchy.ts'
import type { Issue } from '../../shared/issue.ts'
import { api, body, closeDatabase, defaultProjectId, defaultTypeIds, defaultStatusIds, resetDatabase, signUp } from '../test/helpers.ts'
import { eq } from 'drizzle-orm'
import { db } from '../db/index.ts'
import { issue as issueTable } from '../db/schema.ts'
import { createIssue, getHierarchy, hierarchyPath, listIssues, send, type ErrBody, expectTreeConsistent } from '../test/tree-helpers.ts'

let statusIds: Awaited<ReturnType<typeof defaultStatusIds>>
beforeEach(async () => {
  await resetDatabase()
  statusIds = await defaultStatusIds()
})
afterEach(expectTreeConsistent)
afterAll(closeDatabase)

type IssueRes = { issue: Issue }
const move = (cookie: string, id: string, payload: unknown) =>
  api(`/api/issues/${id}/move`, { ...send('POST', payload), cookie })
const get = async (cookie: string, path: string) =>
  (await body<{ issues: Issue[] }>(await api(path, { cookie }))).issues
const children = (cookie: string, id: string) => get(cookie, `/api/issues/${id}/children`)
const titles = (issues: Issue[]) => issues.map((i) => i.title)

async function epicWithThreeStories(cookie: string) {
  const ids = await defaultTypeIds()
  const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
  const a = await createIssue(cookie, { title: 'A', parentId: epic.id })
  const b = await createIssue(cookie, { title: 'B', parentId: epic.id })
  const c = await createIssue(cookie, { title: 'C', parentId: epic.id })
  return { ids, epic, a, b, c }
}

describe('E30-E31: move ordering', () => {
  it('E30: C after A -> A, C, B; and C immediately follows A in GET /api/issues', async () => {
    const { cookie } = await signUp()
    const { epic, a, c } = await epicWithThreeStories(cookie)
    const res = await move(cookie, c.id, { afterId: a.id })
    expect(res.status).toBe(200)
    expect(titles(await children(cookie, epic.id))).toEqual(['A', 'C', 'B'])
    const all = await listIssues(cookie)
    const ia = all.findIndex((i) => i.id === a.id)
    expect(all[ia + 1].id).toBe(c.id)
  })

  it('E31: C before A -> C, A, B', async () => {
    const { cookie } = await signUp()
    const { epic, a, c } = await epicWithThreeStories(cookie)
    expect((await move(cookie, c.id, { beforeId: a.id })).status).toBe(200)
    expect(titles(await children(cookie, epic.id))).toEqual(['C', 'A', 'B'])
  })

  it('E31: neither id with siblings present -> after the last sibling', async () => {
    const { cookie } = await signUp()
    const { epic } = await epicWithThreeStories(cookie)
    const ids = await defaultTypeIds()
    const e2 = await createIssue(cookie, { title: 'Epic2', typeId: ids.Epic })
    const s = await createIssue(cookie, { title: 'Wanderer', parentId: e2.id })
    const res = await move(cookie, s.id, { parentId: epic.id })
    expect(res.status).toBe(200)
    expect(titles(await children(cookie, epic.id))).toEqual(['A', 'B', 'C', 'Wanderer'])
  })

  it('E31: moving to a parent with no children changes parent, keeps rank', async () => {
    const { cookie } = await signUp()
    const { epic, a } = await epicWithThreeStories(cookie)
    const ids = await defaultTypeIds()
    const e2 = await createIssue(cookie, { title: 'Empty epic', typeId: ids.Epic })
    const res = await move(cookie, a.id, { parentId: e2.id })
    expect(res.status).toBe(200)
    const out = (await body<IssueRes>(res)).issue
    expect(out.parentId).toBe(e2.id)
    expect(out.rank).toBe(a.rank)
    expect(titles(await children(cookie, epic.id))).toEqual(['B', 'C'])
  })
})

describe('E32-E36: move validation', () => {
  it('E32: both ids -> 400; {} -> 400', async () => {
    const { cookie } = await signUp()
    const { a, b, c } = await epicWithThreeStories(cookie)
    const both = await move(cookie, c.id, { beforeId: a.id, afterId: b.id })
    expect(both.status).toBe(400)
    expect((await body<ErrBody>(both)).error).toBe('Give beforeId or afterId, not both')
    const none = await move(cookie, c.id, {})
    expect(none.status).toBe(400)
    expect((await body<ErrBody>(none)).error).toBe('Nothing to move')
  })

  it('E33: sibling under a different parent, itself, unknown', async () => {
    const { cookie } = await signUp()
    const { a, b, ids } = await epicWithThreeStories(cookie)
    const e2 = await createIssue(cookie, { title: 'Epic2', typeId: ids.Epic })
    const other = await createIssue(cookie, { title: 'Other', parentId: e2.id })
    const diff = await move(cookie, a.id, { afterId: other.id })
    expect(diff.status).toBe(400)
    expect(await body<ErrBody>(diff)).toEqual({
      error: `BRK-${other.number} doesn't have the same parent.`,
      field: 'afterId',
    })
    const self = await move(cookie, a.id, { beforeId: a.id })
    expect(self.status).toBe(400)
    expect(await body<ErrBody>(self)).toEqual({ error: "An issue can't be placed next to itself.", field: 'beforeId' })
    const unknown = '11111111-1111-4111-8111-111111111111'
    const u1 = await move(cookie, a.id, { afterId: unknown })
    expect(await body<ErrBody>(u1)).toEqual({ error: 'Sibling issue not found', field: 'afterId' })
    const u2 = await move(cookie, b.id, { beforeId: unknown })
    expect(await body<ErrBody>(u2)).toEqual({ error: 'Sibling issue not found', field: 'beforeId' })
  })

  it('E34: failed moves leave parentId and rank untouched', async () => {
    const { cookie } = await signUp()
    const { epic, a, b, ids } = await epicWithThreeStories(cookie)
    const task = await createIssue(cookie, { title: 'Lone task' })
    const sub = await createIssue(cookie, { title: 'Sub', parentId: a.id })
    const bad: [string, unknown][] = [
      [a.id, { parentId: sub.id }], // cycle
      [epic.id, { parentId: a.id }], // cycle (descendant)
      [task.id, { parentId: sub.id, afterId: b.id }], // level + sibling
      [b.id, { parentId: task.id }], // wrong level (Task is Standard; Story needs an Epic)
      [b.id, { afterId: sub.id }], // sibling with different parent
      [sub.id, { parentId: epic.id }], // Sub-task directly under Epic
    ]
    const before = await listIssues(cookie)
    for (const [id, payload] of bad) {
      const res = await move(cookie, id, payload)
      expect(res.status, JSON.stringify(payload)).toBe(400)
    }
    const after = await listIssues(cookie)
    expect(after.map((i) => [i.id, i.parentId, i.rank])).toEqual(before.map((i) => [i.id, i.parentId, i.rank]))
    expect(ids.Epic).toBeTruthy()
  })

  it('E35: parentId omitted keeps parent; null detaches', async () => {
    const { cookie } = await signUp()
    const { epic, a, c } = await epicWithThreeStories(cookie)
    const kept = await move(cookie, c.id, { beforeId: a.id })
    expect((await body<IssueRes>(kept)).issue.parentId).toBe(epic.id)
    const detached = await move(cookie, c.id, { parentId: null })
    expect(detached.status).toBe(200)
    expect((await body<IssueRes>(detached)).issue.parentId).toBeNull()
  })

  it('E36: unknown or non-uuid issue id -> 404', async () => {
    const { cookie } = await signUp()
    for (const id of ['11111111-1111-4111-8111-111111111111', 'nope']) {
      const res = await move(cookie, id, { parentId: null })
      expect(res.status).toBe(404)
      expect(await body<ErrBody>(res)).toEqual({ error: 'Not found' })
    }
  })
})

describe('E37: collation', () => {
  it('E37: 25 narrowing moves keep GET order equal to code-unit rank order', async () => {
    const { cookie } = await signUp()
    const a = await createIssue(cookie, { title: 'A' })
    const b = await createIssue(cookie, { title: 'B' })
    const x = await createIssue(cookie, { title: 'X' })
    const y = await createIssue(cookie, { title: 'Y' })
    const movers = [x, y]
    for (let i = 0; i < 25; i++) {
      const mover = movers[i % 2]
      const res = await move(cookie, mover.id, { afterId: a.id })
      expect(res.status).toBe(200)
      const all = await listIssues(cookie)
      const byRank = [...all].sort((p, q) => (p.rank < q.rank ? -1 : p.rank > q.rank ? 1 : 0)).map((i2) => i2.id)
      expect(all.map((i2) => i2.id)).toEqual(byRank)
      const idx = all.findIndex((i2) => i2.id === a.id)
      expect(all[idx + 1].id).toBe(mover.id)
    }
    expect(b.title).toBe('B')
  }, 30_000)

  it('E37: moves back and forth between the same two siblings keep order correct', async () => {
    const { cookie } = await signUp()
    const a = await createIssue(cookie, { title: 'A' })
    const b = await createIssue(cookie, { title: 'B' })
    const c = await createIssue(cookie, { title: 'C' })
    for (let i = 0; i < 25; i++) {
      const res = i % 2 === 0 ? await move(cookie, c.id, { afterId: a.id }) : await move(cookie, c.id, { beforeId: b.id })
      expect(res.status).toBe(200)
      expect(titles(await listIssues(cookie))).toEqual(['A', 'C', 'B'])
    }
    // And now back to the end, then to the front.
    expect((await move(cookie, c.id, { afterId: b.id })).status).toBe(200)
    expect(titles(await listIssues(cookie))).toEqual(['A', 'B', 'C'])
    expect((await move(cookie, c.id, { beforeId: a.id })).status).toBe(200)
    expect(titles(await listIssues(cookie))).toEqual(['C', 'A', 'B'])
  }, 30_000)
})

describe('E38: concurrent creates', () => {
  it('E38: 10 concurrent POSTs -> all 201, unique ranks, rank order equals number order', async () => {
    const { cookie } = await signUp()
    const projectId = await defaultProjectId()
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        api('/api/issues', { ...send('POST', { projectId, title: `Issue ${i}` }), cookie }),
      ),
    )
    expect(results.map((r) => r.status)).toEqual(Array(10).fill(201))
    const all = await listIssues(cookie)
    expect(new Set(all.map((i) => i.rank)).size).toBe(10)
    const numbers = all.map((i) => i.number)
    expect(numbers).toEqual([...numbers].sort((p, q) => p - q))
  })
})

describe('E39-E41: reads and roll-ups', () => {
  it('E39: children are direct only, in rank order; leaf -> []; unknown -> 404', async () => {
    const { cookie } = await signUp()
    const { epic, a, c } = await epicWithThreeStories(cookie)
    const sub = await createIssue(cookie, { title: 'Sub', parentId: a.id })
    await move(cookie, c.id, { beforeId: a.id })
    expect(titles(await children(cookie, epic.id))).toEqual(['C', 'A', 'B'])
    expect(await children(cookie, sub.id)).toEqual([])
    for (const id of ['11111111-1111-4111-8111-111111111111', 'nope']) {
      const res = await api(`/api/issues/${id}/children`, { cookie })
      expect(res.status).toBe(404)
      expect(await body<ErrBody>(res)).toEqual({ error: 'Not found' })
    }
  })

  it('E40: ancestors of a Sub-task are [Epic, Story]; parentless -> []; unknown -> 404', async () => {
    const { cookie } = await signUp()
    const { epic, a } = await epicWithThreeStories(cookie)
    const sub = await createIssue(cookie, { title: 'Sub', parentId: a.id })
    expect((await get(cookie, `/api/issues/${sub.id}/ancestors`)).map((i) => i.id)).toEqual([epic.id, a.id])
    expect(await get(cookie, `/api/issues/${epic.id}/ancestors`)).toEqual([])
    expect((await api('/api/issues/11111111-1111-4111-8111-111111111111/ancestors', { cookie })).status).toBe(404)
    expect((await api('/api/issues/nope/ancestors', { cookie })).status).toBe(404)
  })

  it('E41: roll-ups count descendants at every depth, not the parent itself', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic, statusId: statusIds.done })
    const doneStory = await createIssue(cookie, { title: 'Done story', parentId: epic.id, statusId: statusIds.done })
    await createIssue(cookie, { title: 'Open story', parentId: epic.id })
    const s1 = await createIssue(cookie, { title: 'S1', parentId: doneStory.id, statusId: statusIds.done })
    await createIssue(cookie, { title: 'S2', parentId: doneStory.id })

    const all = await listIssues(cookie)
    const byTitle = Object.fromEntries(all.map((i) => [i.title, i]))
    expect(byTitle['Epic'].rollup).toEqual({ done: 2, total: 4, estimate: null })
    expect(byTitle['Done story'].rollup).toEqual({ done: 1, total: 2, estimate: null })
    expect(byTitle['Open story'].rollup).toBeNull()
    expect(byTitle['S1'].rollup).toBeNull()
    expect(s1.rollup).toBeNull()

    const kids = await children(cookie, epic.id)
    expect(kids.find((i) => i.title === 'Done story')!.rollup).toEqual({ done: 1, total: 2, estimate: null })
    const sub = byTitle['S2']
    const anc = await get(cookie, `/api/issues/${sub.id}/ancestors`)
    expect(anc.map((i) => i.rollup)).toEqual([{ done: 2, total: 4, estimate: null }, { done: 1, total: 2, estimate: null }])

    // Single-issue responses carry the rollup too.
    const patched = await api(`/api/issues/${epic.id}`, { ...send('PATCH', { title: 'Epic!' }), cookie })
    expect((await body<IssueRes>(patched)).issue.rollup).toEqual({ done: 2, total: 4, estimate: null })
  })
})

describe('E42: a 6-level hierarchy', () => {
  it('E42: chain of 6, ancestors, roll-up, wrong-level move', async () => {
    const { cookie } = await signUp()
    const mk = async (name: string, position: number) => {
      const res = await api(`${await hierarchyPath()}/levels`, { ...send('POST', { name, position }), cookie })
      expect(res.status).toBe(201)
      const h = (await body<{ hierarchy: Hierarchy }>(res)).hierarchy
      const level = h.levels.find((l) => l.name === name)!
      const t = await api(`${await hierarchyPath()}/types`, {
        ...send('POST', { levelId: level.id, name: `${name} type`, icon: 'flag', color: '#2563eb' }),
        cookie,
      })
      expect(t.status).toBe(201)
    }
    await mk('Theme', 0)
    await mk('Task-group', 4)
    await mk('Check', 5)

    const h = await getHierarchy(cookie)
    expect(h.levels.map((l) => l.name)).toEqual(['Theme', 'Epic', 'Standard', 'Sub-task', 'Task-group', 'Check'])

    const chain: Issue[] = []
    const root = await createIssue(cookie, { title: 'L0', typeId: h.levels[0].types[0].id })
    chain.push(root)
    for (let i = 1; i < 6; i++) chain.push(await createIssue(cookie, { title: `L${i}`, parentId: chain[i - 1].id }))

    const leaf = chain[5]
    const anc = await get(cookie, `/api/issues/${leaf.id}/ancestors`)
    expect(anc.map((i) => i.id)).toEqual(chain.slice(0, 5).map((i) => i.id))
    const rootNow = (await listIssues(cookie)).find((i) => i.id === root.id)!
    expect(rootNow.rollup).toEqual({ done: 0, total: 5, estimate: null })

    const res = await move(cookie, leaf.id, { parentId: root.id })
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).error).toContain('parent must be on the "Task-group" level')
  })
})

describe('E37: explicit mixed-case ranks', () => {
  it('E37: uppercase sorts before lowercase in GET order and in move placement', async () => {
    const { cookie } = await signUp()
    const p = await createIssue(cookie, { title: 'lower-a' })
    const q = await createIssue(cookie, { title: 'upper-V' })
    const r = await createIssue(cookie, { title: 'lower-b' })
    const m = await createIssue(cookie, { title: 'mover' })
    // Code-unit order: a0V < a0a < a0b. A locale-aware collation would put a0V last.
    for (const [row, rank] of [[q, 'a0V'], [p, 'a0a'], [r, 'a0b'], [m, 'a2']] as const) {
      await db.update(issueTable).set({ rank }).where(eq(issueTable.id, row.id))
    }
    expect(titles(await listIssues(cookie))).toEqual(['upper-V', 'lower-a', 'lower-b', 'mover'])
    // Place the mover right after upper-V: the next greater rank is a0a, so the result is between them.
    const res = await move(cookie, m.id, { afterId: q.id })
    expect(res.status).toBe(200)
    expect(titles(await listIssues(cookie))).toEqual(['upper-V', 'mover', 'lower-a', 'lower-b'])
    // And before lower-b: the previous rank is lower-a (a0a), not upper-V.
    const res2 = await move(cookie, q.id, { beforeId: r.id })
    expect(res2.status).toBe(200)
    expect(titles(await listIssues(cookie))).toEqual(['mover', 'lower-a', 'upper-V', 'lower-b'])
  })
})

describe('recursive CTEs terminate on corrupt data (CYCLE clause)', () => {
  it('rollups, ancestors and children survive a parent cycle written directly to the database', async () => {
    const { cookie } = await signUp()
    const a = await createIssue(cookie, { title: 'A' })
    const b = await createIssue(cookie, { title: 'B' })
    await db.update(issueTable).set({ parentId: b.id, sectionId: null, depth: 1, path: [b.id] }).where(eq(issueTable.id, a.id))
    await db.update(issueTable).set({ parentId: a.id, sectionId: null, depth: 1, path: [a.id] }).where(eq(issueTable.id, b.id))
    const list = await api(`/api/issues?projectId=${await defaultProjectId()}`, { cookie })
    expect(list.status).toBe(200)
    const anc = await api(`/api/issues/${a.id}/ancestors`, { cookie })
    expect(anc.status).toBe(200)
    const cyc = await api(`/api/issues/${a.id}`, { ...send('PATCH', { parentId: b.id }), cookie })
    expect(cyc.status).toBe(400)
    // The cycle can't pass the path check, so clear it before the afterEach consistency check.
    await resetDatabase()
  })
})
