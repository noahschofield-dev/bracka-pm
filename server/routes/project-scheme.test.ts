// Projects and hierarchy schemes: E15, E16 and E18 to E28 of the "Hierarchy schemes per project" spec.
import { eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { Hierarchy, TypeUsage } from '../../shared/hierarchy.ts'
import type { Issue } from '../../shared/issue.ts'
import type { Project } from '../../shared/project.ts'
import { rankBetween } from '../../shared/rank.ts'
import { db } from '../db/index.ts'
import { issue as issueTable, projectSection } from '../db/schema.ts'
import { api, body, closeDatabase, defaultProjectId, defaultSchemeId, defaultStatusIds, resetDatabase, signUp } from '../test/helpers.ts'
import { addToProject, archiveProject, createProject, listProjects, patchProject, switchScheme } from '../test/project-helpers.ts'
import { addType, copyOfDefault, flatScheme, freeScheme, levelIds, mapByName, typeIds, updateScheme } from '../test/scheme-helpers.ts'
import { createIssue, getHierarchy, listIssues, send, withTreePaths, type ErrBody } from '../test/tree-helpers.ts'

let statusIds: Awaited<ReturnType<typeof defaultStatusIds>>
beforeEach(async () => {
  await resetDatabase()
  statusIds = await defaultStatusIds()
})
afterAll(closeDatabase)

const UNKNOWN = '00000000-0000-4000-8000-000000000000'
const usage = async (cookie: string, projectId: string) =>
  (await body<{ types: TypeUsage[] }>(await api(`/api/projects/${projectId}/type-usage`, { cookie }))).types
const projectOf = async (cookie: string, id: string): Promise<Project> => (await listProjects(cookie)).find((p) => p.id === id)!
const names = (issues: Issue[], h: Hierarchy) => {
  const byId = new Map(h.levels.flatMap((l) => l.types).map((t) => [t.id, t.name]))
  return Object.fromEntries(issues.map((i) => [i.title, byId.get(i.typeId)]))
}

/** An epic with two stories (one has a sub-task and a bug sibling) in `projectId`, built with the default scheme's types. */
async function tree(cookie: string, projectId: string, h: Hierarchy) {
  const ids = typeIds(h)
  const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic, projectId })
  const s1 = await createIssue(cookie, { title: 'Story 1', typeId: ids.Story, parentId: epic.id, projectId })
  const s2 = await createIssue(cookie, { title: 'Story 2', typeId: ids.Story, parentId: epic.id, projectId })
  const sub = await createIssue(cookie, { title: 'Sub', typeId: ids['Sub-task'], parentId: s2.id, projectId })
  const bug = await createIssue(cookie, { title: 'Loose bug', typeId: ids.Bug, projectId })
  return { epic, s1, s2, sub, bug }
}

async function setup() {
  const { cookie } = await signUp()
  const defaults = await getHierarchy(cookie)
  const copy = await copyOfDefault(cookie, 'Copy')
  const ops = await createProject(cookie, { name: 'Operations', key: 'OPS' })
  return { cookie, defaults, copy, ops }
}

describe('E15: types of another scheme', () => {
  it('E15: create and PATCH with a type from another scheme -> 400 typeId, nothing changed', async () => {
    const { cookie } = await signUp()
    const defaults = await getHierarchy(cookie)
    const flat = await flatScheme(cookie)
    const p = await createProject(cookie, { name: 'Support', key: 'SUP', schemeId: flat.id })
    const flatTask = typeIds(await getHierarchy(cookie, flat.id)).Task

    const created = await api('/api/issues', { ...send('POST', { projectId: p.id, title: 'X', typeId: typeIds(defaults).Task }), cookie })
    expect(created.status).toBe(400)
    expect(await body<ErrBody>(created)).toMatchObject({ error: 'Issue type not found', field: 'typeId' })
    expect(await listIssues(cookie, p.id)).toHaveLength(0)

    const ok = await createIssue(cookie, { title: 'Real', projectId: p.id })
    const patched = await api(`/api/issues/${ok.id}`, { ...send('PATCH', { typeId: typeIds(defaults).Bug }), cookie })
    expect(patched.status).toBe(400)
    expect(await body<ErrBody>(patched)).toMatchObject({ error: 'Issue type not found', field: 'typeId' })
    expect((await listIssues(cookie, p.id))[0].typeId).toBe(flatTask)
    // And the other way round: a Flat type in a default-scheme project.
    const back = await api('/api/issues', { ...send('POST', { projectId: await defaultProjectId(), title: 'Y', typeId: flatTask }), cookie })
    expect(back.status).toBe(400)
    expect((await body<ErrBody>(back)).field).toBe('typeId')
  })
})

describe('E16: default types follow the project\'s scheme', () => {
  it('E16: no typeId -> the default type of that project\'s scheme', async () => {
    const { cookie } = await signUp()
    const copy = await copyOfDefault(cookie, 'Copy')
    await addType(cookie, copy.id, levelIds(copy).Standard, 'Chore')
    const chore = typeIds(await getHierarchy(cookie, copy.id)).Chore
    await api(`/api/hierarchy-schemes/${copy.id}/types/${chore}`, { ...send('PATCH', { isDefault: true }), cookie })
    const flat = await flatScheme(cookie)
    const pCopy = await createProject(cookie, { name: 'On copy', key: 'CPY', schemeId: copy.id })
    const pFlat = await createProject(cookie, { name: 'On flat', key: 'FLT', schemeId: flat.id })
    expect((await createIssue(cookie, { title: 'A', projectId: pCopy.id })).typeId).toBe(chore)
    expect((await createIssue(cookie, { title: 'B', projectId: pFlat.id })).typeId).toBe(typeIds(await getHierarchy(cookie, flat.id)).Task)
    expect((await createIssue(cookie, { title: 'C' })).typeId).toBe(typeIds(await getHierarchy(cookie)).Task)
  })

  it('E16: under a parent -> the first type on the level below, in the parent\'s scheme', async () => {
    const { cookie } = await signUp()
    const copy = await copyOfDefault(cookie, 'Copy')
    await addType(cookie, copy.id, levelIds(copy).Standard, 'Feature', 0)
    const h = await getHierarchy(cookie, copy.id)
    const p = await createProject(cookie, { name: 'On copy', key: 'CPY', schemeId: copy.id })
    const epic = await createIssue(cookie, { title: 'Epic', typeId: typeIds(h).Epic, projectId: p.id })
    const child = await createIssue(cookie, { title: 'Child', parentId: epic.id, projectId: p.id })
    expect(child.typeId).toBe(typeIds(h).Feature)
    // The same in the default project gives the default scheme's first type, Story.
    const defaults = await getHierarchy(cookie)
    const dEpic = await createIssue(cookie, { title: 'Epic', typeId: typeIds(defaults).Epic })
    expect((await createIssue(cookie, { title: 'Child', parentId: dEpic.id })).typeId).toBe(typeIds(defaults).Story)
  })
})

describe('E18: the scheme of a new project', () => {
  it('E18: without schemeId -> the default scheme; with one -> that scheme', async () => {
    const { cookie } = await signUp()
    const flat = await flatScheme(cookie)
    expect((await createProject(cookie, { name: 'One', key: 'ONE' })).schemeId).toBe(await defaultSchemeId())
    expect((await createProject(cookie, { name: 'Two', key: 'TWO', schemeId: flat.id })).schemeId).toBe(flat.id)
    expect((await projectOf(cookie, await defaultProjectId())).schemeId).toBe(await defaultSchemeId())
  })

  it('E18: an unknown schemeId -> 400 schemeId, a malformed one -> 400 Invalid scheme id; no project created', async () => {
    const { cookie } = await signUp()
    const unknown = await api('/api/projects', { ...send('POST', { name: 'One', key: 'ONE', schemeId: UNKNOWN }), cookie })
    expect(unknown.status).toBe(400)
    expect(await body<ErrBody>(unknown)).toMatchObject({ error: 'Scheme not found', field: 'schemeId' })
    const bad = await api('/api/projects', { ...send('POST', { name: 'One', key: 'ONE', schemeId: 'nope' }), cookie })
    expect(bad.status).toBe(400)
    expect(await body<ErrBody>(bad)).toMatchObject({ error: 'Invalid scheme id', field: 'schemeId' })
    expect(await listProjects(cookie)).toHaveLength(1)
  })

  it('E18: PATCH with only schemeId -> 400 Nothing to update; with a name too, the scheme is not changed', async () => {
    const { cookie } = await signUp()
    const flat = await flatScheme(cookie)
    const p = await createProject(cookie, { name: 'One', key: 'ONE' })
    const only = await patchProject(cookie, p.id, { schemeId: flat.id })
    expect(only.status).toBe(400)
    expect((await body<ErrBody>(only)).error).toBe('Nothing to update')
    const both = await patchProject(cookie, p.id, { name: 'Renamed', schemeId: flat.id })
    expect(both.status).toBe(200)
    expect(await projectOf(cookie, p.id)).toMatchObject({ name: 'Renamed', schemeId: await defaultSchemeId() })
  })
})

describe('E19: type usage', () => {
  it('E19: counts home items only, ordered by level and then type position', async () => {
    const { cookie, defaults, ops } = await setup()
    const t = await tree(cookie, ops.id, defaults)
    const brkEpic = await createIssue(cookie, { title: 'BRK epic', typeId: typeIds(defaults).Epic })
    expect((await addToProject(cookie, brkEpic.id, ops.id)).status).toBe(201)
    const rows = await usage(cookie, ops.id)
    expect(rows.map((r) => [r.name, r.count])).toEqual([
      ['Epic', 1],
      ['Story', 2],
      ['Bug', 1],
      ['Sub-task', 1],
    ])
    expect(rows.find((r) => r.name === 'Story')!.typeId).toBe(typeIds(defaults).Story)
    expect(t.epic.projectId).toBe(ops.id)
  })

  it('E19: unknown project -> 404, malformed id -> 404; empty project -> []; archived project works', async () => {
    const { cookie, ops, defaults } = await setup()
    expect((await api(`/api/projects/${UNKNOWN}/type-usage`, { cookie })).status).toBe(404)
    expect((await api('/api/projects/nope/type-usage', { cookie })).status).toBe(404)
    expect(await usage(cookie, ops.id)).toEqual([])
    await createIssue(cookie, { title: 'T', typeId: typeIds(defaults).Task, projectId: ops.id })
    await archiveProject(cookie, ops.id)
    expect((await usage(cookie, ops.id)).map((r) => [r.name, r.count])).toEqual([['Task', 1]])
  })
})

describe('E20: switching an empty project', () => {
  it('E20: 200 without typeMap; the project uses the new scheme and updatedAt moves', async () => {
    const { cookie, copy, ops } = await setup()
    const res = await switchScheme(cookie, ops.id, { schemeId: copy.id })
    expect(res.status).toBe(200)
    const p = (await body<{ project: Project }>(res)).project
    expect(p.schemeId).toBe(copy.id)
    expect(new Date(p.updatedAt).getTime()).toBeGreaterThanOrEqual(new Date(ops.updatedAt).getTime())
    expect((await projectOf(cookie, ops.id)).schemeId).toBe(copy.id)
  })
})

describe('E21: switching with a full mapping', () => {
  it('E21: types are replaced; parents, ranks, sections, keys, updatedAt and roll-ups are unchanged', async () => {
    const { cookie, defaults, copy, ops } = await setup()
    await tree(cookie, ops.id, defaults)
    const before = await listIssues(cookie, ops.id)
    const target = await getHierarchy(cookie, copy.id)
    const res = await switchScheme(cookie, ops.id, { schemeId: copy.id, typeMap: mapByName(defaults, target) })
    expect(res.status).toBe(200)
    expect((await body<{ project: Project }>(res)).project.schemeId).toBe(copy.id)

    const after = await listIssues(cookie, ops.id)
    expect(after).toHaveLength(before.length)
    const strip = (i: Issue) => ({ ...i, typeId: undefined })
    expect(after.map(strip)).toEqual(before.map(strip))
    expect(names(after, target)).toEqual(names(before, defaults))
    // Every type now belongs to the copy.
    const copyTypeIds = new Set(target.levels.flatMap((l) => l.types.map((t) => t.id)))
    for (const i of after) expect(copyTypeIds.has(i.typeId)).toBe(true)
    // Counts moved with the issues.
    const afterTarget = await getHierarchy(cookie, copy.id)
    expect(afterTarget.levels.flatMap((l) => l.types).reduce((n, t) => n + t.issueCount, 0)).toBe(5)
    expect((await getHierarchy(cookie)).levels.flatMap((l) => l.types).reduce((n, t) => n + t.issueCount, 0)).toBe(0)
    expect(after.find((i) => i.title === 'Epic')!.rollup).toEqual(before.find((i) => i.title === 'Epic')!.rollup)
  })

  it('E21: a project whose issues keep working after the switch (create a child under the mapped parent)', async () => {
    const { cookie, defaults, copy, ops } = await setup()
    const t = await tree(cookie, ops.id, defaults)
    const target = await getHierarchy(cookie, copy.id)
    await switchScheme(cookie, ops.id, { schemeId: copy.id, typeMap: mapByName(defaults, target) })
    const child = await createIssue(cookie, { title: 'New child', parentId: t.epic.id, projectId: ops.id })
    expect(child.typeId).toBe(typeIds(target).Story)
  })
})

describe('E22: mapping errors', () => {
  it('E22: an unmapped type -> 400 typeMap naming it with its count; nothing changed', async () => {
    const { cookie, defaults, copy, ops } = await setup()
    await tree(cookie, ops.id, defaults)
    const target = await getHierarchy(cookie, copy.id)
    const full = mapByName(defaults, target)
    const partial = { ...full }
    delete partial[typeIds(defaults).Story]
    delete partial[typeIds(defaults).Bug]
    const res = await switchScheme(cookie, ops.id, { schemeId: copy.id, typeMap: partial })
    expect(res.status).toBe(400)
    expect(await body<ErrBody>(res)).toMatchObject({
      error: 'Choose a type in "Copy" for Story (2 issues), Bug (1 issue).',
      field: 'typeMap',
    })
    // No typeMap at all lists every type in use.
    const none = await switchScheme(cookie, ops.id, { schemeId: copy.id })
    expect(none.status).toBe(400)
    expect((await body<ErrBody>(none)).error).toBe('Choose a type in "Copy" for Epic (1 issue), Story (2 issues), Bug (1 issue), Sub-task (1 issue).')
    expect((await projectOf(cookie, ops.id)).schemeId).toBe(await defaultSchemeId())
    expect(await usage(cookie, ops.id)).toHaveLength(4)
  })

  it('E22: more than five unmapped types -> five names, then ", and N more"', async () => {
    const { cookie, defaults, copy, ops } = await setup()
    // Add a sixth type in use.
    const withChore = await addType(cookie, await defaultSchemeId(), levelIds(defaults).Standard, 'Chore')
    for (const t of ['Epic', 'Story', 'Task', 'Bug', 'Sub-task', 'Chore']) {
      await createIssue(cookie, { title: `I ${t}`, typeId: typeIds(withChore)[t], projectId: ops.id })
    }
    const res = await switchScheme(cookie, ops.id, { schemeId: copy.id })
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).error).toBe(
      'Choose a type in "Copy" for Epic (1 issue), Story (1 issue), Task (1 issue), Bug (1 issue), Chore (1 issue), and 1 more.',
    )
  })

  it('E22: a value outside the target scheme, or a nonexistent type id -> 400 typeMap', async () => {
    const { cookie, defaults, copy, ops } = await setup()
    await createIssue(cookie, { title: 'T', typeId: typeIds(defaults).Task, projectId: ops.id })
    for (const value of [typeIds(defaults).Bug, UNKNOWN]) {
      const res = await switchScheme(cookie, ops.id, { schemeId: copy.id, typeMap: { [typeIds(defaults).Task]: value } })
      expect(res.status).toBe(400)
      expect(await body<ErrBody>(res)).toMatchObject({ error: 'Issue type not found', field: 'typeMap' })
    }
    expect((await projectOf(cookie, ops.id)).schemeId).toBe(await defaultSchemeId())
  })

  it('E22: a malformed map -> 400 with field typeMap', async () => {
    const { cookie, defaults, copy, ops } = await setup()
    await createIssue(cookie, { title: 'T', typeId: typeIds(defaults).Task, projectId: ops.id })
    const target = typeIds(await getHierarchy(cookie, copy.id)).Task
    for (const typeMap of ['text', 5, ['a'], { 'not-a-uuid': target }, { [typeIds(defaults).Task]: 'not-a-uuid' }, { [typeIds(defaults).Task]: 7 }, null]) {
      const res = await switchScheme(cookie, ops.id, { schemeId: copy.id, typeMap })
      expect(res.status, JSON.stringify(typeMap)).toBe(400)
      expect((await body<ErrBody>(res)).field, JSON.stringify(typeMap)).toBe('typeMap')
    }
    expect((await projectOf(cookie, ops.id)).schemeId).toBe(await defaultSchemeId())
  })

  it('E22: extra keys are ignored', async () => {
    const { cookie, defaults, copy, ops } = await setup()
    await createIssue(cookie, { title: 'T', typeId: typeIds(defaults).Task, projectId: ops.id })
    const target = await getHierarchy(cookie, copy.id)
    const typeMap = { ...mapByName(defaults, target), [UNKNOWN]: typeIds(target).Bug, [typeIds(defaults).Bug]: typeIds(target).Epic }
    const res = await switchScheme(cookie, ops.id, { schemeId: copy.id, typeMap })
    expect(res.status).toBe(200)
    expect((await listIssues(cookie, ops.id))[0].typeId).toBe(typeIds(target).Task)
  })

  it('E22: a malformed schemeId -> 400 schemeId', async () => {
    const { cookie, ops } = await setup()
    const res = await switchScheme(cookie, ops.id, { schemeId: 'nope' })
    expect(res.status).toBe(400)
    expect(await body<ErrBody>(res)).toMatchObject({ error: 'Invalid scheme id', field: 'schemeId' })
  })
})

describe('E23: a mapping that breaks parent links', () => {
  it('E23: mapping everything into a one-level scheme -> 400 with conflicts; scheme and types unchanged', async () => {
    const { cookie, defaults, ops } = await setup()
    await tree(cookie, ops.id, defaults)
    const flat = await flatScheme(cookie)
    const task = typeIds(await getHierarchy(cookie, flat.id)).Task
    const typeMap = Object.fromEntries(Object.values(typeIds(defaults)).map((id) => [id, task]))
    const before = await listIssues(cookie, ops.id)
    const res = await switchScheme(cookie, ops.id, { schemeId: flat.id, typeMap })
    expect(res.status).toBe(400)
    const b = await body<ErrBody>(res)
    expect(b.error).toBe(
      `Can't switch Operations to "Flat": 3 issues would no longer be one level below their parent. Choose other types, or remove those parent links first.`,
    )
    expect(b.conflicts?.count).toBe(3)
    expect(b.conflicts?.issues.map((i) => i.title).sort()).toEqual(['Story 1', 'Story 2', 'Sub'])
    expect(await listIssues(cookie, ops.id)).toEqual(before)
    expect((await projectOf(cookie, ops.id)).schemeId).toBe(await defaultSchemeId())
  })

  it('E23: a mapping that skips a level (Story -> Epic level, Epic -> Epic level) is refused too', async () => {
    const { cookie, defaults, copy, ops } = await setup()
    await tree(cookie, ops.id, defaults)
    const target = await getHierarchy(cookie, copy.id)
    const typeMap = { ...mapByName(defaults, target), [typeIds(defaults).Story]: typeIds(target).Epic }
    const res = await switchScheme(cookie, ops.id, { schemeId: copy.id, typeMap })
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).conflicts?.count).toBeGreaterThan(0)
    expect((await projectOf(cookie, ops.id)).schemeId).toBe(await defaultSchemeId())
  })

  it('E23: links in another project are not counted as conflicts', async () => {
    const { cookie, defaults, ops } = await setup()
    await tree(cookie, await defaultProjectId(), defaults) // links in BRK only
    await createIssue(cookie, { title: 'Solo', typeId: typeIds(defaults).Task, projectId: ops.id })
    const flat = await flatScheme(cookie)
    const task = typeIds(await getHierarchy(cookie, flat.id)).Task
    const res = await switchScheme(cookie, ops.id, { schemeId: flat.id, typeMap: { [typeIds(defaults).Task]: task } })
    expect(res.status).toBe(200)
  })
})

describe('E24: unusual but valid mappings', () => {
  it('E24: two types on the same level mapped to one type works', async () => {
    const { cookie, defaults, ops } = await setup()
    const ids = typeIds(defaults)
    await createIssue(cookie, { title: 'Story', typeId: ids.Story, projectId: ops.id })
    await createIssue(cookie, { title: 'Bug', typeId: ids.Bug, projectId: ops.id })
    await createIssue(cookie, { title: 'Task', typeId: ids.Task, projectId: ops.id })
    const flat = await flatScheme(cookie)
    const task = typeIds(await getHierarchy(cookie, flat.id)).Task
    const res = await switchScheme(cookie, ops.id, { schemeId: flat.id, typeMap: { [ids.Story]: task, [ids.Bug]: task, [ids.Task]: task } })
    expect(res.status).toBe(200)
    expect((await listIssues(cookie, ops.id)).every((i) => i.typeId === task)).toBe(true)
    expect((await getHierarchy(cookie, flat.id)).levels[0].types[0].issueCount).toBe(3)
  })

  it('E24: types without any parent links can be mapped to any level', async () => {
    const { cookie, defaults, copy, ops } = await setup()
    const ids = typeIds(defaults)
    await createIssue(cookie, { title: 'Task', typeId: ids.Task, projectId: ops.id })
    await createIssue(cookie, { title: 'Epic', typeId: ids.Epic, projectId: ops.id })
    const target = await getHierarchy(cookie, copy.id)
    const t = typeIds(target)
    const res = await switchScheme(cookie, ops.id, { schemeId: copy.id, typeMap: { [ids.Task]: t['Sub-task'], [ids.Epic]: t.Bug } })
    expect(res.status).toBe(200)
    expect(names(await listIssues(cookie, ops.id), target)).toEqual({ Task: 'Sub-task', Epic: 'Bug' })
  })
})

describe('E25: switching to the current scheme', () => {
  it('E25: 200, nothing written (project updatedAt and issue types unchanged), typeMap ignored', async () => {
    const { cookie, defaults, ops } = await setup()
    await tree(cookie, ops.id, defaults)
    const before = await listIssues(cookie, ops.id)
    const projectBefore = await projectOf(cookie, ops.id)
    const res = await switchScheme(cookie, ops.id, { schemeId: await defaultSchemeId(), typeMap: { [UNKNOWN]: UNKNOWN } })
    expect(res.status).toBe(200)
    expect((await body<{ project: Project }>(res)).project).toEqual(projectBefore)
    expect(await listIssues(cookie, ops.id)).toEqual(before)
  })

  it('E25: a double submit -> two 200s, the types are mapped once and updatedAt is the same afterwards', async () => {
    const { cookie, defaults, copy, ops } = await setup()
    await tree(cookie, ops.id, defaults)
    const target = await getHierarchy(cookie, copy.id)
    const payload = { schemeId: copy.id, typeMap: mapByName(defaults, target) }
    const [a, b] = await Promise.all([switchScheme(cookie, ops.id, payload), switchScheme(cookie, ops.id, payload)])
    expect([a.status, b.status]).toEqual([200, 200])
    expect(names(await listIssues(cookie, ops.id), target)).toEqual({
      Epic: 'Epic',
      'Story 1': 'Story',
      'Story 2': 'Story',
      Sub: 'Sub-task',
      'Loose bug': 'Bug',
    })
  })
})

describe('E26: refused switches', () => {
  it('E26: an archived project -> 400 with the archived message; nothing changed', async () => {
    const { cookie, copy, ops } = await setup()
    await archiveProject(cookie, ops.id)
    const res = await switchScheme(cookie, ops.id, { schemeId: copy.id })
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).error).toBe("Operations is archived, so it can't be changed. Restore it first.")
    expect((await projectOf(cookie, ops.id)).schemeId).toBe(await defaultSchemeId())
  })

  it('E26: an unknown scheme -> 400 schemeId; an unknown project -> 404; a malformed project id -> 404', async () => {
    const { cookie, ops } = await setup()
    const scheme = await switchScheme(cookie, ops.id, { schemeId: UNKNOWN })
    expect(scheme.status).toBe(400)
    expect(await body<ErrBody>(scheme)).toMatchObject({ error: 'Scheme not found', field: 'schemeId' })
    expect((await switchScheme(cookie, UNKNOWN, { schemeId: await defaultSchemeId() })).status).toBe(404)
    expect((await switchScheme(cookie, 'nope', { schemeId: await defaultSchemeId() })).status).toBe(404)
  })

  it('E26: a body that is not JSON or has no schemeId -> 400', async () => {
    const { cookie, ops } = await setup()
    expect((await api(`/api/projects/${ops.id}/scheme`, { method: 'POST', body: '{nope', cookie })).status).toBe(400)
    expect((await switchScheme(cookie, ops.id, {})).status).toBe(400)
  })
})

describe('E27: switching while other writes happen', () => {
  it('E27: creates and bulk edits during a switch all finish without a 500; every item ends on the new scheme', async () => {
    const { cookie, defaults, copy, ops } = await setup()
    const t = await tree(cookie, ops.id, defaults)
    const target = await getHierarchy(cookie, copy.id)
    const typeMap = mapByName(defaults, target)
    const calls: Promise<Response>[] = []
    for (let i = 0; i < 6; i++) {
      calls.push(api('/api/issues', { ...send('POST', { projectId: ops.id, title: `Created ${i}` }), cookie }))
      calls.push(api('/api/issues/bulk', { ...send('POST', { ids: [t.epic.id, t.s1.id, t.s2.id, t.sub.id], statusId: i % 2 ? statusIds.done : statusIds.in_progress }), cookie }))
      if (i === 2) calls.push(switchScheme(cookie, ops.id, { schemeId: copy.id, typeMap }))
    }
    const results = await Promise.all(calls)
    for (const r of results) expect([200, 201]).toContain(r.status)
    const projectScheme = (await projectOf(cookie, ops.id)).schemeId
    expect(projectScheme).toBe(copy.id)
    const issues = await listIssues(cookie, ops.id)
    expect(issues).toHaveLength(11)
    // I14: every home issue's type belongs to the project's scheme.
    const copyTypeIds = new Set(target.levels.flatMap((l) => l.types.map((x) => x.id)))
    for (const i of issues) expect(copyTypeIds.has(i.typeId), i.title).toBe(true)
  })
})

describe('E28: switching a large project', () => {
  it('E28: 5,000 items switch in under 5 seconds and every type is replaced', async () => {
    const { cookie, defaults, copy, ops } = await setup()
    const ids = typeIds(defaults)
    const [section] = await db
      .insert(projectSection)
      .values({ projectId: ops.id, name: 'Perf', position: 99 })
      .returning({ id: projectSection.id })
    const rows: (typeof issueTable.$inferInsert)[] = []
    let rank: string | null = null
    const next = () => (rank = rankBetween(rank, null))
    const rowFor = (title: string, typeId: string, parentId: string | null) => {
      const id = crypto.randomUUID()
      rows.push({ id, projectId: ops.id, number: rows.length + 1, title, typeId, parentId, sectionId: parentId ? null : section.id, rank: next(), statusId: statusIds.todo })
      return id
    }
    const epics: string[] = []
    const stories: string[] = []
    for (let i = 0; i < 500; i++) epics.push(rowFor(`Epic ${i}`, ids.Epic, null))
    for (let i = 0; i < 2000; i++) stories.push(rowFor(`Story ${i}`, ids.Story, epics[i % 500]))
    for (let i = 0; i < 2500; i++) rowFor(`Sub ${i}`, ids['Sub-task'], stories[i % 2000])
    expect(rows).toHaveLength(5000)
    const treeRows = withTreePaths(rows)
    for (let i = 0; i < rows.length; i += 500) await db.insert(issueTable).values(treeRows.slice(i, i + 500))

    const target = await getHierarchy(cookie, copy.id)
    const start = performance.now()
    const res = await switchScheme(cookie, ops.id, { schemeId: copy.id, typeMap: mapByName(defaults, target) })
    const elapsed = performance.now() - start
    expect(res.status).toBe(200)
    expect(elapsed).toBeLessThan(5000)
    const t = typeIds(target)
    const counts = await db
      .select({ typeId: issueTable.typeId })
      .from(issueTable)
      .where(eq(issueTable.projectId, ops.id))
    expect(counts).toHaveLength(5000)
    const wanted = new Set([t.Epic, t.Story, t['Sub-task']])
    expect(counts.every((r) => wanted.has(r.typeId))).toBe(true)
  }, 60_000)
})

describe('E26: switching to a free or flexible scheme', () => {
  const allTo = (defaults: Hierarchy, task: string) => Object.fromEntries(Object.values(typeIds(defaults)).map((id) => [id, task]))

  it('E26: to a free scheme any complete mapping works, and the parent links stay', async () => {
    const { cookie, defaults, ops } = await setup()
    const t = await tree(cookie, ops.id, defaults)
    const free = await freeScheme(cookie, { name: 'Free target' })
    const task = typeIds(await getHierarchy(cookie, free.id)).Task
    const res = await switchScheme(cookie, ops.id, { schemeId: free.id, typeMap: allTo(defaults, task) })
    expect(res.status).toBe(200)
    expect((await projectOf(cookie, ops.id)).schemeId).toBe(free.id)
    const after = await listIssues(cookie, ops.id)
    expect(after.every((i) => i.typeId === task)).toBe(true)
    expect(after.find((i) => i.id === t.sub.id)!.parentId).toBe(t.s2.id)
    expect(after.find((i) => i.id === t.s1.id)!.parentId).toBe(t.epic.id)
  })

  it('E26: to a flexible scheme -> refused with conflicts only where the parent is not above', async () => {
    const { cookie, defaults, copy, ops } = await setup()
    const t = await tree(cookie, ops.id, defaults)
    expect((await updateScheme(cookie, copy.id, { mode: 'flexible' })).status).toBe(200)
    const target = await getHierarchy(cookie, copy.id)
    // Epic -> Story: its two Story children are on the same level now. The Sub-task still sits below Story 2.
    const typeMap = { ...mapByName(defaults, target), [typeIds(defaults).Epic]: typeIds(target).Story }
    const before = await listIssues(cookie, ops.id)
    const res = await switchScheme(cookie, ops.id, { schemeId: copy.id, typeMap })
    expect(res.status).toBe(400)
    const b = await body<ErrBody>(res)
    expect(b.error).toContain('2 issues would no longer have a parent on a level above them. Choose other types, or remove those parent links first.')
    expect(b.conflicts?.count).toBe(2)
    expect(b.conflicts?.issues.map((i) => i.id).sort()).toEqual([t.s1.id, t.s2.id].sort())
    expect(await listIssues(cookie, ops.id)).toEqual(before)
    expect((await projectOf(cookie, ops.id)).schemeId).toBe(await defaultSchemeId())
  })

  it('E26: a mapping that skips a level works for a flexible target and is refused for a strict one', async () => {
    const { cookie, defaults, copy, ops } = await setup()
    const strictCopy = await copyOfDefault(cookie, 'Strict copy')
    const epic = await createIssue(cookie, { title: 'Epic', typeId: typeIds(defaults).Epic, projectId: ops.id })
    await createIssue(cookie, { title: 'Story', typeId: typeIds(defaults).Story, parentId: epic.id, projectId: ops.id })
    expect((await updateScheme(cookie, copy.id, { mode: 'flexible' })).status).toBe(200)
    const skip = (target: Hierarchy) => ({ ...mapByName(defaults, target), [typeIds(defaults).Story]: typeIds(target)['Sub-task'] })

    const strictRes = await switchScheme(cookie, ops.id, { schemeId: strictCopy.id, typeMap: skip(await getHierarchy(cookie, strictCopy.id)) })
    expect(strictRes.status).toBe(400)
    expect((await body<ErrBody>(strictRes)).conflicts?.count).toBe(1)

    const flexRes = await switchScheme(cookie, ops.id, { schemeId: copy.id, typeMap: skip(await getHierarchy(cookie, copy.id)) })
    expect(flexRes.status).toBe(200)
    const after = await listIssues(cookie, ops.id)
    expect(after.find((i) => i.title === 'Story')!.parentId).toBe(epic.id)
  })
})

describe('E27: switching to a free scheme with a max depth', () => {
  it('E27: a tree deeper than the limit -> 400 with the deeper items as conflicts; nothing changed', async () => {
    const { cookie, defaults, ops } = await setup()
    const t = await tree(cookie, ops.id, defaults)
    const free = await freeScheme(cookie, { name: 'Shallow', maxDepth: 2 })
    const task = typeIds(await getHierarchy(cookie, free.id)).Task
    const typeMap = Object.fromEntries(Object.values(typeIds(defaults)).map((id) => [id, task]))
    const before = await listIssues(cookie, ops.id)
    const res = await switchScheme(cookie, ops.id, { schemeId: free.id, typeMap })
    expect(res.status).toBe(400)
    const b = await body<ErrBody>(res)
    expect(b.error).toBe(
      `Can't switch Operations to "Shallow": 1 issue is deeper than the 2 levels "Shallow" allows. Move them up first.`,
    )
    expect(b.conflicts?.count).toBe(1)
    expect(b.conflicts?.issues.map((i) => i.id)).toEqual([t.sub.id])
    expect(await listIssues(cookie, ops.id)).toEqual(before)
    expect((await projectOf(cookie, ops.id)).schemeId).toBe(await defaultSchemeId())
    // A limit that fits works.
    expect((await updateScheme(cookie, free.id, { maxDepth: 3 })).status).toBe(200)
    expect((await switchScheme(cookie, ops.id, { schemeId: free.id, typeMap })).status).toBe(200)
  })
})
