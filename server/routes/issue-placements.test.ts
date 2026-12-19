import { afterAll, beforeEach, describe, expect, it, afterEach } from 'vitest'
import type { Issue, MoveToProjectResult } from '../../shared/issue.ts'
import type { Project } from '../../shared/project.ts'
import { db } from '../db/index.ts'
import { issue as issueTable, issueProject } from '../db/schema.ts'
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
  byKey,
  createProject,
  createSection,
  issueByKey,
  listProjects,
  removeFromProject,
  setSection,
} from '../test/project-helpers.ts'
import { createIssue, listIssues, send, type ErrBody, expectTreeConsistent } from '../test/tree-helpers.ts'

let statusIds: Awaited<ReturnType<typeof defaultStatusIds>>
beforeEach(async () => {
  await resetDatabase()
  statusIds = await defaultStatusIds()
})
afterEach(expectTreeConsistent)
afterAll(closeDatabase)

const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000'

const move = (cookie: string, id: string, payload: unknown) =>
  api(`/api/issues/${id}/move`, { ...send('POST', payload), cookie })
const patch = (cookie: string, id: string, payload: unknown) =>
  api(`/api/issues/${id}`, { ...send('PATCH', payload), cookie })
const moveToProject = (cookie: string, id: string, payload: unknown) =>
  api(`/api/issues/${id}/move-to-project`, { ...send('POST', payload), cookie })
/** Finds an issue by id: there is no GET /api/issues/:id, so look in every project's list. */
async function getIssue(cookie: string, id: string): Promise<Issue> {
  for (const p of await listProjects(cookie)) {
    const found = (await listIssues(cookie, p.id)).find((i) => i.id === id && i.projectId === p.id)
    if (found) return found
  }
  throw new Error(`issue ${id} not found`)
}
const titles = (issues: Issue[]) => issues.map((i) => i.title)

async function ops(cookie: string, key = 'OPS', name = 'Operations'): Promise<Project> {
  return createProject(cookie, { name, key })
}
async function addSection(cookie: string, projectId: string, name: string): Promise<Project> {
  const res = await createSection(cookie, projectId, name)
  expect(res.status).toBe(201)
  return (await body<{ project: Project }>(res)).project
}
async function ok(res: Response): Promise<Issue> {
  expect(res.status, await res.clone().text()).toBeLessThan(300)
  return (await body<{ issue: Issue }>(res)).issue
}
async function err(res: Response, status: number): Promise<ErrBody> {
  expect(res.status, await res.clone().text()).toBe(status)
  return body<ErrBody>(res)
}

describe('E4: authentication on the membership routes', () => {
  it('E4: no session gives 401 on all three membership routes', async () => {
    const id = UNKNOWN_ID
    expect((await api(`/api/issues/${id}/projects`, send('POST', { projectId: id }))).status).toBe(401)
    expect((await api(`/api/issues/${id}/projects/${id}`, send('PATCH', { sectionId: id }))).status).toBe(401)
    expect((await api(`/api/issues/${id}/projects/${id}`, send('DELETE'))).status).toBe(401)
  })
})

describe('E15 to E18: the section of an item', () => {
  it('E15: a new root item goes to the first section, a new child gets null', async () => {
    const { cookie } = await signUp()
    const first = await defaultSectionId()
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const child = await createIssue(cookie, { title: 'Child', parentId: epic.id })
    expect(epic.sectionId).toBe(first)
    expect(epic.extraProjects).toEqual([])
    expect(child.sectionId).toBeNull()
    expect(child.extraProjects).toEqual([])
  })

  it('E15: a new root item in another project goes to that project\'s first section; the body cannot choose a section', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const second = (await addSection(cookie, o.id, 'B')).sections[1].id
    const res = await api('/api/issues', {
      ...send('POST', { title: 'In OPS', projectId: o.id, sectionId: second }),
      cookie,
    })
    const created = await ok(res)
    expect(created.sectionId).toBe(o.sections[0].id)
  })

  it('E16: a child that loses its parent by PATCH takes the section of its former root item, also from two levels down', async () => {
    const { cookie } = await signUp()
    const brk = await defaultProjectId()
    const second = (await addSection(cookie, brk, 'B')).sections[1].id
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const story = await createIssue(cookie, { title: 'Story', parentId: epic.id, typeId: ids.Story })
    const sub = await createIssue(cookie, { title: 'Sub', parentId: story.id })
    await ok(await setSection(cookie, epic.id, brk, second))

    const detachedStory = await ok(await patch(cookie, story.id, { parentId: null }))
    expect(detachedStory.sectionId).toBe(second)
    expect(detachedStory.parentId).toBeNull()

    // The sub-task sits under a story that is now a root item in `second`. Re-attach and detach from two levels.
    const reattached = await ok(await patch(cookie, story.id, { parentId: epic.id }))
    expect(reattached.sectionId).toBeNull()
    const subDetached = await ok(await patch(cookie, sub.id, { parentId: null }))
    expect(subDetached.sectionId).toBe(second)
  })

  it('E16: loses its parent by move; a root item that gets a parent has no section any more', async () => {
    const { cookie } = await signUp()
    const brk = await defaultProjectId()
    const second = (await addSection(cookie, brk, 'B')).sections[1].id
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const story = await createIssue(cookie, { title: 'Story', parentId: epic.id, typeId: ids.Story })
    await ok(await setSection(cookie, epic.id, brk, second))
    const out = await ok(await move(cookie, story.id, { parentId: null }))
    expect(out.sectionId).toBe(second)

    const task = await createIssue(cookie, { title: 'Task' })
    expect(task.sectionId).toBe(await defaultSectionId())
    const under = await ok(await move(cookie, task.id, { parentId: epic.id }))
    expect(under.parentId).toBe(epic.id)
    expect(under.sectionId).toBeNull()
  })

  it('E17: setSection on a child is 400 on sectionId; a section of another project is 400 on sectionId', async () => {
    const { cookie } = await signUp()
    const brk = await defaultProjectId()
    const o = await ops(cookie)
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const child = await createIssue(cookie, { title: 'Child', parentId: epic.id })
    const res = await setSection(cookie, child.id, brk, await defaultSectionId())
    const e = await err(res, 400)
    expect(e.field).toBe('sectionId')
    expect(e.error).toContain(`BRK-${epic.number}`)

    const res2 = await setSection(cookie, epic.id, brk, o.sections[0].id)
    expect(await err(res2, 400)).toMatchObject({ error: 'Section not found', field: 'sectionId' })
    expect((await getIssue(cookie, epic.id)).sectionId).toBe(await defaultSectionId())
  })

  it('E17: an unknown section, a non-uuid section and a non-uuid path id', async () => {
    const { cookie } = await signUp()
    const brk = await defaultProjectId()
    const a = await createIssue(cookie, { title: 'A' })
    expect((await setSection(cookie, a.id, brk, UNKNOWN_ID)).status).toBe(400)
    const bad = await setSection(cookie, a.id, brk, 'nope')
    expect(await err(bad, 400)).toMatchObject({ error: 'Choose a section' })
    expect((await setSection(cookie, a.id, 'nope', UNKNOWN_ID)).status).toBe(404)
    expect((await setSection(cookie, 'nope', brk, UNKNOWN_ID)).status).toBe(404)
    // Not a member of that project at all: 404.
    const o = await ops(cookie)
    expect((await setSection(cookie, a.id, o.id, o.sections[0].id)).status).toBe(404)
  })

  it('E18: dropping a root item next to one in another section changes the order, not the section', async () => {
    const { cookie } = await signUp()
    const brk = await defaultProjectId()
    const first = await defaultSectionId()
    const second = (await addSection(cookie, brk, 'B')).sections[1].id
    const a = await createIssue(cookie, { title: 'A' })
    const b = await createIssue(cookie, { title: 'B' })
    const c = await createIssue(cookie, { title: 'C' })
    await ok(await setSection(cookie, c.id, brk, second))
    const out = await ok(await move(cookie, a.id, { afterId: c.id }))
    expect(out.sectionId).toBe(first)
    const list = await listIssues(cookie)
    expect(titles(list)).toEqual(['B', 'C', 'A'])
    expect(list.find((i) => i.id === a.id)!.sectionId).toBe(first)
    expect(list.find((i) => i.id === c.id)!.sectionId).toBe(second)
    void b
  })
})

describe('E19 and E20: an item in several projects', () => {
  it('E19: added to OPS, both lists show it under its BRK key, by-key finds it, and sections and order are separate', async () => {
    const { cookie } = await signUp()
    const brk = await defaultProjectId()
    const o = await ops(cookie)
    const opsB = (await addSection(cookie, o.id, 'OPS B')).sections[1].id
    const brkB = (await addSection(cookie, brk, 'BRK B')).sections[1].id
    const a = await createIssue(cookie, { title: 'A' })
    const b = await createIssue(cookie, { title: 'B' })
    const own = await createIssue(cookie, { title: 'Ops own', projectId: o.id })

    const added = await ok(await addToProject(cookie, a.id, o.id))
    expect(added.key).toBe(a.key)
    expect(added.projectId).toBe(brk)
    expect(added.extraProjects).toHaveLength(1)
    expect(added.extraProjects[0]).toMatchObject({ projectId: o.id, sectionId: o.sections[0].id })

    const inOps = await listIssues(cookie, o.id)
    expect(titles(inOps)).toEqual(['Ops own', 'A'])
    expect(inOps[1].key).toBe(a.key)
    expect(inOps[1].key).toMatch(/^BRK-/)
    expect((await issueByKey(cookie, a.key)).id).toBe(a.id)
    expect(await listIssues(cookie).then(titles)).toEqual(['A', 'B'])

    // Its section in OPS changes without affecting BRK.
    const inOpsB = await ok(await setSection(cookie, a.id, o.id, opsB))
    expect(inOpsB.sectionId).toBe(await defaultSectionId())
    expect(inOpsB.extraProjects[0].sectionId).toBe(opsB)
    // The other way round: BRK's section changes without affecting OPS.
    const inBrkB = await ok(await setSection(cookie, a.id, brk, brkB))
    expect(inBrkB.sectionId).toBe(brkB)
    expect(inBrkB.extraProjects[0].sectionId).toBe(opsB)

    // Order in OPS changes without affecting BRK.
    await ok(await move(cookie, a.id, { beforeId: own.id, projectId: o.id }))
    expect(titles(await listIssues(cookie, o.id))).toEqual(['A', 'Ops own'])
    expect(titles(await listIssues(cookie))).toEqual(['A', 'B'])
    // And BRK's order without OPS.
    await ok(await move(cookie, a.id, { afterId: b.id }))
    expect(titles(await listIssues(cookie))).toEqual(['B', 'A'])
    expect(titles(await listIssues(cookie, o.id))).toEqual(['A', 'Ops own'])
  })

  it('E19: an edit to the item shows in both projects and does not change either order or section', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const a = await createIssue(cookie, { title: 'A' })
    await createIssue(cookie, { title: 'B' })
    await ok(await addToProject(cookie, a.id, o.id))
    const edited = await ok(await patch(cookie, a.id, { title: 'A renamed', statusId: statusIds.done }))
    expect(edited.extraProjects[0].rank).toBe((await getIssue(cookie, a.id)).extraProjects[0].rank)
    const [inOps] = await listIssues(cookie, o.id)
    expect(inOps).toMatchObject({ title: 'A renamed', statusId: statusIds.done })
    expect(inOps.extraProjects[0].rank).toBe(edited.extraProjects[0].rank)
  })

  it('E20: children and grandchildren appear in OPS with roll-ups and labels; a child added later appears too', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic, labels: ['Alpha'] })
    const story = await createIssue(cookie, { title: 'Story', parentId: epic.id, typeId: ids.Story, labels: ['Beta'] })
    const sub = await createIssue(cookie, { title: 'Sub', parentId: story.id, statusId: statusIds.done, labels: ['Gamma'] })
    await createIssue(cookie, { title: 'Unrelated' })
    await ok(await addToProject(cookie, epic.id, o.id))

    const inOps = await listIssues(cookie, o.id)
    expect(titles(inOps).sort()).toEqual(['Epic', 'Story', 'Sub'])
    const byTitle = Object.fromEntries(inOps.map((i) => [i.title, i]))
    expect(byTitle['Epic'].labels).toEqual(['Alpha'])
    expect(byTitle['Story'].labels).toEqual(['Beta'])
    expect(byTitle['Sub'].labels).toEqual(['Gamma'])
    expect(byTitle['Epic'].rollup).toMatchObject({ total: 2, done: 1 })
    expect(byTitle['Story'].rollup).toMatchObject({ total: 1, done: 1 })
    expect(byTitle['Sub'].id).toBe(sub.id)
    expect(byTitle['Story'].extraProjects).toEqual([])

    const late = await createIssue(cookie, { title: 'Late child', parentId: epic.id, typeId: ids.Story })
    const after = await listIssues(cookie, o.id)
    expect(after.map((i) => i.id)).toContain(late.id)
    expect(after.find((i) => i.title === 'Epic')!.rollup).toMatchObject({ total: 3, done: 1 })
    // Sub-items follow the root item in the other direction too: a sibling added in OPS is not possible, but the BRK list is unchanged.
    expect(titles(await listIssues(cookie)).sort()).toEqual(['Epic', 'Late child', 'Story', 'Sub', 'Unrelated'])
  })
})

describe('E21 and E22: refused additions', () => {
  it('E21: adding to the home project or twice is 400 "is already in"; concurrent adds give one 201 and one 400', async () => {
    const { cookie } = await signUp()
    const brk = await defaultProjectId()
    const o = await ops(cookie)
    const a = await createIssue(cookie, { title: 'A' })
    const home = await err(await addToProject(cookie, a.id, brk), 400)
    expect(home).toMatchObject({ error: `${a.key} is already in Bracka.`, field: 'projectId' })

    await ok(await addToProject(cookie, a.id, o.id))
    const twice = await err(await addToProject(cookie, a.id, o.id), 400)
    expect(twice).toMatchObject({ error: `${a.key} is already in Operations.`, field: 'projectId' })

    const b = await createIssue(cookie, { title: 'B' })
    const [r1, r2] = await Promise.all([addToProject(cookie, b.id, o.id), addToProject(cookie, b.id, o.id)])
    expect([r1.status, r2.status].sort()).toEqual([201, 400])
    const rows = await db.select().from(issueProject)
    expect(rows.filter((r) => r.issueId === b.id)).toHaveLength(1)
  })

  it('E21: an unknown project is 400 on projectId (not a 500); an unknown or malformed issue is 404; a malformed project id is 400', async () => {
    const { cookie } = await signUp()
    const a = await createIssue(cookie, { title: 'A' })
    expect((await addToProject(cookie, UNKNOWN_ID, a.id)).status).toBe(404)
    expect((await addToProject(cookie, 'nope', a.id)).status).toBe(404)
    const res = await addToProject(cookie, a.id, 'nope')
    expect(res.status).toBe(400)
    const unknownProject = await addToProject(cookie, a.id, UNKNOWN_ID)
    expect(unknownProject.status).toBeLessThan(500)
    expect(unknownProject.status).toBeGreaterThanOrEqual(400)
  })

  it('E22: adding an item that has a parent is 400 naming the root item', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const story = await createIssue(cookie, { title: 'Story', parentId: epic.id, typeId: ids.Story })
    const sub = await createIssue(cookie, { title: 'Sub', parentId: story.id })
    const e1 = await err(await addToProject(cookie, story.id, o.id), 400)
    expect(e1.field).toBe('projectId')
    expect(e1.error).toBe(
      `${story.key} is under ${epic.key}, so it's in the same projects as ${epic.key}. Add ${epic.key} instead.`,
    )
    const e2 = await err(await addToProject(cookie, sub.id, o.id), 400)
    expect(e2.error).toContain(`Add ${epic.key} instead.`)
    expect((await getIssue(cookie, story.id)).extraProjects).toEqual([])
  })
})

describe('E23: removing from a project', () => {
  it('E23: removed from OPS only; the item and its children are untouched; again is 200; home is 400; unknown project is 404', async () => {
    const { cookie } = await signUp()
    const brk = await defaultProjectId()
    const o = await ops(cookie)
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const child = await createIssue(cookie, { title: 'Child', parentId: epic.id })
    await ok(await addToProject(cookie, epic.id, o.id))
    expect(titles(await listIssues(cookie, o.id)).sort()).toEqual(['Child', 'Epic'])
    const brkBefore = await listIssues(cookie)

    const removed = await ok(await removeFromProject(cookie, epic.id, o.id))
    expect(removed.extraProjects).toEqual([])
    expect(await listIssues(cookie, o.id)).toEqual([])
    expect((await listIssues(cookie)).map((i) => i.id)).toEqual(brkBefore.map((i) => i.id))
    expect((await getIssue(cookie, child.id)).parentId).toBe(epic.id)

    const again = await removeFromProject(cookie, epic.id, o.id)
    expect(again.status).toBe(200)

    const home = await err(await removeFromProject(cookie, epic.id, brk), 400)
    expect(home.field).toBe('projectId')
    expect(home.error).toBe(
      `${epic.key} lives in Bracka, so it can't be removed from it. Move it to another project instead.`,
    )
    expect((await removeFromProject(cookie, epic.id, UNKNOWN_ID)).status).toBe(404)
    expect((await removeFromProject(cookie, UNKNOWN_ID, o.id)).status).toBe(404)
    expect((await removeFromProject(cookie, 'nope', o.id)).status).toBe(404)
  })
})

describe('E24: giving a multi-project item a parent', () => {
  it('E24: PATCH and move are 400 naming the projects and change nothing; after removal it works', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const p = await ops(cookie, 'PRJ', 'Planning')
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const task = await createIssue(cookie, { title: 'Task' })
    await ok(await addToProject(cookie, task.id, o.id))
    await ok(await addToProject(cookie, task.id, p.id))

    const viaPatch = await err(await patch(cookie, task.id, { parentId: epic.id }), 400)
    expect(viaPatch.field).toBe('parentId')
    expect(viaPatch.error).toBe(
      `${task.key} is also in Operations, Planning. Remove it from there before giving it a parent.`,
    )
    const viaMove = await err(await move(cookie, task.id, { parentId: epic.id }), 400)
    expect(viaMove.error).toContain('is also in')
    expect(viaMove.field).toBe('parentId')
    const unchanged = await getIssue(cookie, task.id)
    expect(unchanged.parentId).toBeNull()
    expect(unchanged.extraProjects).toHaveLength(2)

    await ok(await removeFromProject(cookie, task.id, o.id))
    await ok(await removeFromProject(cookie, task.id, p.id))
    const done = await ok(await patch(cookie, task.id, { parentId: epic.id }))
    expect(done.parentId).toBe(epic.id)
    expect(done.sectionId).toBeNull()
  })

  it('E24: more than 5 projects are shortened with "and N more"', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const task = await createIssue(cookie, { title: 'Task' })
    for (let i = 0; i < 7; i++) {
      const proj = await createProject(cookie, { name: `Proj ${i}`, key: `PX${i}` })
      await ok(await addToProject(cookie, task.id, proj.id))
    }
    const e = await err(await patch(cookie, task.id, { parentId: epic.id }), 400)
    expect(e.error).toMatch(/and 2 more\. Remove it from there/)
  })
})

describe('E25 and E26: order in an extra project', () => {
  it('E25: an extra item before and after a home item, and a home item next to an extra one, in the right order in OPS; BRK unchanged', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const x = await createIssue(cookie, { title: 'X' })
    const y = await createIssue(cookie, { title: 'Y' })
    const h1 = await createIssue(cookie, { title: 'H1', projectId: o.id })
    const h2 = await createIssue(cookie, { title: 'H2', projectId: o.id })
    await ok(await addToProject(cookie, x.id, o.id))
    await ok(await addToProject(cookie, y.id, o.id))
    const brkOrder = titles(await listIssues(cookie))
    expect(brkOrder).toEqual(['X', 'Y'])
    expect(titles(await listIssues(cookie, o.id))).toEqual(['H1', 'H2', 'X', 'Y'])

    // Extra before a home item.
    await ok(await move(cookie, x.id, { beforeId: h1.id, projectId: o.id }))
    expect(titles(await listIssues(cookie, o.id))).toEqual(['X', 'H1', 'H2', 'Y'])
    // Extra after a home item.
    await ok(await move(cookie, y.id, { afterId: h1.id, projectId: o.id }))
    expect(titles(await listIssues(cookie, o.id))).toEqual(['X', 'H1', 'Y', 'H2'])
    // Extra between a home item and an extra item.
    await ok(await move(cookie, x.id, { afterId: y.id, projectId: o.id }))
    expect(titles(await listIssues(cookie, o.id))).toEqual(['H1', 'Y', 'X', 'H2'])
    // Home item next to an extra item (no projectId: its home is OPS).
    await ok(await move(cookie, h2.id, { beforeId: y.id }))
    expect(titles(await listIssues(cookie, o.id))).toEqual(['H1', 'H2', 'Y', 'X'])
    await ok(await move(cookie, h1.id, { afterId: x.id }))
    expect(titles(await listIssues(cookie, o.id))).toEqual(['H2', 'Y', 'X', 'H1'])

    // BRK's order never changed.
    expect(titles(await listIssues(cookie))).toEqual(brkOrder)
    // The home ranks of X and Y are untouched.
    expect((await getIssue(cookie, x.id)).rank).toBe(x.rank)
    expect((await getIssue(cookie, y.id)).rank).toBe(y.rank)
  })

  it('E25: a home item moved in its own project among extra items of that project keeps home order consistent', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const a = await createIssue(cookie, { title: 'A', projectId: o.id })
    const x = await createIssue(cookie, { title: 'X' })
    await ok(await addToProject(cookie, x.id, o.id))
    const b = await createIssue(cookie, { title: 'B', projectId: o.id })
    expect(titles(await listIssues(cookie, o.id))).toEqual(['A', 'X', 'B'])
    await ok(await move(cookie, b.id, { beforeId: x.id }))
    expect(titles(await listIssues(cookie, o.id))).toEqual(['A', 'B', 'X'])
    await ok(await move(cookie, b.id, { afterId: x.id }))
    expect(titles(await listIssues(cookie, o.id))).toEqual(['A', 'X', 'B'])
    await ok(await move(cookie, a.id, { afterId: x.id }))
    expect(titles(await listIssues(cookie, o.id))).toEqual(['X', 'A', 'B'])
  })

  it('E26: many alternating reorders and adds across two projects give no 500 and keep all ranks distinct', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const brkItems: Issue[] = []
    for (let i = 0; i < 6; i++) brkItems.push(await createIssue(cookie, { title: `B${i}` }))
    const opsItems: Issue[] = []
    for (let i = 0; i < 4; i++) opsItems.push(await createIssue(cookie, { title: `O${i}`, projectId: o.id }))
    for (const item of brkItems.slice(0, 3)) await ok(await addToProject(cookie, item.id, o.id))

    const extras = brkItems.slice(0, 3)
    for (let round = 0; round < 25; round++) {
      const x = extras[round % 3]
      const o1 = opsItems[round % 4]
      const b1 = brkItems[(round * 2) % 6]
      const b2 = brkItems[(round * 2 + 1) % 6]
      const r1 = await move(cookie, x.id, { [round % 2 ? 'beforeId' : 'afterId']: o1.id, projectId: o.id })
      expect(r1.status, await r1.clone().text()).toBe(200)
      const r2 = await move(cookie, o1.id, { [round % 2 ? 'afterId' : 'beforeId']: x.id })
      expect(r2.status, await r2.clone().text()).toBe(200)
      if (b1.id !== b2.id) {
        const r3 = await move(cookie, b1.id, { beforeId: b2.id })
        expect(r3.status, await r3.clone().text()).toBeLessThan(500)
      }
      if (round % 5 === 0) {
        const extra = brkItems[3 + (round % 3)]
        const r4 = await addToProject(cookie, extra.id, o.id)
        expect(r4.status, await r4.clone().text()).toBeLessThan(500)
        if (r4.status === 201) {
          const r5 = await move(cookie, extra.id, { beforeId: x.id, projectId: o.id })
          expect(r5.status, await r5.clone().text()).toBe(200)
        }
      }
    }
    const homeRanks = (await db.select({ rank: issueTable.rank }).from(issueTable)).map((r) => r.rank)
    const extraRanks = (await db.select({ rank: issueProject.rank }).from(issueProject)).map((r) => r.rank)
    const all = [...homeRanks, ...extraRanks]
    expect(new Set(all).size).toBe(all.length)
    // Both lists still load and contain no duplicates.
    const inOps = await listIssues(cookie, o.id)
    expect(new Set(inOps.map((i) => i.id)).size).toBe(inOps.length)
    await listIssues(cookie)
  }, 60_000)
})

describe('E27: move with projectId', () => {
  it('E27: a projectId the item is not in is 400 "isn\'t in"; an unknown project is 400 "Project not found"', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const a = await createIssue(cookie, { title: 'A' })
    const b = await createIssue(cookie, { title: 'B' })
    const e = await err(await move(cookie, a.id, { afterId: b.id, projectId: o.id }), 400)
    expect(e).toMatchObject({ error: `${a.key} isn't in Operations.`, field: 'projectId' })
    const u = await err(await move(cookie, a.id, { afterId: b.id, projectId: UNKNOWN_ID }), 400)
    expect(u).toMatchObject({ error: 'Project not found', field: 'projectId' })
    expect((await move(cookie, a.id, { projectId: o.id })).status).toBe(400)
    expect((await move(cookie, a.id, { afterId: b.id, projectId: 'nope' })).status).toBe(400)
    expect((await getIssue(cookie, a.id)).rank).toBe(a.rank)
  })

  it('E27: a child of an extra item moved to the top level with OPS as projectId is 400 naming its home', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const story = await createIssue(cookie, { title: 'Story', parentId: epic.id, typeId: ids.Story })
    await ok(await addToProject(cookie, epic.id, o.id))
    const e = await err(await move(cookie, story.id, { parentId: null, projectId: o.id }), 400)
    expect(e.field).toBe('projectId')
    expect(e.error).toBe(`${story.key} is in Bracka. Open it there to move it to the top level.`)
    expect((await getIssue(cookie, story.id)).parentId).toBe(epic.id)
  })
})

describe('E28 and E29: move to another project', () => {
  it('E28: moving to a project it is already in makes that its home, keeping section and place, with a new key and the old key still resolving', async () => {
    const { cookie } = await signUp()
    const brk = await defaultProjectId()
    const o = await ops(cookie)
    const opsB = (await addSection(cookie, o.id, 'OPS B')).sections[1].id
    const own = await createIssue(cookie, { title: 'Ops own', projectId: o.id })
    const a = await createIssue(cookie, { title: 'A' })
    await createIssue(cookie, { title: 'Other' })
    await ok(await addToProject(cookie, a.id, o.id))
    await ok(await setSection(cookie, a.id, o.id, opsB))
    await ok(await move(cookie, a.id, { beforeId: own.id, projectId: o.id }))
    const extra = (await getIssue(cookie, a.id)).extraProjects[0]

    const res = await moveToProject(cookie, a.id, { projectId: o.id })
    expect(res.status, await res.clone().text()).toBe(200)
    const out = (await body<MoveToProjectResult>(res)).issue
    expect(out.projectId).toBe(o.id)
    expect(out.key).toMatch(/^OPS-\d+$/)
    expect(out.key).not.toBe(a.key)
    expect(out.sectionId).toBe(opsB)
    expect(out.rank).toBe(extra.rank)
    expect(out.extraProjects).toEqual([])

    const rows = await db.select().from(issueProject)
    expect(rows).toEqual([])
    expect(titles(await listIssues(cookie, o.id))).toEqual(['A', 'Ops own'])
    expect(titles(await listIssues(cookie))).toEqual(['Other'])
    const old = await byKey(cookie, a.key)
    expect(old.status).toBe(200)
    expect((await body<{ issue: Issue }>(old)).issue.key).toBe(out.key)
    void brk
  })

  it('E29: moving to a third project keeps its other memberships', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const t = await ops(cookie, 'THR', 'Third')
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const story = await createIssue(cookie, { title: 'Story', parentId: epic.id, typeId: ids.Story })
    await ok(await addToProject(cookie, epic.id, o.id))
    const res = await moveToProject(cookie, epic.id, { projectId: t.id })
    expect(res.status, await res.clone().text()).toBe(200)
    const out = (await body<MoveToProjectResult>(res)).issue
    expect(out.projectId).toBe(t.id)
    expect(out.sectionId).toBe(t.sections[0].id)
    expect(out.extraProjects.map((p) => p.projectId)).toEqual([o.id])
    expect(titles(await listIssues(cookie, o.id)).sort()).toEqual(['Epic', 'Story'])
    expect(titles(await listIssues(cookie, t.id)).sort()).toEqual(['Epic', 'Story'])
    const movedStory = await getIssue(cookie, story.id)
    expect(movedStory.projectId).toBe(t.id)
    expect(movedStory.sectionId).toBeNull()
    expect(await listIssues(cookie)).toEqual([])
  })
})

describe('E30: archived projects', () => {
  it('E30: home archived: in OPS the item cannot be edited or added elsewhere, but can be removed, reordered and given another OPS section', async () => {
    const { cookie } = await signUp()
    const home = await ops(cookie, 'HOM', 'Home')
    const o = await ops(cookie)
    const third = await ops(cookie, 'THR', 'Third')
    const opsB = (await addSection(cookie, o.id, 'OPS B')).sections[1].id
    const a = await createIssue(cookie, { title: 'A', projectId: home.id })
    const own = await createIssue(cookie, { title: 'Ops own', projectId: o.id })
    await ok(await addToProject(cookie, a.id, o.id))
    expect((await archiveProject(cookie, home.id)).status).toBe(200)

    expect((await patch(cookie, a.id, { title: 'nope' })).status).toBe(400)
    expect((await addToProject(cookie, a.id, third.id)).status).toBe(400)
    expect((await move(cookie, a.id, { afterId: own.id })).status).toBe(400)
    expect((await setSection(cookie, a.id, home.id, home.sections[0].id)).status).toBe(400)

    await ok(await move(cookie, a.id, { beforeId: own.id, projectId: o.id }))
    expect(titles(await listIssues(cookie, o.id))).toEqual(['A', 'Ops own'])
    await ok(await setSection(cookie, a.id, o.id, opsB))
    const removed = await ok(await removeFromProject(cookie, a.id, o.id))
    expect(removed.extraProjects).toEqual([])
  })

  it('E30: OPS archived: reorder, section and removal in OPS give 400, and the item is still editable in its home', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const opsB = (await addSection(cookie, o.id, 'OPS B')).sections[1].id
    const own = await createIssue(cookie, { title: 'Ops own', projectId: o.id })
    const a = await createIssue(cookie, { title: 'A' })
    await ok(await addToProject(cookie, a.id, o.id))
    expect((await archiveProject(cookie, o.id)).status).toBe(200)

    expect((await move(cookie, a.id, { beforeId: own.id, projectId: o.id })).status).toBe(400)
    expect((await setSection(cookie, a.id, o.id, opsB)).status).toBe(400)
    expect((await removeFromProject(cookie, a.id, o.id)).status).toBe(400)
    const brk = await defaultProjectId()
    const third = await ops(cookie, 'THR', 'Third')
    expect((await addToProject(cookie, a.id, third.id)).status).toBe(201)
    void brk
    const edited = await ok(await patch(cookie, a.id, { title: 'A edited' }))
    expect(edited.title).toBe('A edited')
    expect(edited.extraProjects.map((p) => p.projectId).sort()).toEqual([o.id, third.id].sort())
  })

  it('E30: adding an item to an archived project is 400', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const a = await createIssue(cookie, { title: 'A' })
    await archiveProject(cookie, o.id)
    expect((await addToProject(cookie, a.id, o.id)).status).toBe(400)
  })
})
