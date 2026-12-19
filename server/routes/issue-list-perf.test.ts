import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { Issue } from '../../shared/issue.ts'
import { rankBetween } from '../../shared/rank.ts'
import { db } from '../db/index.ts'
import { issue as issueTable } from '../db/schema.ts'
import { withTreePaths } from '../test/tree-helpers.ts'
import { api, body, closeDatabase, defaultProjectId, defaultSectionId, defaultTypeIds, defaultStatusIds, resetDatabase, signUp } from '../test/helpers.ts'

let statusIds: Awaited<ReturnType<typeof defaultStatusIds>>
beforeEach(async () => {
  await resetDatabase()
  statusIds = await defaultStatusIds()
})
afterAll(closeDatabase)

describe('E19: GET /api/issues with 5,000 issues', () => {
  it('E19: returns all 5,000 in under 3 seconds with correct rollups', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const projectId = await defaultProjectId()
    const sectionId = await defaultSectionId()
    const rows: (typeof issueTable.$inferInsert)[] = []
    let rank: string | null = null
    const next = () => (rank = rankBetween(rank, null))
    const epics: string[] = []
    const stories: string[] = []
    const rowFor = (title: string, typeId: string, parentId: string | null) => {
      const id = crypto.randomUUID()
      rows.push({ id, projectId, number: rows.length + 1, title, typeId, parentId, sectionId: parentId ? null : sectionId, rank: next(), statusId: statusIds.todo })
      return id
    }
    for (let i = 0; i < 500; i++) epics.push(rowFor(`Epic ${i}`, ids.Epic, null))
    for (let i = 0; i < 2000; i++) stories.push(rowFor(`Story ${i}`, ids.Story, epics[i % 500]))
    for (let i = 0; i < 2500; i++) rowFor(`Sub ${i}`, ids['Sub-task'], stories[i % 2000])
    expect(rows).toHaveLength(5000)
    // Parents must exist before children; rows are already in that order.
    const treeRows = withTreePaths(rows)
    for (let i = 0; i < rows.length; i += 500) await db.insert(issueTable).values(treeRows.slice(i, i + 500))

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

describe('E31: a project that lists 5,000 issues, 2,000 of them below one extra item', () => {
  it('E31: GET /api/issues?projectId= returns them all in under 3 seconds with correct roll-ups', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const homeId = await defaultProjectId()
    const homeSection = await defaultSectionId()
    const created = await api('/api/projects', {
      method: 'POST',
      body: JSON.stringify({ name: 'Operations', key: 'OPS' }),
      cookie,
    })
    expect(created.status).toBe(201)
    const opsProject = (await body<{ project: { id: string; sections: { id: string }[] } }>(created)).project
    const opsId = opsProject.id

    let rank: string | null = null
    const next = () => (rank = rankBetween(rank, null))
    const rows: (typeof issueTable.$inferInsert)[] = []
    const epicId = crypto.randomUUID()
    // BRK: one epic with 2,000 stories below it.
    rows.push({ id: epicId, projectId: homeId, number: 1, title: 'Big epic', typeId: ids.Epic, sectionId: homeSection, rank: next(), statusId: statusIds.todo })
    for (let i = 0; i < 2000; i++) {
      rows.push({ id: crypto.randomUUID(), projectId: homeId, number: i + 2, title: `Story ${i}`, typeId: ids.Story, parentId: epicId, sectionId: null, rank: next(), statusId: statusIds.todo })
    }
    // OPS: 2,999 own root tasks.
    for (let i = 0; i < 2999; i++) {
      rows.push({ id: crypto.randomUUID(), projectId: opsId, number: i + 1, title: `Ops ${i}`, typeId: ids.Task, sectionId: opsProject.sections[0].id, rank: next(), statusId: statusIds.todo })
    }
    const treeRows = withTreePaths(rows)
    for (let i = 0; i < rows.length; i += 500) await db.insert(issueTable).values(treeRows.slice(i, i + 500))

    const add = await api(`/api/issues/${epicId}/projects`, {
      method: 'POST',
      body: JSON.stringify({ projectId: opsId }),
      cookie,
    })
    expect(add.status).toBe(201)

    const start = performance.now()
    const res = await api(`/api/issues?projectId=${opsId}`, { cookie })
    const elapsed = performance.now() - start
    expect(res.status).toBe(200)
    const issues = (await body<{ issues: Issue[] }>(res)).issues
    expect(issues).toHaveLength(5000)
    expect(elapsed).toBeLessThan(3000)
    const epic = issues.find((i) => i.id === epicId)!
    expect(epic.rollup?.total).toBe(2000)
    expect(epic.extraProjects.map((p) => p.projectId)).toEqual([opsId])
  }, 60_000)
})
