import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { Issue } from '../../shared/issue.ts'
import { rankBetween } from '../../shared/rank.ts'
import { db } from '../db/index.ts'
import { issue as issueTable } from '../db/schema.ts'
import { api, body, closeDatabase, defaultProjectId, defaultTypeIds, resetDatabase, signUp } from '../test/helpers.ts'

beforeEach(resetDatabase)
afterAll(closeDatabase)

describe('E19: GET /api/issues with 5,000 issues', () => {
  it('E19: returns all 5,000 in under 3 seconds with correct rollups', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const projectId = await defaultProjectId()
    const rows: (typeof issueTable.$inferInsert)[] = []
    let rank: string | null = null
    const next = () => (rank = rankBetween(rank, null))
    const epics: string[] = []
    const stories: string[] = []
    const rowFor = (title: string, typeId: string, parentId: string | null) => {
      const id = crypto.randomUUID()
      rows.push({ id, projectId, number: rows.length + 1, title, typeId, parentId, rank: next() })
      return id
    }
    for (let i = 0; i < 500; i++) epics.push(rowFor(`Epic ${i}`, ids.Epic, null))
    for (let i = 0; i < 2000; i++) stories.push(rowFor(`Story ${i}`, ids.Story, epics[i % 500]))
    for (let i = 0; i < 2500; i++) rowFor(`Sub ${i}`, ids['Sub-task'], stories[i % 2000])
    expect(rows).toHaveLength(5000)
    // Parents must exist before children; rows are already in that order.
    for (let i = 0; i < rows.length; i += 500) await db.insert(issueTable).values(rows.slice(i, i + 500))

    const start = performance.now()
    const res = await api(`/api/issues?projectId=${projectId}`, { cookie })
    const elapsed = performance.now() - start
    expect(res.status).toBe(200)
    const issues = (await body<{ issues: Issue[] }>(res)).issues
    expect(issues).toHaveLength(5000)
    expect(elapsed).toBeLessThan(3000)

    // Epic 0: 4 stories (0, 500, 1000, 1500) + their sub-tasks. Descendants counted from the data.
    const epic0 = issues.find((i) => i.id === epics[0])!
    const parentOf = new Map(issues.map((i) => [i.id, i.parentId]))
    let descendants = 0
    for (const i of issues) {
      let p = parentOf.get(i.id) ?? null
      while (p) {
        if (p === epics[0]) {
          descendants++
          break
        }
        p = parentOf.get(p) ?? null
      }
    }
    expect(descendants).toBeGreaterThan(4)
    expect(epic0.rollup?.total).toBe(descendants)
  }, 60_000)
})
