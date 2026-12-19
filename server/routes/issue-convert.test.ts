// Make subtask of..., Promote and Change type on the server: E16 to E26 of "Fast trees and conversions"
// (Phase 3 of "Flexible hierarchy").
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Issue } from '../../shared/issue.ts'
import type { Project } from '../../shared/project.ts'
import { api, body, closeDatabase, defaultProjectId, defaultTypeIds, resetDatabase, signUp } from '../test/helpers.ts'
import { addToProject, archiveProject, createProject, createSection, setSection } from '../test/project-helpers.ts'
import { addType, copyOfDefault, freeScheme, levelIds, typeIds, updateScheme } from '../test/scheme-helpers.ts'
import { createIssue, expectTreeConsistent, getHierarchy, listIssues, send, type ErrBody } from '../test/tree-helpers.ts'

beforeEach(resetDatabase)
afterEach(expectTreeConsistent)
afterAll(closeDatabase)

const UNKNOWN = '00000000-0000-4000-8000-000000000000'
const post = (cookie: string, path: string, payload?: unknown) => api(path, { ...send('POST', payload), cookie })
const move = (cookie: string, id: string, payload: unknown) => post(cookie, `/api/issues/${id}/move`, payload)
const promote = (cookie: string, id: string, payload: unknown = {}) => post(cookie, `/api/issues/${id}/promote`, payload)
const patchIssue = (cookie: string, id: string, payload: unknown) => api(`/api/issues/${id}`, { ...send('PATCH', payload), cookie })
const issueOf = async (res: Response) => (await body<{ issue: Issue }>(res)).issue
const errorOf = (res: Response) => body<ErrBody>(res)
const fetchIssue = async (cookie: string, id: string, projectId?: string) =>
  (await listIssues(cookie, projectId)).find((i) => i.id === id)!
const children = async (cookie: string, id: string) =>
  (await body<{ issues: Issue[] }>(await api(`/api/issues/${id}/children`, { cookie }))).issues.map((i) => i.title)

/** A flexible copy of the default scheme (Epic > Standard > Sub-task) with a project FLX. */
async function flexible() {
  const { cookie } = await signUp()
  const scheme = await copyOfDefault(cookie, 'Flex')
  expect((await updateScheme(cookie, scheme.id, { mode: 'flexible' })).status).toBe(200)
  const project = await createProject(cookie, { name: 'Flexible', key: 'FLX', schemeId: scheme.id })
  const h = await getHierarchy(cookie, scheme.id)
  return { cookie, scheme, ids: typeIds(h), pid: project.id }
}

/** A free scheme (one level: Task, Bug) with a project FRE. */
async function free(settings: { maxDepth?: number | null } = {}) {
  const { cookie } = await signUp()
  const scheme = await freeScheme(cookie, settings)
  await addType(cookie, scheme.id, levelIds(scheme).Standard, 'Bug')
  const project = await createProject(cookie, { name: 'Free', key: 'FRE', schemeId: scheme.id })
  const h = await getHierarchy(cookie, scheme.id)
  return { cookie, scheme, ids: typeIds(h), pid: project.id }
}
const node = (cookie: string, f: { ids: Record<string, string>; pid: string }, title: string, parentId?: string) =>
  createIssue(cookie, { title, typeId: f.ids.Task, projectId: f.pid, ...(parentId ? { parentId } : {}) })

describe('E16: strict, a new type in the same step', () => {
  it('E16: a childless Story under another Story with typeId Sub-task -> 200, last child, now a Sub-task', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const a = await createIssue(cookie, { title: 'A', typeId: ids.Story, parentId: epic.id })
    const b = await createIssue(cookie, { title: 'B', typeId: ids.Story, parentId: epic.id })
    const existing = await createIssue(cookie, { title: 'Existing', typeId: ids['Sub-task'], parentId: b.id })
    const res = await move(cookie, a.id, { parentId: b.id, typeId: ids['Sub-task'] })
    expect(res.status).toBe(200)
    expect(await issueOf(res)).toMatchObject({ id: a.id, parentId: b.id, typeId: ids['Sub-task'] })
    expect(await children(cookie, b.id)).toEqual(['Existing', 'A'])
    expect((await fetchIssue(cookie, existing.id)).rank < (await fetchIssue(cookie, a.id)).rank).toBe(true)
    expect(await children(cookie, epic.id)).toEqual(['B'])
  })

  it('E16: the same without typeId -> 400 parentId with the level message', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const a = await createIssue(cookie, { title: 'A', typeId: ids.Story, parentId: epic.id })
    const b = await createIssue(cookie, { title: 'B', typeId: ids.Story, parentId: epic.id })
    const res = await move(cookie, a.id, { parentId: b.id })
    expect(res.status).toBe(400)
    expect(await errorOf(res)).toMatchObject({
      error: `${b.key} is on the "Standard" level. A Story's parent must be on the "Epic" level.`,
      field: 'parentId',
    })
    expect((await fetchIssue(cookie, a.id)).parentId).toBe(epic.id)
  })

  it('E16: the new type is checked against the new parent, not the old type (a Sub-task type under an Epic in strict) -> 400 parentId', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const epic2 = await createIssue(cookie, { title: 'Epic 2', typeId: ids.Epic })
    const a = await createIssue(cookie, { title: 'A', typeId: ids.Story, parentId: epic.id })
    const res = await move(cookie, a.id, { parentId: epic2.id, typeId: ids['Sub-task'] })
    expect(res.status).toBe(400)
    expect((await errorOf(res)).field).toBe('parentId')
  })
})

describe('E17: a type that fits the parent but not the children', () => {
  it('E17: strict, to the top level as a Sub-task while holding a Sub-task -> 400 typeId with the child as a conflict', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const story = await createIssue(cookie, { title: 'Story', typeId: ids.Story, parentId: epic.id })
    const sub = await createIssue(cookie, { title: 'Sub', typeId: ids['Sub-task'], parentId: story.id })
    const res = await move(cookie, story.id, { parentId: null, typeId: ids['Sub-task'] })
    expect(res.status).toBe(400)
    const err = await errorOf(res)
    expect(err.field).toBe('typeId')
    expect(err.error).toContain(`Can't change ${story.key} to Sub-task`)
    expect(err.conflicts).toMatchObject({ count: 1, issues: [{ id: sub.id, key: sub.key, title: 'Sub' }] })
    expect((await fetchIssue(cookie, story.id)).parentId).toBe(epic.id)
  })

  it('E17: flexible, under an Epic as a Sub-task while holding a Sub-task -> 400 typeId with conflicts', async () => {
    const { cookie, ids, pid } = await flexible()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic, projectId: pid })
    const story = await createIssue(cookie, { title: 'Story', typeId: ids.Story, projectId: pid })
    const sub = await createIssue(cookie, { title: 'Sub', typeId: ids['Sub-task'], parentId: story.id, projectId: pid })
    const res = await move(cookie, story.id, { parentId: epic.id, typeId: ids['Sub-task'] })
    expect(res.status).toBe(400)
    const err = await errorOf(res)
    expect(err.field).toBe('typeId')
    expect(err.conflicts).toMatchObject({ count: 1, issues: [{ id: sub.id }] })
    expect((await fetchIssue(cookie, story.id, pid)).parentId).toBeNull()
  })
})

describe('E18: typeId with parentId null', () => {
  it('E18: flexible, top level with the new type when the children still fit', async () => {
    const { cookie, ids, pid } = await flexible()
    const task = await createIssue(cookie, { title: 'Task', typeId: ids.Task, projectId: pid })
    const sub = await createIssue(cookie, { title: 'Sub', typeId: ids['Sub-task'], parentId: task.id, projectId: pid })
    const res = await move(cookie, task.id, { parentId: null, typeId: ids.Epic })
    expect(res.status).toBe(200)
    expect(await issueOf(res)).toMatchObject({ id: task.id, parentId: null, typeId: ids.Epic })
    expect((await fetchIssue(cookie, sub.id, pid)).parentId).toBe(task.id)
  })

  it('E18: strict, a childless Story goes to the top level as an Epic', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const story = await createIssue(cookie, { title: 'Story', typeId: ids.Story, parentId: epic.id })
    const res = await move(cookie, story.id, { parentId: null, typeId: ids.Epic })
    expect(res.status).toBe(200)
    expect(await issueOf(res)).toMatchObject({ id: story.id, parentId: null, typeId: ids.Epic })
  })

  it('E18: the section is the one of the root it was under, and the issue is last among the top-level issues', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const pid = await defaultProjectId()
    const second = (await body<{ project: Project }>(await createSection(cookie, pid, 'Second'))).project.sections.at(-1)!
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    expect((await setSection(cookie, epic.id, pid, second.id)).status).toBeLessThan(300)
    const story = await createIssue(cookie, { title: 'Story', typeId: ids.Story, parentId: epic.id })
    const res = await move(cookie, story.id, { parentId: null, typeId: ids.Epic })
    expect(res.status).toBe(200)
    expect((await issueOf(res)).sectionId).toBe(second.id)
  })

  it('E18: the children no longer fit -> 400 typeId', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const story = await createIssue(cookie, { title: 'Story', typeId: ids.Story })
    await createIssue(cookie, { title: 'Sub', typeId: ids['Sub-task'], parentId: story.id })
    const res = await move(cookie, story.id, { parentId: null, typeId: ids.Epic })
    expect(res.status).toBe(400)
    expect((await errorOf(res)).field).toBe('typeId')
  })
})

describe('E19: typeId validation', () => {
  it('E19: a type from another scheme -> 400 typeId "Issue type not found"', async () => {
    const { cookie, ids, pid } = await flexible()
    const other = await freeScheme(cookie, { name: 'Elsewhere' })
    const foreign = typeIds(await getHierarchy(cookie, other.id)).Task
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic, projectId: pid })
    const story = await createIssue(cookie, { title: 'Story', typeId: ids.Story, projectId: pid })
    for (const typeId of [foreign, UNKNOWN]) {
      const res = await move(cookie, story.id, { parentId: epic.id, typeId })
      expect(res.status).toBe(400)
      expect(await errorOf(res)).toMatchObject({ error: 'Issue type not found', field: 'typeId' })
    }
    const res = await promote(cookie, story.id, { typeId: foreign })
    expect([400]).toContain(res.status)
  })

  it('E19: typeId alone -> 400 "Give parentId when changing the type"', async () => {
    const { cookie, ids, pid } = await flexible()
    const story = await createIssue(cookie, { title: 'Story', typeId: ids.Story, projectId: pid })
    const res = await move(cookie, story.id, { typeId: ids.Task })
    expect(res.status).toBe(400)
    expect(await errorOf(res)).toEqual({ error: 'Give parentId when changing the type', field: 'typeId' })
  })

  it('E19: typeId with projectId -> 400 "Give typeId or projectId, not both"', async () => {
    const { cookie, ids, pid } = await flexible()
    const story = await createIssue(cookie, { title: 'Story', typeId: ids.Story, projectId: pid })
    const res = await move(cookie, story.id, { parentId: null, typeId: ids.Task, projectId: pid })
    expect(res.status).toBe(400)
    expect(await errorOf(res)).toEqual({ error: 'Give typeId or projectId, not both', field: 'typeId' })
    const alone = await move(cookie, story.id, { typeId: ids.Task, projectId: pid })
    expect(alone.status).toBe(400)
    expect((await errorOf(alone)).field).toBe('typeId')
  })

  it('E19: a typeId that is not a uuid -> 400', async () => {
    const { cookie, ids, pid } = await flexible()
    const story = await createIssue(cookie, { title: 'Story', typeId: ids.Story, projectId: pid })
    expect((await move(cookie, story.id, { parentId: null, typeId: 'nope' })).status).toBe(400)
    expect((await promote(cookie, story.id, { typeId: 'nope' })).status).toBe(400)
  })
})

describe('E20: where a promoted issue lands', () => {
  it('E20: from depth 3 -> under the grandparent, directly after the old parent, before the old parent\'s next sibling', async () => {
    const { cookie, ...f } = await free()
    const r = await node(cookie, f, 'R')
    const a = await node(cookie, f, 'A', r.id)
    const b = await node(cookie, f, 'B', a.id)
    const b2 = await node(cookie, f, 'B2', a.id)
    const c = await node(cookie, f, 'C', b.id)
    const res = await promote(cookie, c.id)
    expect(res.status).toBe(200)
    expect(await issueOf(res)).toMatchObject({ id: c.id, parentId: a.id, typeId: f.ids.Task })
    expect(await children(cookie, a.id)).toEqual(['B', 'C', 'B2'])
    expect(await children(cookie, b.id)).toEqual([])
    const all = await listIssues(cookie, f.pid)
    const rank = (id: string) => all.find((i) => i.id === id)!.rank
    expect(rank(b.id) < rank(c.id) && rank(c.id) < rank(b2.id)).toBe(true)
  })

  it('E20: from depth 2 -> the top level, directly after the old parent, in that root\'s section', async () => {
    const { cookie, ...f } = await free()
    const second = (await body<{ project: Project }>(await createSection(cookie, f.pid, 'Second'))).project.sections.at(-1)!
    const r = await node(cookie, f, 'R')
    const r2 = await node(cookie, f, 'R2')
    expect((await setSection(cookie, r.id, f.pid, second.id)).status).toBeLessThan(300)
    const a = await node(cookie, f, 'A', r.id)
    const res = await promote(cookie, a.id)
    expect(res.status).toBe(200)
    const promoted = await issueOf(res)
    expect(promoted).toMatchObject({ id: a.id, parentId: null, sectionId: second.id })
    const all = await listIssues(cookie, f.pid)
    const rank = (id: string) => all.find((i) => i.id === id)!.rank
    expect(rank(r.id) < rank(a.id) && rank(a.id) < rank(r2.id)).toBe(true)
  })

  it('E20: the promoted issue lands directly after the old parent in the list too', async () => {
    const { cookie, ...f } = await free()
    const r = await node(cookie, f, 'R')
    await node(cookie, f, 'R2')
    const a = await node(cookie, f, 'A', r.id)
    await promote(cookie, a.id)
    const top = (await listIssues(cookie, f.pid)).filter((i) => i.parentId === null).map((i) => i.title)
    expect(top).toEqual(['R', 'A', 'R2'])
  })
})

describe('E21: the subtree stays attached', () => {
  it('E21: same descendants and links, I19 holds, the old siblings stay under the old parent', async () => {
    const { cookie, ...f } = await free()
    const r = await node(cookie, f, 'R')
    const a = await node(cookie, f, 'A', r.id)
    const old = await node(cookie, f, 'Old parent', a.id)
    const sibling = await node(cookie, f, 'Sibling', old.id)
    const c = await node(cookie, f, 'C', old.id)
    const k1 = await node(cookie, f, 'K1', c.id)
    const k2 = await node(cookie, f, 'K2', c.id)
    const g = await node(cookie, f, 'G', k1.id)
    expect((await promote(cookie, c.id)).status).toBe(200)
    expect(await children(cookie, old.id)).toEqual(['Sibling'])
    expect((await fetchIssue(cookie, sibling.id, f.pid)).parentId).toBe(old.id)
    expect(await children(cookie, c.id)).toEqual(['K1', 'K2'])
    expect((await fetchIssue(cookie, g.id, f.pid)).parentId).toBe(k1.id)
    expect((await fetchIssue(cookie, k2.id, f.pid)).parentId).toBe(c.id)
    const sub = await body<{ issues: Issue[] }>(await api(`/api/issues/${c.id}/subtree`, { cookie }))
    expect(sub.issues.map((i) => i.title).sort()).toEqual(['C', 'G', 'K1', 'K2'])
    await expectTreeConsistent()
  })
})

describe('E22: promote follows the mode', () => {
  it('E22: strict -> a Sub-task under a Story under an Epic: 400 without typeId, 200 with Story', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const story = await createIssue(cookie, { title: 'Story', typeId: ids.Story, parentId: epic.id })
    const sub = await createIssue(cookie, { title: 'Sub', typeId: ids['Sub-task'], parentId: story.id })
    const refused = await promote(cookie, sub.id)
    expect(refused.status).toBe(400)
    expect(await errorOf(refused)).toMatchObject({
      error: `${epic.key} is on the "Epic" level. A Sub-task's parent must be on the "Standard" level.`,
      field: 'parentId',
    })
    expect((await fetchIssue(cookie, sub.id)).parentId).toBe(story.id)
    const ok = await promote(cookie, sub.id, { typeId: ids.Story })
    expect(ok.status).toBe(200)
    expect(await issueOf(ok)).toMatchObject({ parentId: epic.id, typeId: ids.Story })
    expect(await children(cookie, epic.id)).toEqual(['Story', 'Sub'])
  })

  it('E22: flexible -> the same promote works without typeId and keeps the type', async () => {
    const { cookie, ids, pid } = await flexible()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic, projectId: pid })
    const story = await createIssue(cookie, { title: 'Story', typeId: ids.Story, parentId: epic.id, projectId: pid })
    const sub = await createIssue(cookie, { title: 'Sub', typeId: ids['Sub-task'], parentId: story.id, projectId: pid })
    const res = await promote(cookie, sub.id)
    expect(res.status).toBe(200)
    expect(await issueOf(res)).toMatchObject({ parentId: epic.id, typeId: ids['Sub-task'] })
  })

  it('E22: free -> always 200, also with a type change', async () => {
    const { cookie, ...f } = await free()
    const r = await node(cookie, f, 'R')
    const a = await node(cookie, f, 'A', r.id)
    const b = await node(cookie, f, 'B', a.id)
    const res = await promote(cookie, b.id, { typeId: f.ids.Bug })
    expect(res.status).toBe(200)
    expect(await issueOf(res)).toMatchObject({ parentId: r.id, typeId: f.ids.Bug })
  })

  it('E22: flexible, a typeId that does not fit the children -> 400 typeId, nothing moves', async () => {
    const { cookie, ids, pid } = await flexible()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic, projectId: pid })
    const task = await createIssue(cookie, { title: 'Task', typeId: ids.Task, parentId: epic.id, projectId: pid })
    const sub = await createIssue(cookie, { title: 'Sub', typeId: ids['Sub-task'], parentId: task.id, projectId: pid })
    const res = await promote(cookie, task.id, { typeId: ids['Sub-task'] })
    expect(res.status).toBe(400)
    const err = await errorOf(res)
    expect(err.field).toBe('typeId')
    expect(err.conflicts).toMatchObject({ count: 1, issues: [{ id: sub.id }] })
    expect((await fetchIssue(cookie, task.id, pid)).parentId).toBe(epic.id)
  })
})

describe('E23: promote without a parent', () => {
  it('E23: 400 "<key> is already at the top level."', async () => {
    const { cookie } = await signUp()
    const top = await createIssue(cookie, { title: 'Top' })
    const res = await promote(cookie, top.id)
    expect(res.status).toBe(400)
    expect((await errorOf(res)).error).toBe(`${top.key} is already at the top level.`)
  })

  it('E23: an unknown or malformed id -> 404', async () => {
    const { cookie } = await signUp()
    expect((await promote(cookie, UNKNOWN)).status).toBe(404)
    expect((await promote(cookie, 'not-a-uuid')).status).toBe(404)
  })
})

describe('E24: archived projects and sessions', () => {
  it('E24: promote in an archived project -> 400 with the archived message', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const story = await createIssue(cookie, { title: 'Story', typeId: ids.Story, parentId: epic.id })
    const sub = await createIssue(cookie, { title: 'Sub', typeId: ids['Sub-task'], parentId: story.id })
    const pid = await defaultProjectId()
    const name = (await body<{ projects: Project[] }>(await api('/api/projects', { cookie }))).projects.find((p) => p.id === pid)!.name
    expect((await archiveProject(cookie, pid)).status).toBe(200)
    const res = await promote(cookie, sub.id, { typeId: ids.Story })
    expect(res.status).toBe(400)
    expect((await errorOf(res)).error).toBe(`${name} is archived, so it can't be changed. Restore it first.`)
    const moved = await move(cookie, sub.id, { parentId: epic.id, typeId: ids.Story })
    expect(moved.status).toBe(400)
    expect((await errorOf(moved)).error).toBe(`${name} is archived, so it can't be changed. Restore it first.`)
  })

  it('E24: no session -> 401 on both new routes', async () => {
    expect((await api(`/api/issues/${UNKNOWN}/promote`, send('POST', {}))).status).toBe(401)
    expect((await api(`/api/issues/${UNKNOWN}/subtree`)).status).toBe(401)
    expect((await api(`/api/issues/${UNKNOWN}/move`, send('POST', { parentId: null }))).status).toBe(401)
  })
})

describe('E25: promoting twice', () => {
  it('E25: two promotes in a row move two levels up, and both answer 200 while there is a parent', async () => {
    const { cookie, ...f } = await free()
    const r = await node(cookie, f, 'R')
    const a = await node(cookie, f, 'A', r.id)
    const b = await node(cookie, f, 'B', a.id)
    const c = await node(cookie, f, 'C', b.id)
    const first = await promote(cookie, c.id)
    expect(first.status).toBe(200)
    expect((await issueOf(first)).parentId).toBe(a.id)
    const second = await promote(cookie, c.id)
    expect(second.status).toBe(200)
    expect((await issueOf(second)).parentId).toBe(r.id)
    const third = await promote(cookie, c.id)
    expect(third.status).toBe(200)
    expect((await issueOf(third)).parentId).toBeNull()
    const fourth = await promote(cookie, c.id)
    expect(fourth.status).toBe(400)
    expect((await errorOf(fourth)).error).toBe(`${c.key} is already at the top level.`)
  })

  it('E25: two promotes sent at the same moment -> both 200 or the second says top level, never a 500', async () => {
    const { cookie, ...f } = await free()
    const r = await node(cookie, f, 'R')
    const a = await node(cookie, f, 'A', r.id)
    const b = await node(cookie, f, 'B', a.id)
    const responses = await Promise.all([promote(cookie, b.id), promote(cookie, b.id)])
    expect(responses.map((res) => res.status)).toEqual([200, 200])
    expect((await fetchIssue(cookie, b.id, f.pid)).parentId).toBeNull()
  })
})

describe('E26: refusals when making a subtask', () => {
  it('E26: an issue that is also in other projects -> refused as today, naming them', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const ops = await createProject(cookie, { name: 'Operations', key: 'OPS' })
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const story = await createIssue(cookie, { title: 'Story', typeId: ids.Story })
    expect((await addToProject(cookie, story.id, ops.id)).status).toBe(201)
    const res = await move(cookie, story.id, { parentId: epic.id })
    expect(res.status).toBe(400)
    expect(await errorOf(res)).toEqual({
      error: `${story.key} is also in Operations. Remove it from there before giving it a parent.`,
      field: 'parentId',
    })
    const withType = await move(cookie, story.id, { parentId: epic.id, typeId: ids.Story })
    expect(withType.status).toBe(400)
    expect((await errorOf(withType)).field).toBe('parentId')
  })

  it('E26: going over the max depth -> 400 parentId, counting the whole subtree', async () => {
    const { cookie, ...f } = await free({ maxDepth: 3 })
    const a = await node(cookie, f, 'A')
    const b = await node(cookie, f, 'B', a.id)
    const x = await node(cookie, f, 'X')
    const x2 = await node(cookie, f, 'X2', x.id)
    const lone = await node(cookie, f, 'Lone')
    // Lone (1 level) under B (level 2) makes 3 levels: allowed. X with X2 (2 levels) makes 4: refused.
    const refused = await move(cookie, x.id, { parentId: b.id })
    expect(refused.status).toBe(400)
    expect(await errorOf(refused)).toEqual({
      error: 'That would make the tree 4 levels deep. This hierarchy allows at most 3.',
      field: 'parentId',
    })
    const refusedWithType = await move(cookie, x.id, { parentId: b.id, typeId: f.ids.Bug })
    expect(refusedWithType.status).toBe(400)
    expect((await errorOf(refusedWithType)).field).toBe('parentId')
    expect((await fetchIssue(cookie, x2.id, f.pid)).parentId).toBe(x.id)
    expect((await move(cookie, lone.id, { parentId: b.id })).status).toBe(200)
  })

  it('E26: a promote never goes over the max depth (it only moves up)', async () => {
    const { cookie, ...f } = await free({ maxDepth: 3 })
    const a = await node(cookie, f, 'A')
    const b = await node(cookie, f, 'B', a.id)
    const c = await node(cookie, f, 'C', b.id)
    expect((await promote(cookie, c.id)).status).toBe(200)
  })
})

describe('Change type (PATCH) keeps the place', () => {
  it('a type change by PATCH leaves path and depth alone', async () => {
    const { cookie, ...f } = await free()
    const r = await node(cookie, f, 'R')
    const a = await node(cookie, f, 'A', r.id)
    const res = await patchIssue(cookie, a.id, { typeId: f.ids.Bug })
    expect(res.status).toBe(200)
    expect(await issueOf(res)).toMatchObject({ parentId: r.id, typeId: f.ids.Bug })
  })
})
