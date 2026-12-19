// Stored path and depth (I19): E4 to E11 of "Fast trees and conversions" (Phase 3 of "Flexible hierarchy").
import { sql } from 'drizzle-orm'
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Hierarchy } from '../../shared/hierarchy.ts'
import type { Issue } from '../../shared/issue.ts'
import { db } from '../db/index.ts'
import { issue as issueTable } from '../db/schema.ts'
import { api, body, closeDatabase, defaultProjectId, defaultTypeIds, defaultStatusIds, resetDatabase, signUp } from '../test/helpers.ts'
import { addToProject, createProject, removeFromProject } from '../test/project-helpers.ts'
import { recursiveAncestors, recursiveDeeperThan, recursiveDescendants, recursiveListedIssueIds, recursiveRollups, recursiveSubtreeLevels } from '../test/recursive-tree.ts'
import { addType, freeScheme, mapByName, typeIds } from '../test/scheme-helpers.ts'
import { createIssue, expectTreeConsistent, getHierarchy, send, type ErrBody } from '../test/tree-helpers.ts'
import { deeperThan, getAncestors, getRollups, getSubtree, listedIssueIds, subtreeLevels } from './queries.ts'

let statusIds: Awaited<ReturnType<typeof defaultStatusIds>>
beforeEach(async () => {
  await resetDatabase()
  statusIds = await defaultStatusIds()
})
afterEach(expectTreeConsistent)
afterAll(closeDatabase)

const post = (cookie: string, path: string, payload?: unknown) => api(path, { ...send('POST', payload), cookie })
const patchIssue = (cookie: string, id: string, payload: unknown) => api(`/api/issues/${id}`, { ...send('PATCH', payload), cookie })
const move = (cookie: string, id: string, payload: unknown) => post(cookie, `/api/issues/${id}/move`, payload)
const rows = () => db.select().from(issueTable)
const rowOf = async (id: string) => (await rows()).find((r) => r.id === id)!
const position = async (id: string) => {
  const r = await rowOf(id)
  return { depth: r.depth, path: r.path }
}
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** A free project (one level, types Task and Bug). */
async function freeProject(cookie: string, key = 'FRE', settings: { maxDepth?: number | null } = {}) {
  const scheme = await freeScheme(cookie, { name: `Free ${key}`, ...settings })
  const h = await getHierarchy(cookie, scheme.id)
  const standard = h.levels[0].id
  await addType(cookie, scheme.id, standard, 'Bug')
  const hierarchy = await getHierarchy(cookie, scheme.id)
  const project = await createProject(cookie, { name: `Free ${key}`, key, schemeId: scheme.id })
  return { scheme, hierarchy, ids: typeIds(hierarchy), pid: project.id }
}

type Free = Awaited<ReturnType<typeof freeProject>>
const make = (cookie: string, f: Free, title: string, parentId?: string) =>
  createIssue(cookie, { title, typeId: f.ids.Task, projectId: f.pid, ...(parentId ? { parentId } : {}) })

describe('E4: create', () => {
  it('E4: top level, under a root and at level 8 -> the right path and depth', async () => {
    const { cookie } = await signUp()
    const f = await freeProject(cookie)
    const top = await make(cookie, f, 'Top')
    expect(await position(top.id)).toEqual({ depth: 0, path: [] })
    const chain = [top]
    for (let level = 1; level <= 8; level += 1) chain.push(await make(cookie, f, `L${level}`, chain[level - 1].id))
    expect(await position(chain[1].id)).toEqual({ depth: 1, path: [top.id] })
    const deepest = chain[8]
    expect(await position(deepest.id)).toEqual({ depth: 8, path: chain.slice(0, 8).map((i) => i.id) })
  })

  it('E4: in the strict default project, an epic and its story and sub-task', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const story = await createIssue(cookie, { title: 'Story', parentId: epic.id })
    const sub = await createIssue(cookie, { title: 'Sub', parentId: story.id })
    expect(await position(epic.id)).toEqual({ depth: 0, path: [] })
    expect(await position(story.id)).toEqual({ depth: 1, path: [epic.id] })
    expect(await position(sub.id)).toEqual({ depth: 2, path: [epic.id, story.id] })
  })
})

/** R > A > (B > C > D, B2), and Y > Z > W, in a free project. */
async function forest(cookie: string) {
  const f = await freeProject(cookie)
  const r = await make(cookie, f, 'R')
  const a = await make(cookie, f, 'A', r.id)
  const b = await make(cookie, f, 'B', a.id)
  const c = await make(cookie, f, 'C', b.id)
  const d = await make(cookie, f, 'D', c.id)
  const b2 = await make(cookie, f, 'B2', a.id)
  const y = await make(cookie, f, 'Y')
  const z = await make(cookie, f, 'Z', y.id)
  const w = await make(cookie, f, 'W', z.id)
  return { f, r, a, b, c, d, b2, y, z, w }
}

describe('E5: re-parenting a subtree', () => {
  for (const how of ['move', 'PATCH'] as const) {
    it(`E5: by ${how}, deeper, shallower and to the top level -> I19 holds for every descendant; their updated_at, ranks and types do not change`, async () => {
      const { cookie } = await signUp()
      const { r, a, b, c, d, b2, y, w } = await forest(cookie)
      const run = (parentId: string | null) =>
        how === 'move' ? move(cookie, a.id, { parentId }) : patchIssue(cookie, a.id, { parentId })
      const untouched = async () => {
        const all = await rows()
        return [b, c, d, b2].map((i) => {
          const row = all.find((x) => x.id === i.id)!
          return { id: row.id, updatedAt: row.updatedAt.toISOString(), rank: row.rank, typeId: row.typeId, parentId: row.parentId }
        })
      }
      const before = await untouched()
      await sleep(15)

      expect((await run(w.id)).status).toBe(200) // deeper: A at depth 3
      expect(await position(a.id)).toMatchObject({ depth: 3 })
      expect((await position(b.id)).depth).toBe(4)
      expect((await position(b2.id)).depth).toBe(4)
      expect((await position(c.id)).depth).toBe(5)
      expect((await position(d.id))).toEqual({ depth: 6, path: [y.id, (await rowOf(w.id)).parentId!, w.id, a.id, b.id, c.id] })
      expect(await untouched()).toEqual(before)

      expect((await run(y.id)).status).toBe(200) // shallower: A at depth 1
      expect((await position(d.id)).depth).toBe(4)
      expect((await position(d.id)).path).toEqual([y.id, a.id, b.id, c.id])
      expect(await untouched()).toEqual(before)

      expect((await run(null)).status).toBe(200) // top level
      expect(await position(a.id)).toEqual({ depth: 0, path: [] })
      expect(await position(d.id)).toEqual({ depth: 3, path: [a.id, b.id, c.id] })
      expect(await untouched()).toEqual(before)

      expect((await run(r.id)).status).toBe(200) // and back
      expect(await position(d.id)).toEqual({ depth: 4, path: [r.id, a.id, b.id, c.id] })
      expect(await untouched()).toEqual(before)
    })
  }
})

describe('E6: nothing changes for the same place', () => {
  it('E6: reordering under the same parent, and a PATCH that sends the current parent -> path and depth do not change', async () => {
    const { cookie } = await signUp()
    const { a, b, c, d, b2 } = await forest(cookie)
    const before = await rows()
    expect((await move(cookie, b2.id, { beforeId: b.id })).status).toBe(200)
    expect((await move(cookie, b.id, { afterId: b2.id })).status).toBe(200)
    expect((await patchIssue(cookie, b.id, { parentId: a.id })).status).toBe(200)
    expect((await move(cookie, b.id, { parentId: a.id })).status).toBe(200)
    const after = await rows()
    for (const i of [a, b, c, d, b2]) {
      const was = before.find((r) => r.id === i.id)!
      const now = after.find((r) => r.id === i.id)!
      expect({ path: now.path, depth: now.depth, parentId: now.parentId }).toEqual({ path: was.path, depth: was.depth, parentId: was.parentId })
    }
    // The descendants of B were not rewritten.
    for (const i of [c, d]) {
      expect(after.find((r) => r.id === i.id)!.updatedAt).toEqual(before.find((r) => r.id === i.id)!.updatedAt)
    }
  })
})

describe('E7: moving a nested subtree to another project', () => {
  it('E7: with detach, in the same scheme -> the root has depth 0 and every descendant is shifted up', async () => {
    const { cookie } = await signUp()
    const { f, a, b, c, d, b2 } = await forest(cookie)
    const other = await createProject(cookie, { name: 'Other', key: 'OTH', schemeId: f.scheme.id })
    const res = await post(cookie, `/api/issues/${a.id}/move-to-project`, { projectId: other.id, detach: true })
    expect(res.status).toBe(200)
    expect(await position(a.id)).toEqual({ depth: 0, path: [] })
    expect(await position(b.id)).toEqual({ depth: 1, path: [a.id] })
    expect(await position(b2.id)).toEqual({ depth: 1, path: [a.id] })
    expect(await position(d.id)).toEqual({ depth: 3, path: [a.id, b.id, c.id] })
    expect((await rowOf(d.id)).projectId).toBe(other.id)
  })

  it('E7: a deeper nested root (depth 2) to another scheme with a type mapping', async () => {
    const { cookie } = await signUp()
    const { f, b, c, d } = await forest(cookie)
    const second = await freeProject(cookie, 'SEC')
    const res = await post(cookie, `/api/issues/${b.id}/move-to-project`, {
      projectId: second.pid,
      detach: true,
      typeMap: mapByName(f.hierarchy as Hierarchy, second.hierarchy as Hierarchy),
    })
    expect(res.status).toBe(200)
    expect(await position(b.id)).toEqual({ depth: 0, path: [] })
    expect(await position(c.id)).toEqual({ depth: 1, path: [b.id] })
    expect(await position(d.id)).toEqual({ depth: 2, path: [b.id, c.id] })
    expect((await rowOf(d.id)).typeId).toBe(second.ids.Task)
  })

  it('E7: a top-level root moves with its whole subtree and stays at depth 0', async () => {
    const { cookie } = await signUp()
    const { f, r, a, d } = await forest(cookie)
    const other = await createProject(cookie, { name: 'Other', key: 'OTH', schemeId: f.scheme.id })
    expect((await post(cookie, `/api/issues/${r.id}/move-to-project`, { projectId: other.id })).status).toBe(200)
    expect(await position(r.id)).toEqual({ depth: 0, path: [] })
    expect(await position(a.id)).toEqual({ depth: 1, path: [r.id] })
    expect((await position(d.id)).depth).toBe(4)
  })
})

describe('E8: refused changes leave everything as it was', () => {
  const snapshot = async () => JSON.stringify((await rows()).sort((x, y) => x.id.localeCompare(y.id)))

  it('E8: a refused move, PATCH, promote and project move -> every row is identical', async () => {
    const { cookie } = await signUp()
    const { f, r, a, b, d, y } = await forest(cookie)
    const other = await createProject(cookie, { name: 'Other', key: 'OTH', schemeId: f.scheme.id })
    const before = await snapshot()
    expect((await move(cookie, a.id, { parentId: d.id })).status).toBe(400) // under its own descendant
    expect((await patchIssue(cookie, a.id, { parentId: d.id })).status).toBe(400)
    expect((await move(cookie, a.id, { parentId: a.id })).status).toBe(400)
    expect((await post(cookie, `/api/issues/${r.id}/promote`, {})).status).toBe(400) // no parent
    expect((await post(cookie, `/api/issues/${y.id}/promote`, {})).status).toBe(400)
    expect((await post(cookie, `/api/issues/${b.id}/move-to-project`, { projectId: other.id })).status).toBe(400) // needs detach
    expect((await move(cookie, b.id, { parentId: y.id, typeId: '00000000-0000-4000-8000-000000000000' })).status).toBe(400)
    expect(await snapshot()).toBe(before)
  })

  it('E8: a move that would go past the max depth -> 400 and nothing changes', async () => {
    const { cookie } = await signUp()
    const f = await freeProject(cookie, 'MAX', { maxDepth: 3 })
    const a = await make(cookie, f, 'A')
    const b = await make(cookie, f, 'B', a.id)
    const c = await make(cookie, f, 'C', b.id)
    const x = await make(cookie, f, 'X')
    const x2 = await make(cookie, f, 'X2', x.id)
    const before = await snapshot()
    const res = await move(cookie, x.id, { parentId: c.id })
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).field).toBe('parentId')
    expect((await patchIssue(cookie, x2.id, { parentId: c.id })).status).toBe(400)
    expect(await snapshot()).toBe(before)
  })

  it('E8: in the strict default project, a refused promote and a refused move leave everything as it was', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const story = await createIssue(cookie, { title: 'Story', parentId: epic.id })
    const sub = await createIssue(cookie, { title: 'Sub', parentId: story.id })
    const before = await snapshot()
    expect((await post(cookie, `/api/issues/${sub.id}/promote`, {})).status).toBe(400) // a Sub-task can't sit under the Epic
    expect((await move(cookie, sub.id, { parentId: epic.id })).status).toBe(400)
    expect(await snapshot()).toBe(before)
  })
})

describe('E9: re-parenting while bulk edits run on the same issues', () => {
  it('E9: concurrent moves, PATCHes, promotes and bulk edits -> no 500 and I19 holds', async () => {
    const { cookie } = await signUp()
    const { a, b, c, d, b2, y, z, w } = await forest(cookie)
    const all = [a, b, c, d, b2, y, z, w].map((i) => i.id)
    const bulk = (ids: string[], statusId: string) => post(cookie, '/api/issues/bulk', { ids, statusId })
    for (let round = 0; round < 3; round += 1) {
      const responses = await Promise.all([
        move(cookie, a.id, { parentId: w.id }),
        bulk(all, statusIds.in_progress),
        move(cookie, y.id, { parentId: d.id }),
        bulk([b.id, c.id, d.id, z.id], statusIds.done),
        patchIssue(cookie, b2.id, { parentId: y.id }),
        post(cookie, `/api/issues/${c.id}/promote`, {}),
        bulk([a.id, w.id, y.id], statusIds.todo),
        move(cookie, a.id, { parentId: null }),
        post(cookie, `/api/issues/${d.id}/promote`, {}),
        bulk(all, 'done'),
      ])
      for (const res of responses) expect(res.status, await res.clone().text()).toBeLessThan(500)
      await expectTreeConsistent()
    }
  })
})

describe('E10: cycles', () => {
  it('E10: under itself or a descendant -> 400 with the cycle message', async () => {
    const { cookie } = await signUp()
    const { a, d } = await forest(cookie)
    const message = `${a.key} can't be its own parent or sit under one of its own descendants.`
    for (const parentId of [a.id, d.id]) {
      for (const res of [await move(cookie, a.id, { parentId }), await patchIssue(cookie, a.id, { parentId })]) {
        expect(res.status).toBe(400)
        expect(await body<ErrBody>(res)).toMatchObject({ error: message, field: 'parentId' })
      }
    }
  })

  it('E10: a cycle written straight to the database (it passes both checks) -> list, ancestors and subtree still answer 200', async () => {
    const { cookie } = await signUp()
    const a = await createIssue(cookie, { title: 'A' })
    const b = await createIssue(cookie, { title: 'B' })
    await db.update(issueTable).set({ parentId: b.id, sectionId: null, depth: 1, path: [b.id] }).where(sql`${issueTable.id} = ${a.id}`)
    await db.update(issueTable).set({ parentId: a.id, sectionId: null, depth: 1, path: [a.id] }).where(sql`${issueTable.id} = ${b.id}`)
    const pid = await defaultProjectId()
    expect((await api(`/api/issues?projectId=${pid}`, { cookie })).status).toBe(200)
    expect((await api(`/api/issues/${a.id}/ancestors`, { cookie })).status).toBe(200)
    expect((await api(`/api/issues/${a.id}/subtree`, { cookie })).status).toBe(200)
    expect((await api(`/api/issues/${a.id}/subtree?depth=1`, { cookie })).status).toBe(200)
    expect((await api(`/api/issues/${a.id}/children`, { cookie })).status).toBe(200)
    await resetDatabase() // the cycle has no root, so the afterEach walk would fail
  })
})

// A small seeded generator (mulberry32), so the random run is the same every time.
function seeded(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('E11: path-based queries equal the old recursive ones', () => {
  it('E11: after 200 pseudo-random operations over two projects with extra items, every query agrees', async () => {
    const { cookie } = await signUp()
    const one = await freeProject(cookie, 'ONE')
    const two = { ...(await freeProject(cookie, 'TWO')) }
    const random = seeded(20261218)
    const pick = <T,>(items: T[]): T => items[Math.floor(random() * items.length)]
    const statuses = Object.values(statusIds)
    const created: Issue[] = []
    const statusCounts: Record<number, number> = {}
    const tally = (res: Response) => {
      statusCounts[res.status] = (statusCounts[res.status] ?? 0) + 1
      expect(res.status, `status ${res.status}`).toBeLessThan(500)
      return res
    }

    for (let step = 0; step < 200; step += 1) {
      const live = (await rows()).map((r) => r)
      const op = random()
      const f = random() < 0.5 ? one : two
      if (live.length < 6 || op < 0.3) {
        const parents = live.filter((r) => r.projectId === f.pid)
        const parentId = parents.length > 0 && random() < 0.7 ? pick(parents).id : undefined
        const res = tally(
          await post(cookie, '/api/issues', {
            projectId: f.pid,
            title: `Item ${step}`,
            typeId: f.ids.Task,
            statusId: pick(statuses),
            estimate: Math.floor(random() * 8),
            ...(parentId ? { parentId } : {}),
          }),
        )
        if (res.status === 201) created.push((await body<{ issue: Issue }>(res)).issue)
      } else if (op < 0.55) {
        const subject = pick(live)
        const peers = live.filter((r) => r.projectId === subject.projectId)
        const res = await move(cookie, subject.id, { parentId: random() < 0.25 ? null : pick(peers).id })
        tally(res)
      } else if (op < 0.65) {
        const subject = pick(live)
        const peers = live.filter((r) => r.projectId === subject.projectId)
        tally(await patchIssue(cookie, subject.id, { parentId: random() < 0.25 ? null : pick(peers).id }))
      } else if (op < 0.75) {
        tally(await post(cookie, `/api/issues/${pick(live).id}/promote`, {}))
      } else if (op < 0.82) {
        const subject = pick(live)
        const otherPid = subject.projectId === one.pid ? two.pid : one.pid
        tally(await post(cookie, `/api/issues/${subject.id}/move-to-project`, { projectId: otherPid, detach: true, typeMap: mapByName(one.hierarchy as Hierarchy, two.hierarchy as Hierarchy) }))
      } else if (op < 0.92) {
        const tops = live.filter((r) => r.parentId === null)
        const subject = pick(tops)
        const otherPid = subject.projectId === one.pid ? two.pid : one.pid
        tally(await addToProject(cookie, subject.id, otherPid))
      } else {
        const subject = pick(live)
        tally(await post(cookie, '/api/issues/bulk', { ids: [subject.id], statusId: pick(statuses) }))
        const extra = await db.execute<{ issue_id: string; project_id: string }>(sql`select issue_id, project_id from issue_project`)
        if (extra.rows.length > 0 && random() < 0.5) {
          const e = pick(extra.rows)
          tally(await removeFromProject(cookie, e.issue_id, e.project_id))
        }
      }
    }
    // The run actually exercised the tree: some deep issues, some extra items, and both kinds of outcome.
    const all = await rows()
    expect(all.length).toBeGreaterThan(20)
    expect(Math.max(...all.map((r) => r.depth))).toBeGreaterThanOrEqual(3)
    const extras = await db.execute<{ n: number }>(sql`select count(*)::int as n from issue_project`)
    expect(extras.rows[0].n).toBeGreaterThan(0)
    expect(statusCounts[200] ?? 0).toBeGreaterThan(20)
    await expectTreeConsistent()

    const ids = (r: { rows: { id: string }[] }) => r.rows.map((x) => x.id).sort()
    for (const pid of [one.pid, two.pid]) {
      const now = await db.execute<{ id: string }>(sql`select id from ${listedIssueIds(pid)} as t`)
      const was = await db.execute<{ id: string }>(sql`select id from ${recursiveListedIssueIds(pid)} as t`)
      expect(ids(now), 'listed ids').toEqual(ids(was))
      expect(ids(now).length).toBeGreaterThan(0)

      const rollNow = await getRollups(db, { projectId: pid })
      const rollWas = await recursiveRollups(db, { projectId: pid })
      expect([...rollNow].sort(), 'rollups by project').toEqual([...rollWas].sort())
      expect(rollNow.size).toBeGreaterThan(0)

      const roots = await db.execute<{ id: string }>(sql`select id from issue where parent_id is null and project_id = ${pid}::uuid`)
      for (const max of [0, 1, 2, 3]) {
        const n = await db.execute<{ id: string }>(sql`select id from ${deeperThan(sql`i.project_id = ${pid}::uuid`, max)} as t`)
        const w = await db.execute<{ id: string }>(sql`select id from ${recursiveDeeperThan(sql`r.parent_id is null and r.project_id = ${pid}::uuid`, max)} as t`)
        expect(ids(n), `deeperThan project ${max}`).toEqual(ids(w))
      }
      expect(roots.rows.length).toBeGreaterThan(0)
    }
    const everyId = all.map((r) => r.id)
    expect([...(await getRollups(db, everyId))].sort(), 'rollups by id list').toEqual([...(await recursiveRollups(db, everyId))].sort())

    for (const row of all) {
      expect((await getAncestors(db, row.id)).map((r) => r.id), `ancestors of ${row.id}`).toEqual((await recursiveAncestors(db, row.id)).map((r) => r.id))
      expect(await subtreeLevels(db, row.id), `levels of ${row.id}`).toBe(await recursiveSubtreeLevels(db, row.id))

      const expected = await recursiveDescendants(db, row.id)
      const subtree = await getSubtree(db, row)
      expect(subtree.map((r) => r.id).sort(), `subtree of ${row.id}`).toEqual(expected.map((r) => r.id).sort())
      const seen = new Set<string>([row.id])
      for (const item of subtree) {
        expect(seen.has(item.parentId!), 'parent before child').toBe(true)
        seen.add(item.id)
      }
      for (const levels of [1, 2]) {
        const limited = await getSubtree(db, row, levels)
        expect(limited.map((r) => r.id).sort()).toEqual(expected.filter((e) => e.below <= levels).map((e) => e.id).sort())
      }
      for (const max of [1, 2]) {
        const n = await db.execute<{ id: string }>(sql`select id from ${deeperThan(sql`i.id = ${row.id}::uuid or i.path @> array[${row.id}::uuid]`, max, row.depth)} as t`)
        const w = await db.execute<{ id: string }>(sql`select id from ${recursiveDeeperThan(sql`r.id = ${row.id}::uuid`, max)} as t`)
        expect(ids(n), `deeperThan ${max} under ${row.id}`).toEqual(ids(w))
      }
    }
  }, 180_000)
})
