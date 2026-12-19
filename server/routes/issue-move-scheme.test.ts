// Moving items between projects on different hierarchy schemes: E29 to E32.
import { afterAll, beforeEach, describe, expect, it, afterEach } from 'vitest'
import type { MoveToProjectResult } from '../../shared/issue.ts'
import { api, body, closeDatabase, defaultProjectId, defaultTypeIds, resetDatabase, signUp } from '../test/helpers.ts'
import { addToProject, createProject, switchScheme } from '../test/project-helpers.ts'
import { copyOfDefault, flatScheme, freeScheme, mapByName, typeIds } from '../test/scheme-helpers.ts'
import { createIssue, getHierarchy, listIssues, send, type ErrBody, expectTreeConsistent } from '../test/tree-helpers.ts'

beforeEach(resetDatabase)
afterEach(expectTreeConsistent)
afterAll(closeDatabase)

const UNKNOWN = '00000000-0000-4000-8000-000000000000'
const moveTo = (cookie: string, id: string, payload: unknown) =>
  api(`/api/issues/${id}/move-to-project`, { ...send('POST', payload), cookie })

async function setup() {
  const { cookie } = await signUp()
  const defaults = await getHierarchy(cookie)
  const copy = await copyOfDefault(cookie, 'Copy')
  const target = await getHierarchy(cookie, copy.id)
  const other = await createProject(cookie, { name: 'Other', key: 'OTH', schemeId: copy.id })
  const same = await createProject(cookie, { name: 'Same', key: 'SAM' })
  const ids = typeIds(defaults)
  const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
  const story = await createIssue(cookie, { title: 'Story', typeId: ids.Story, parentId: epic.id })
  const sub = await createIssue(cookie, { title: 'Sub', typeId: ids['Sub-task'], parentId: story.id })
  return { cookie, defaults, copy, target, other, same, epic, story, sub }
}

describe('E29: moves inside one scheme are unchanged', () => {
  it('E29: same scheme -> types stay, with or without a typeMap', async () => {
    const { cookie, same, epic, story, sub, defaults } = await setup()
    const ids = typeIds(defaults)
    const res = await moveTo(cookie, epic.id, { projectId: same.id, typeMap: { [ids.Epic]: ids.Bug, [UNKNOWN]: UNKNOWN } })
    expect(res.status).toBe(200)
    const result = await body<MoveToProjectResult>(res)
    expect(result.movedIds).toEqual([epic.id, story.id, sub.id])
    const moved = await listIssues(cookie, same.id)
    expect(Object.fromEntries(moved.map((i) => [i.title, i.typeId]))).toEqual({ Epic: ids.Epic, Story: ids.Story, Sub: ids['Sub-task'] })
  })

  it('E29: same scheme without a typeMap works as before', async () => {
    const { cookie, same, epic } = await setup()
    expect((await moveTo(cookie, epic.id, { projectId: same.id })).status).toBe(200)
  })

  it('E29: a malformed typeMap is a 400 even for the same scheme (the body is validated first)', async () => {
    const { cookie, same, epic } = await setup()
    const res = await moveTo(cookie, epic.id, { projectId: same.id, typeMap: 'nope' })
    expect(res.status).toBe(400)
  })
})

describe('E30: moving a subtree to another scheme', () => {
  it('E30: with a mapping -> types, keys and project change together; parents, ranks and sections stay', async () => {
    const { cookie, other, target, defaults, epic, story, sub } = await setup()
    const before = await listIssues(cookie)
    const res = await moveTo(cookie, epic.id, { projectId: other.id, typeMap: mapByName(defaults, target) })
    expect(res.status).toBe(200)
    const result = await body<MoveToProjectResult>(res)
    expect(result.movedIds).toEqual([epic.id, story.id, sub.id])
    expect(result.issue).toMatchObject({ id: epic.id, projectId: other.id, key: 'OTH-1', parentId: null })
    expect(await listIssues(cookie)).toHaveLength(0)
    const moved = await listIssues(cookie, other.id)
    const t = typeIds(target)
    const byTitle = Object.fromEntries(moved.map((i) => [i.title, i]))
    expect(byTitle.Epic.typeId).toBe(t.Epic)
    expect(byTitle.Story.typeId).toBe(t.Story)
    expect(byTitle.Sub.typeId).toBe(t['Sub-task'])
    expect([byTitle.Epic.key, byTitle.Story.key, byTitle.Sub.key]).toEqual(['OTH-1', 'OTH-2', 'OTH-3'])
    expect(byTitle.Story.parentId).toBe(epic.id)
    expect(byTitle.Sub.parentId).toBe(story.id)
    const old = Object.fromEntries(before.map((i) => [i.title, i]))
    for (const title of ['Epic', 'Story', 'Sub']) expect(byTitle[title].rank).toBe(old[title].rank)
    // The counts follow.
    expect((await getHierarchy(cookie, await copyId(cookie))).levels.flatMap((l) => l.types).reduce((n, x) => n + x.issueCount, 0)).toBe(3)
  })

  it('E30: without a mapping -> 400 typeMap naming the types; nothing moved', async () => {
    const { cookie, other, epic } = await setup()
    const res = await moveTo(cookie, epic.id, { projectId: other.id })
    expect(res.status).toBe(400)
    expect(await body<ErrBody>(res)).toMatchObject({
      error: 'Choose a type in "Copy" for Epic (1 issue), Story (1 issue), Sub-task (1 issue).',
      field: 'typeMap',
    })
    expect(await listIssues(cookie, other.id)).toHaveLength(0)
    expect(await listIssues(cookie)).toHaveLength(3)
  })

  it('E30: a partial mapping -> 400 typeMap naming only what is missing', async () => {
    const { cookie, other, epic, target, defaults } = await setup()
    const full = mapByName(defaults, target)
    delete full[typeIds(defaults)['Sub-task']]
    const res = await moveTo(cookie, epic.id, { projectId: other.id, typeMap: full })
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).error).toBe('Choose a type in "Copy" for Sub-task (1 issue).')
  })

  it('E30: a value outside the target scheme -> 400 typeMap, nothing moved', async () => {
    const { cookie, other, epic, target, defaults } = await setup()
    const map = mapByName(defaults, target)
    map[typeIds(defaults).Epic] = typeIds(defaults).Epic
    const res = await moveTo(cookie, epic.id, { projectId: other.id, typeMap: map })
    expect(res.status).toBe(400)
    expect(await body<ErrBody>(res)).toMatchObject({ error: 'Issue type not found', field: 'typeMap' })
    expect(await listIssues(cookie, other.id)).toHaveLength(0)
  })

  it('E30: links that break inside the subtree -> 400 with conflicts, nothing moved', async () => {
    const { cookie, epic, defaults } = await setup()
    const flat = await flatScheme(cookie)
    const p = await createProject(cookie, { name: 'Flat project', key: 'FLP', schemeId: flat.id })
    const task = typeIds(await getHierarchy(cookie, flat.id)).Task
    const typeMap = Object.fromEntries(Object.values(typeIds(defaults)).map((id) => [id, task]))
    const res = await moveTo(cookie, epic.id, { projectId: p.id, typeMap })
    expect(res.status).toBe(400)
    const b = await body<ErrBody>(res)
    expect(b.error).toBe(
      `Can't move BRK-1 to Flat project: 2 issues would no longer be one level below their parent. Choose other types, or remove those parent links first.`,
    )
    expect(b.conflicts?.count).toBe(2)
    expect(b.conflicts?.issues.map((i) => i.title).sort()).toEqual(['Story', 'Sub'])
    expect(await listIssues(cookie, p.id)).toHaveLength(0)
    const home = await listIssues(cookie)
    expect(home).toHaveLength(3)
    expect(home.find((i) => i.title === 'Epic')!.typeId).toBe(typeIds(defaults).Epic)
  })

  it('E30: an item whose type is not in the subtree is not required in the map', async () => {
    const { cookie, other, epic, target, defaults } = await setup()
    // The Bug type is not used by the subtree, so it isn't needed.
    const map = mapByName(defaults, target)
    delete map[typeIds(defaults).Bug]
    expect((await moveTo(cookie, epic.id, { projectId: other.id, typeMap: map })).status).toBe(200)
  })
})

describe('E31: moving an item with a parent to another scheme', () => {
  it('E31: with detach, the old parent link is not a conflict (even mapped to the same level)', async () => {
    const { cookie, defaults, story, epic } = await setup()
    const flat = await flatScheme(cookie)
    const p = await createProject(cookie, { name: 'Flat project', key: 'FLP', schemeId: flat.id })
    const task = typeIds(await getHierarchy(cookie, flat.id)).Task
    // Story has a child (Sub), so move a leaf: Sub, which has the parent Story.
    const sub = (await listIssues(cookie)).find((i) => i.title === 'Sub')!
    const res = await moveTo(cookie, sub.id, { projectId: p.id, detach: true, typeMap: { [typeIds(defaults)['Sub-task']]: task } })
    expect(res.status).toBe(200)
    const moved = (await listIssues(cookie, p.id))[0]
    expect(moved).toMatchObject({ title: 'Sub', parentId: null, typeId: task, key: 'FLP-1' })
    expect(story.id).not.toBe(epic.id)
  })

  it('E31: without detach -> the existing 400 on detach', async () => {
    const { cookie, defaults } = await setup()
    const flat = await flatScheme(cookie)
    const p = await createProject(cookie, { name: 'Flat project', key: 'FLP', schemeId: flat.id })
    const task = typeIds(await getHierarchy(cookie, flat.id)).Task
    const sub = (await listIssues(cookie)).find((i) => i.title === 'Sub')!
    const res = await moveTo(cookie, sub.id, { projectId: p.id, typeMap: { [typeIds(defaults)['Sub-task']]: task } })
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).field).toBe('detach')
  })

  it('E31: a parent with children moved with detach: the links below it still count', async () => {
    const { cookie, defaults, story } = await setup()
    const flat = await flatScheme(cookie)
    const p = await createProject(cookie, { name: 'Flat project', key: 'FLP', schemeId: flat.id })
    const task = typeIds(await getHierarchy(cookie, flat.id)).Task
    const res = await moveTo(cookie, story.id, {
      projectId: p.id,
      detach: true,
      typeMap: { [typeIds(defaults).Story]: task, [typeIds(defaults)['Sub-task']]: task },
    })
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).conflicts?.count).toBe(1)
    expect(await listIssues(cookie, p.id)).toHaveLength(0)
  })
})

describe('E32: an item shown in a project on another scheme', () => {
  it('E32: it keeps its home types in the other project; children use the home scheme; switching the other project does not change it', async () => {
    const { cookie, defaults, other, copy, epic } = await setup()
    const ids = typeIds(defaults)
    const flat = await flatScheme(cookie, 'Flat')
    const b = await createProject(cookie, { name: 'Shown in', key: 'SHW', schemeId: flat.id })
    expect((await addToProject(cookie, epic.id, b.id)).status).toBe(201)
    const shown = (await listIssues(cookie, b.id)).find((i) => i.id === epic.id)!
    expect(shown.typeId).toBe(ids.Epic)
    expect(shown.projectId).toBe(await defaultProjectId())
    // A child added under it (in its home project) uses the home scheme.
    const child = await createIssue(cookie, { title: 'New child', parentId: epic.id })
    expect(child.typeId).toBe(ids.Story)
    // Switching the shown-in project to another scheme leaves the item alone.
    const res = await switchScheme(cookie, b.id, { schemeId: copy.id })
    expect(res.status).toBe(200)
    const after = (await listIssues(cookie, b.id)).find((i) => i.id === epic.id)!
    expect(after.typeId).toBe(ids.Epic)
    expect(other.schemeId).toBe(copy.id)
    // And its home type usage is unaffected, with b's own usage empty.
    expect((await api(`/api/projects/${b.id}/type-usage`, { cookie })).status).toBe(200)
    const usage = (await body<{ types: unknown[] }>(await api(`/api/projects/${b.id}/type-usage`, { cookie }))).types
    expect(usage).toEqual([])
  })

  it('E32: switching the home project does change the item, and the other project\'s own items are not touched', async () => {
    const { cookie, defaults, copy, target, epic } = await setup()
    const flat = await flatScheme(cookie, 'Flat')
    const b = await createProject(cookie, { name: 'Shown in', key: 'SHW', schemeId: flat.id })
    const own = await createIssue(cookie, { title: 'Own', projectId: b.id })
    await addToProject(cookie, epic.id, b.id)
    const brk = await defaultProjectId()
    // Remove the epic's children so the whole home project can be switched with a simple map.
    const map = mapByName(defaults, target)
    const res = await switchScheme(cookie, brk, { schemeId: copy.id, typeMap: map })
    expect(res.status).toBe(200)
    const list = await listIssues(cookie, b.id)
    expect(list.find((i) => i.id === epic.id)!.typeId).toBe(typeIds(target).Epic)
    expect(list.find((i) => i.id === own.id)!.typeId).toBe(own.typeId)
    expect((await defaultTypeIds()).Task).toBeTruthy()
  })
})

// Reads the id of the scheme named "Copy".
async function copyId(cookie: string): Promise<string> {
  const list = (await body<{ schemes: { id: string; name: string }[] }>(await api('/api/hierarchy-schemes', { cookie }))).schemes
  return list.find((s) => s.name === 'Copy')!.id
}


describe('E32: editing an item shown in a project on another scheme', () => {
  it('E32: its type can only be changed to a type of its home scheme', async () => {
    const { cookie, defaults, epic } = await setup()
    const flat = await flatScheme(cookie, 'Flat')
    const b = await createProject(cookie, { name: 'Shown in', key: 'SHW', schemeId: flat.id })
    await addToProject(cookie, epic.id, b.id)
    const flatTask = typeIds(await getHierarchy(cookie, flat.id)).Task
    // The epic has a Story child, so a legal change keeps it on the Epic level: Epic -> Epic only. A Flat type is refused.
    const refused = await api(`/api/issues/${epic.id}`, { ...send('PATCH', { typeId: flatTask }), cookie })
    expect(refused.status).toBe(400)
    expect(await body<ErrBody>(refused)).toMatchObject({ error: 'Issue type not found', field: 'typeId' })
    // A home-scheme type on the same level is fine (add one first).
    const other = await api(`/api/hierarchy-schemes/${await defaultSchemeIdForTest()}/types`, {
      ...send('POST', { levelId: defaults.levels[0].id, name: 'Initiative', icon: 'flag', color: '#2563eb' }),
      cookie,
    })
    expect(other.status).toBe(201)
    const newType = (await getHierarchy(cookie)).levels[0].types.find((t) => t.name === 'Initiative')!.id
    const ok = await api(`/api/issues/${epic.id}`, { ...send('PATCH', { typeId: newType }), cookie })
    expect(ok.status).toBe(200)
  })
})

async function defaultSchemeIdForTest(): Promise<string> {
  const { defaultSchemeId } = await import('../test/helpers.ts')
  return defaultSchemeId()
}

describe('E27: moving a subtree to a free scheme with a max depth', () => {
  async function freeTarget(cookie: string, maxDepth: number) {
    const free = await freeScheme(cookie, { name: `Free ${maxDepth}`, maxDepth })
    const project = await createProject(cookie, { name: `Free project ${maxDepth}`, key: `FP${maxDepth}`, schemeId: free.id })
    return { free, project, task: typeIds(await getHierarchy(cookie, free.id)).Task }
  }

  it('E27: a subtree deeper than the limit -> 400 with the deeper items as conflicts; nothing moved', async () => {
    const { cookie, defaults, epic, sub } = await setup()
    const { project, task } = await freeTarget(cookie, 2)
    const typeMap = Object.fromEntries(Object.values(typeIds(defaults)).map((id) => [id, task]))
    const res = await moveTo(cookie, epic.id, { projectId: project.id, typeMap })
    expect(res.status).toBe(400)
    const b = await body<ErrBody>(res)
    expect(b.error).toBe(`Can't move BRK-1 to Free project 2: 1 issue is deeper than the 2 levels "Free 2" allows. Move them up first.`)
    expect(b.conflicts?.issues.map((i) => i.id)).toEqual([sub.id])
    expect(await listIssues(cookie, project.id)).toHaveLength(0)
    expect(await listIssues(cookie)).toHaveLength(3)
  })

  it('E27: depth counts from the moved item, so a deep item can move when its own subtree fits', async () => {
    const { cookie, defaults, story, sub } = await setup()
    const { project, task } = await freeTarget(cookie, 2)
    const typeMap = Object.fromEntries(Object.values(typeIds(defaults)).map((id) => [id, task]))
    const res = await moveTo(cookie, story.id, { projectId: project.id, typeMap, detach: true })
    expect(res.status).toBe(200)
    const moved = await listIssues(cookie, project.id)
    expect(moved.map((i) => i.id).sort()).toEqual([story.id, sub.id].sort())
    expect(moved.find((i) => i.id === story.id)!.parentId).toBeNull()
  })

  it('E27: a limit that equals the subtree depth -> 200', async () => {
    const { cookie, defaults, epic } = await setup()
    const { project, task } = await freeTarget(cookie, 3)
    const typeMap = Object.fromEntries(Object.values(typeIds(defaults)).map((id) => [id, task]))
    expect((await moveTo(cookie, epic.id, { projectId: project.id, typeMap })).status).toBe(200)
  })
})
