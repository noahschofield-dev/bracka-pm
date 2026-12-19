// Performance budgets B1 to B4 of "Fast trees and conversions" (Phase 3 of "Flexible hierarchy").
// One free project with 10,000 items on 10 levels: 20 branches of 500. Each branch is a chain of 10
// items, plus 100 extra children under its level 2 item and 390 spread evenly under its items on
// levels 1 and 3 to 9. Each figure is the median of 5 runs after one warm-up; the medians are printed.
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Issue } from '../../shared/issue.ts'
import { rankBetween } from '../../shared/rank.ts'
import { db } from '../db/index.ts'
import { issue as issueTable } from '../db/schema.ts'
import { api, body, closeDatabase, defaultStatusIds, resetDatabase, signUp } from '../test/helpers.ts'
import { createProject } from '../test/project-helpers.ts'
import { freeScheme, typeIds } from '../test/scheme-helpers.ts'
import { expectTreeConsistent, getHierarchy, send, withTreePaths } from '../test/tree-helpers.ts'
import { getRollups } from './queries.ts'

const BRANCHES = 20
const BUDGET_MS = { B1: 200, B2: 200, B3: 200, B4: 3000 }

let cookie = ''
let projectId = ''
const branchRoots: string[] = []
const chains: string[][] = []
const measured: Record<string, number> = {}
let statusIds: Awaited<ReturnType<typeof defaultStatusIds>>

async function median(run: () => Promise<void>): Promise<number> {
  await run() // warm-up
  const times: number[] = []
  for (let i = 0; i < 5; i += 1) {
    const start = performance.now()
    await run()
    times.push(performance.now() - start)
  }
  return times.sort((a, b) => a - b)[2]
}

beforeAll(async () => {
  await resetDatabase()
  statusIds = await defaultStatusIds()
  ;({ cookie } = await signUp())
  const scheme = await freeScheme(cookie, { name: 'Perf' })
  const taskId = typeIds(await getHierarchy(cookie, scheme.id)).Task
  const project = await createProject(cookie, { name: 'Perf', key: 'PRF', schemeId: scheme.id })
  projectId = project.id
  const sectionId = project.sections[0].id

  const rows: (typeof issueTable.$inferInsert)[] = []
  let rank: string | null = null
  const row = (title: string, parentId: string | null) => {
    const id = crypto.randomUUID()
    rank = rankBetween(rank, null)
    rows.push({ id, projectId, number: rows.length + 1, title, typeId: taskId, parentId, sectionId: parentId ? null : sectionId, rank, ...(rows.length % 3 === 0 ? { statusId: statusIds.done, completedAt: new Date() } : { statusId: statusIds.todo }), estimate: rows.length % 5 })
    return id
  }
  for (let b = 0; b < BRANCHES; b += 1) {
    const chain: string[] = []
    for (let level = 1; level <= 10; level += 1) chain.push(row(`B${b} L${level}`, level === 1 ? null : chain[level - 2]))
    for (let i = 0; i < 100; i += 1) row(`B${b} wide ${i}`, chain[1])
    const spread = [chain[0], ...chain.slice(2, 9)] // levels 1 and 3 to 9
    for (let i = 0; i < 390; i += 1) row(`B${b} spread ${i}`, spread[i % spread.length])
    branchRoots.push(chain[0])
    chains.push(chain)
  }
  expect(rows).toHaveLength(10_000)
  const treeRows = withTreePaths(rows)
  for (let i = 0; i < treeRows.length; i += 500) await db.insert(issueTable).values(treeRows.slice(i, i + 500))
  await db.execute(sql`analyze issue`)
}, 120_000)

afterAll(async () => {
  console.log(`Tree budgets, medians of 5 runs after a warm-up: ${JSON.stringify(measured)}`)
  await closeDatabase()
})

describe('performance budgets on 10,000 items', () => {
  it('the seed has the shape the spec describes', async () => {
    const result = await db.execute<{ n: number; deepest: number }>(sql`select count(*)::int as n, max(depth)::int as deepest from issue`)
    expect(result.rows[0]).toEqual({ n: 10_000, deepest: 9 }) // depth is 0-based: 10 levels
    await expectTreeConsistent()
  })

  it(`B1: GET /api/issues/:id/subtree on a 500-item branch < ${BUDGET_MS.B1} ms`, async () => {
    let size = 0
    measured.B1 = await median(async () => {
      const res = await api(`/api/issues/${branchRoots[3]}/subtree`, { cookie })
      expect(res.status).toBe(200)
      size = (await body<{ issues: Issue[] }>(res)).issues.length
    })
    expect(size).toBe(500)
    expect(measured.B1).toBeLessThan(BUDGET_MS.B1)
  }, 60_000)

  it(`B2: getRollups for 100 items (20 branch roots, 80 chain items on levels 2 to 5) < ${BUDGET_MS.B2} ms`, async () => {
    const ids = [...branchRoots, ...chains.flatMap((chain) => chain.slice(1, 5))]
    expect(ids).toHaveLength(100)
    let size = 0
    measured.B2 = await median(async () => {
      size = (await getRollups(db, ids)).size
    })
    expect(size).toBe(100)
    expect(measured.B2).toBeLessThan(BUDGET_MS.B2)
  }, 60_000)

  it(`B3: POST /api/issues/:id/move of a 500-item branch under another branch's root < ${BUDGET_MS.B3} ms`, async () => {
    let run = 0
    measured.B3 = await median(async () => {
      const res = await api(`/api/issues/${branchRoots[run]}/move`, { ...send('POST', { parentId: branchRoots[10 + run] }), cookie })
      expect(res.status).toBe(200)
      run += 1
    })
    expect(measured.B3).toBeLessThan(BUDGET_MS.B3)
    await expectTreeConsistent()
    const moved = await db.execute<{ n: number }>(sql`select count(*)::int as n from issue where path @> array[${branchRoots[10]}::uuid]`)
    expect(moved.rows[0].n).toBe(499 + 500)
  }, 60_000)

  it(`B4: GET /api/issues?projectId= for all 10,000 < ${BUDGET_MS.B4} ms`, async () => {
    let size = 0
    measured.B4 = await median(async () => {
      const res = await api(`/api/issues?projectId=${projectId}`, { cookie })
      expect(res.status).toBe(200)
      size = (await body<{ issues: Issue[] }>(res)).issues.length
    })
    expect(size).toBe(10_000)
    expect(measured.B4).toBeLessThan(BUDGET_MS.B4)
  }, 60_000)
})
