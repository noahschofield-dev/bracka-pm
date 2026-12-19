import { eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { Issue } from '../../shared/issue.ts'
import type { Project } from '../../shared/project.ts'
import { db } from '../db/index.ts'
import { issue as issueTable, issueProject, projectSection } from '../db/schema.ts'
import {
  api,
  body,
  closeDatabase,
  defaultProjectId,
  defaultSectionId,
  defaultTypeIds,
  defaultStatusIds,
  resetDatabase,
  signUp,
} from '../test/helpers.ts'
import {
  addToProject,
  archiveProject,
  createProject,
  createSection,
  deleteSection,
  listProjects,
  updateSection,
} from '../test/project-helpers.ts'
import { createIssue, listIssues, send, type ErrBody } from '../test/tree-helpers.ts'

let statusIds: Awaited<ReturnType<typeof defaultStatusIds>>
beforeEach(async () => {
  await resetDatabase()
  statusIds = await defaultStatusIds()
})
afterAll(closeDatabase)

const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000'

async function sectionsOf(cookie: string, projectId: string) {
  return (await listProjects(cookie)).find((p) => p.id === projectId)!.sections
}
async function addSection(cookie: string, projectId: string, name: string): Promise<Project> {
  const res = await createSection(cookie, projectId, name)
  expect(res.status).toBe(201)
  return (await body<{ project: Project }>(res)).project
}
const positions = (p: { sections: { position: number }[] }) => p.sections.map((s) => s.position)

describe('E4: authentication on every new section route', () => {
  it('E4: no session gives 401 on the three section routes', async () => {
    const p = await defaultProjectId()
    const s = await defaultSectionId()
    expect((await api(`/api/projects/${p}/sections`, send('POST', { name: 'X' }))).status).toBe(401)
    expect((await api(`/api/projects/${p}/sections/${s}`, send('PATCH', { name: 'X' }))).status).toBe(401)
    expect((await api(`/api/projects/${p}/sections/${s}?moveTo=${s}`, send('DELETE'))).status).toBe(401)
  })
})

describe('E5: default section', () => {
  it('E5: a new project has one "Untitled section" at position 0', async () => {
    const { cookie } = await signUp()
    const created = await createProject(cookie, { name: 'Operations', key: 'OPS' })
    expect(created.sections).toHaveLength(1)
    expect(created.sections[0]).toMatchObject({ name: 'Untitled section', position: 0 })
    expect((await sectionsOf(cookie, created.id)).map((s) => s.name)).toEqual(['Untitled section'])
  })

  it('E5: the seeded BRK project has its section, and GET /api/projects returns sections in position order', async () => {
    const { cookie } = await signUp()
    const brk = await defaultProjectId()
    await addSection(cookie, brk, 'Backlog')
    await addSection(cookie, brk, 'Done')
    const list = await sectionsOf(cookie, brk)
    expect(list.map((s) => [s.name, s.position])).toEqual([
      ['Untitled section', 0],
      ['Backlog', 1],
      ['Done', 2],
    ])
  })
})

describe('E6: section names', () => {
  it('E6: blank name and 101 characters are refused with 400 and the right messages; 100 is fine', async () => {
    const { cookie } = await signUp()
    const brk = await defaultProjectId()
    for (const name of ['', '   ', 'x'.repeat(101)]) {
      expect((await createSection(cookie, brk, name)).status).toBe(400)
    }
    expect((await body<ErrBody>(await createSection(cookie, brk, ' '))).error).toBe('Name is required')
    expect((await body<ErrBody>(await createSection(cookie, brk, 'x'.repeat(101)))).error).toBe(
      'Name must be 100 characters or fewer',
    )
    expect((await createSection(cookie, brk, 'x'.repeat(100))).status).toBe(201)
    expect(await sectionsOf(cookie, brk)).toHaveLength(2)
  })

  it('E6: an empty PATCH is 400 "Nothing to update"', async () => {
    const { cookie } = await signUp()
    const brk = await defaultProjectId()
    const s = await defaultSectionId()
    const res = await updateSection(cookie, brk, s, {})
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).error).toBe('Nothing to update')
  })

  it('E6: the name is trimmed, and a name already used in the project is allowed', async () => {
    const { cookie } = await signUp()
    const brk = await defaultProjectId()
    const p1 = await addSection(cookie, brk, '  Backlog ')
    expect(p1.sections[1].name).toBe('Backlog')
    const p2 = await addSection(cookie, brk, 'Backlog')
    expect(p2.sections.map((s) => s.name)).toEqual(['Untitled section', 'Backlog', 'Backlog'])
    const res = await updateSection(cookie, brk, p2.sections[0].id, { name: '  Backlog  ' })
    expect(res.status).toBe(200)
    expect((await sectionsOf(cookie, brk)).map((s) => s.name)).toEqual(['Backlog', 'Backlog', 'Backlog'])
  })

  it('E6: a rename that is blank or too long is refused', async () => {
    const { cookie } = await signUp()
    const brk = await defaultProjectId()
    const s = await defaultSectionId()
    expect((await updateSection(cookie, brk, s, { name: '' })).status).toBe(400)
    expect((await updateSection(cookie, brk, s, { name: 'y'.repeat(101) })).status).toBe(400)
    expect((await sectionsOf(cookie, brk))[0].name).toBe('Untitled section')
  })
})

describe('E7: order of sections', () => {
  it('E7: create adds last; moves in both directions keep positions 0 to n-1', async () => {
    const { cookie } = await signUp()
    const brk = await defaultProjectId()
    await addSection(cookie, brk, 'B')
    await addSection(cookie, brk, 'C')
    const p = await addSection(cookie, brk, 'D')
    expect(p.sections.map((s) => s.name)).toEqual(['Untitled section', 'B', 'C', 'D'])
    expect(positions(p)).toEqual([0, 1, 2, 3])
    const [a, b, c, d] = p.sections

    let res = await updateSection(cookie, brk, a.id, { position: 2 })
    expect(res.status).toBe(200)
    let out = (await body<{ project: Project }>(res)).project
    expect(out.sections.map((s) => s.id)).toEqual([b.id, c.id, a.id, d.id])
    expect(positions(out)).toEqual([0, 1, 2, 3])

    res = await updateSection(cookie, brk, d.id, { position: 0 })
    out = (await body<{ project: Project }>(res)).project
    expect(out.sections.map((s) => s.id)).toEqual([d.id, b.id, c.id, a.id])
    expect(positions(out)).toEqual([0, 1, 2, 3])

    res = await updateSection(cookie, brk, c.id, { name: 'C2', position: 3 })
    out = (await body<{ project: Project }>(res)).project
    expect(out.sections.map((s) => s.name)).toEqual(['D', 'B', 'Untitled section', 'C2'])
    expect(positions(out)).toEqual([0, 1, 2, 3])
  })

  it('E7: a position beyond the end is 400 on position, nothing changes', async () => {
    const { cookie } = await signUp()
    const brk = await defaultProjectId()
    const s = await defaultSectionId()
    await addSection(cookie, brk, 'B')
    const res = await updateSection(cookie, brk, s, { position: 2 })
    expect(res.status).toBe(400)
    expect(await body<ErrBody>(res)).toMatchObject({ error: 'Position is out of range', field: 'position' })
    expect((await sectionsOf(cookie, brk)).map((x) => x.name)).toEqual(['Untitled section', 'B'])
    expect((await updateSection(cookie, brk, s, { position: -1 })).status).toBe(400)
    expect((await updateSection(cookie, brk, s, { position: 0.5 })).status).toBe(400)
  })
})

describe('E8 and E9: refused deletes', () => {
  it("E8: delete without moveTo, with itself, another project's section or an unknown one is 400 on moveTo and changes nothing", async () => {
    const { cookie } = await signUp()
    const brk = await defaultProjectId()
    const first = await defaultSectionId()
    const ops = await createProject(cookie, { name: 'Operations', key: 'OPS' })
    const second = (await addSection(cookie, brk, 'B')).sections[1].id
    const task = await createIssue(cookie, { title: 'Held' })
    for (const moveTo of [undefined, first, ops.sections[0].id, UNKNOWN_ID, 'not-a-uuid']) {
      const res = await deleteSection(cookie, brk, first, moveTo)
      expect(res.status, String(moveTo)).toBe(400)
      expect((await body<ErrBody>(res)).field).toBe('moveTo')
    }
    expect((await sectionsOf(cookie, brk)).map((s) => s.id)).toEqual([first, second])
    expect((await listIssues(cookie)).find((i) => i.id === task.id)!.sectionId).toBe(first)
  })

  it('E8: messages for the missing and the same-section cases', async () => {
    const { cookie } = await signUp()
    const brk = await defaultProjectId()
    const first = await defaultSectionId()
    await addSection(cookie, brk, 'B')
    expect((await body<ErrBody>(await deleteSection(cookie, brk, first))).error).toBe(
      'Choose a section to move its work items to',
    )
    expect((await body<ErrBody>(await deleteSection(cookie, brk, first, first))).error).toBe(
      'Choose another section of this project',
    )
  })

  it('E9: deleting the only section is 400 "A project needs at least one section."', async () => {
    const { cookie } = await signUp()
    const brk = await defaultProjectId()
    const only = await defaultSectionId()
    const res = await deleteSection(cookie, brk, only, only)
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).error).toBe('A project needs at least one section.')
    expect(await sectionsOf(cookie, brk)).toHaveLength(1)
  })
})

describe('E10 and E11: deleting a section that holds items', () => {
  it('E10: home and extra items all move to the chosen section, same order, updatedAt unchanged', async () => {
    const { cookie } = await signUp()
    const ops = await createProject(cookie, { name: 'Operations', key: 'OPS' })
    const opsFirst = ops.sections[0].id
    const opsB = (await addSection(cookie, ops.id, 'OPS B')).sections[1].id
    const opsC = (await addSection(cookie, ops.id, 'OPS C')).sections[2].id
    const brkFirst = await defaultSectionId()

    const h1 = await createIssue(cookie, { title: 'Home 1', projectId: ops.id })
    const h2 = await createIssue(cookie, { title: 'Home 2', projectId: ops.id })
    const x1 = await createIssue(cookie, { title: 'Extra 1' })
    const x2 = await createIssue(cookie, { title: 'Extra 2' })
    expect((await addToProject(cookie, x1.id, ops.id)).status).toBe(201)
    expect((await addToProject(cookie, x2.id, ops.id)).status).toBe(201)
    const set = (id: string, section: string) =>
      api(`/api/issues/${id}/projects/${ops.id}`, { ...send('PATCH', { sectionId: section }), cookie })
    expect((await set(h1.id, opsB)).status).toBe(200)
    expect((await set(x1.id, opsB)).status).toBe(200)
    expect((await set(x2.id, opsB)).status).toBe(200)

    const before = await listIssues(cookie, ops.id)
    const orderBefore = before.map((i) => i.id)
    expect(orderBefore).toHaveLength(4)
    // Updated-at as stored after the section changes above and before the delete.
    const updatedBefore = Object.fromEntries(before.map((i) => [i.id, i.updatedAt]))
    const brkBefore = await listIssues(cookie)
    const extraRanksBefore = Object.fromEntries(
      before.filter((i) => i.projectId !== ops.id).map((i) => [i.id, i.extraProjects[0].rank]),
    )

    const res = await deleteSection(cookie, ops.id, opsB, opsC)
    expect(res.status).toBe(200)
    const out = (await body<{ project: Project }>(res)).project
    expect(out.sections.map((s) => s.id)).toEqual([opsFirst, opsC])
    expect(positions(out)).toEqual([0, 1])

    const after = await listIssues(cookie, ops.id)
    expect(after.map((i) => i.id)).toEqual(orderBefore)
    for (const i of after) {
      expect(i.updatedAt).toBe(updatedBefore[i.id])
      const placement =
        i.projectId === ops.id ? i.sectionId : i.extraProjects.find((p) => p.projectId === ops.id)!.sectionId
      expect(placement).toBe(i.id === h2.id ? opsFirst : opsC)
      if (i.projectId !== ops.id) expect(i.extraProjects[0].rank).toBe(extraRanksBefore[i.id])
    }
    // BRK's own view of x1 and x2 is unaffected.
    const brkAfter = await listIssues(cookie)
    expect(brkAfter.find((i) => i.id === x1.id)!.sectionId).toBe(brkFirst)
    expect(brkAfter.map((i) => i.id)).toEqual(brkBefore.map((i) => i.id))

    // Nothing is orphaned.
    expect(await db.select().from(issueTable).where(eq(issueTable.sectionId, opsB))).toEqual([])
    expect(await db.select().from(issueProject).where(eq(issueProject.sectionId, opsB))).toEqual([])
    expect(await db.select().from(projectSection).where(eq(projectSection.id, opsB))).toEqual([])
  })

  it('E10: only root items change section; a child stays null', async () => {
    const { cookie } = await signUp()
    const brk = await defaultProjectId()
    const first = await defaultSectionId()
    const second = (await addSection(cookie, brk, 'B')).sections[1].id
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const child = await createIssue(cookie, { title: 'Child', parentId: epic.id })
    expect((await deleteSection(cookie, brk, first, second)).status).toBe(200)
    const list = await listIssues(cookie)
    expect(list.find((i) => i.id === epic.id)!.sectionId).toBe(second)
    expect(list.find((i) => i.id === child.id)!.sectionId).toBeNull()
  })

  it('E11: deleting the first section makes the next one the target for new items', async () => {
    const { cookie } = await signUp()
    const brk = await defaultProjectId()
    const first = await defaultSectionId()
    const second = (await addSection(cookie, brk, 'B')).sections[1].id
    expect((await deleteSection(cookie, brk, first, second)).status).toBe(200)
    const created = await createIssue(cookie, { title: 'New after delete' })
    expect(created.sectionId).toBe(second)
  })
})

describe('E12: section ids', () => {
  it('E12: a section of another project, an unknown or a malformed id is 404', async () => {
    const { cookie } = await signUp()
    const brk = await defaultProjectId()
    const ops = await createProject(cookie, { name: 'Operations', key: 'OPS' })
    const foreign = ops.sections[0].id
    await addSection(cookie, brk, 'B')
    const first = await defaultSectionId()
    for (const id of [foreign, UNKNOWN_ID, 'nope']) {
      expect((await updateSection(cookie, brk, id, { name: 'X' })).status, `patch ${id}`).toBe(404)
      expect((await deleteSection(cookie, brk, id, first)).status, `delete ${id}`).toBe(404)
    }
    expect((await createSection(cookie, UNKNOWN_ID, 'X')).status).toBe(404)
    expect((await createSection(cookie, 'nope', 'X')).status).toBe(404)
    expect((await sectionsOf(cookie, ops.id)).map((s) => s.name)).toEqual(['Untitled section'])
  })
})

describe('E13: archived project', () => {
  it('E13: every section write gives 400 with the archived message', async () => {
    const { cookie } = await signUp()
    const ops = await createProject(cookie, { name: 'Operations', key: 'OPS' })
    const second = (await addSection(cookie, ops.id, 'B')).sections[1].id
    const first = ops.sections[0].id
    expect((await archiveProject(cookie, ops.id)).status).toBe(200)
    const results = [
      await createSection(cookie, ops.id, 'C'),
      await updateSection(cookie, ops.id, first, { name: 'Renamed' }),
      await deleteSection(cookie, ops.id, first, second),
    ]
    for (const res of results) {
      expect(res.status).toBe(400)
      expect((await body<ErrBody>(res)).error).toMatch(/archived/i)
    }
    expect((await sectionsOf(cookie, ops.id)).map((s) => s.name)).toEqual(['Untitled section', 'B'])
  })
})

describe('E14: deleting a section under concurrency', () => {
  it('E14: deleting while creating items and bulk-editing them finishes with no deadlock and no orphans', async () => {
    const { cookie } = await signUp()
    const brk = await defaultProjectId()
    const first = await defaultSectionId()
    const second = (await addSection(cookie, brk, 'B')).sections[1].id
    const seeded: Issue[] = []
    for (let i = 0; i < 8; i++) seeded.push(await createIssue(cookie, { title: `Seed ${i}` }))

    const jobs: Promise<Response>[] = [deleteSection(cookie, brk, first, second)]
    for (let i = 0; i < 6; i++) {
      jobs.push(api('/api/issues', { ...send('POST', { title: `Racing ${i}`, projectId: brk }), cookie }))
    }
    for (let i = 0; i < 3; i++) {
      jobs.push(
        api('/api/issues/bulk', { ...send('POST', { ids: seeded.map((s) => s.id), statusId: statusIds.in_progress }), cookie }),
      )
    }
    const results = await Promise.all(jobs)
    for (const res of results) expect(res.status, await res.clone().text()).toBeLessThan(500)
    expect(results[0].status).toBe(200)
    for (let i = 1; i <= 6; i++) expect(results[i].status).toBe(201)

    const list = await listIssues(cookie)
    expect(list).toHaveLength(14)
    for (const i of list) expect(i.sectionId).toBe(second)
    expect((await sectionsOf(cookie, brk)).map((s) => s.id)).toEqual([second])
  }, 30_000)
})
