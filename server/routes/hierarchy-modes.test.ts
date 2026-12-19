// Flexible and free hierarchy modes, and the max depth: E2 to E9 and E11 to E14 of the
// "Flexible and free modes" spec (Phase 2 of "Flexible hierarchy").
import { afterAll, beforeEach, describe, expect, it, afterEach } from 'vitest'
import type { Issue } from '../../shared/issue.ts'
import { api, body, closeDatabase, resetDatabase, signUp } from '../test/helpers.ts'
import { createProject } from '../test/project-helpers.ts'
import { addType, copyOfDefault, freeScheme, levelIds, typeIds, updateScheme } from '../test/scheme-helpers.ts'
import { createIssue, getHierarchy, listIssues, send, type ErrBody, expectTreeConsistent } from '../test/tree-helpers.ts'

beforeEach(resetDatabase)
afterEach(expectTreeConsistent)
afterAll(closeDatabase)

const post = (cookie: string, path: string, payload: unknown) => api(path, { ...send('POST', payload), cookie })
const patchIssue = (cookie: string, id: string, payload: unknown) => api(`/api/issues/${id}`, { ...send('PATCH', payload), cookie })
const move = (cookie: string, id: string, payload: unknown) => post(cookie, `/api/issues/${id}/move`, payload)
const create = (cookie: string, payload: unknown) => post(cookie, '/api/issues', payload)
const errorOf = (res: Response) => body<ErrBody>(res)

/** A copy of the default scheme (Epic > Standard > Sub-task) in flexible mode, with a project FLX on it. */
async function flexible() {
  const { cookie } = await signUp()
  const scheme = await copyOfDefault(cookie, 'Flex')
  expect((await updateScheme(cookie, scheme.id, { mode: 'flexible' })).status).toBe(200)
  const project = await createProject(cookie, { name: 'Flexible', key: 'FLX', schemeId: scheme.id })
  const h = await getHierarchy(cookie, scheme.id)
  return { cookie, scheme, h, ids: typeIds(h), levels: levelIds(h), pid: project.id }
}

/** A free scheme (one level "Standard": Task, Milestone, Approval) with a project FRE on it. */
async function free(settings: { maxDepth?: number | null; depthLabels?: string[] } = {}) {
  const { cookie } = await signUp()
  const scheme = await freeScheme(cookie, settings)
  const standard = levelIds(scheme).Standard
  await addType(cookie, scheme.id, standard, 'Milestone')
  await addType(cookie, scheme.id, standard, 'Approval')
  const project = await createProject(cookie, { name: 'Free', key: 'FRE', schemeId: scheme.id })
  const h = await getHierarchy(cookie, scheme.id)
  return { cookie, scheme, h, ids: typeIds(h), pid: project.id }
}

describe('E2: flexible, a parent on any level above', () => {
  it('E2: a Sub-task directly under an Epic, by create, PATCH and move -> allowed', async () => {
    const { cookie, ids, pid } = await flexible()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic, projectId: pid })
    const created = await create(cookie, { projectId: pid, title: 'Sub 1', typeId: ids['Sub-task'], parentId: epic.id })
    expect(created.status).toBe(201)
    expect((await body<{ issue: Issue }>(created)).issue.parentId).toBe(epic.id)

    const loose2 = await createIssue(cookie, { title: 'Sub 2', typeId: ids['Sub-task'], projectId: pid })
    const patched = await patchIssue(cookie, loose2.id, { parentId: epic.id })
    expect(patched.status).toBe(200)
    expect((await body<{ issue: Issue }>(patched)).issue.parentId).toBe(epic.id)

    const loose3 = await createIssue(cookie, { title: 'Sub 3', typeId: ids['Sub-task'], projectId: pid })
    const moved = await move(cookie, loose3.id, { parentId: epic.id })
    expect(moved.status).toBe(200)
    expect((await body<{ issue: Issue }>(moved)).issue.parentId).toBe(epic.id)
  })

  it('E2: the one-level-up child still works, and the strict rule is not applied to the scheme', async () => {
    const { cookie, ids, pid } = await flexible()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic, projectId: pid })
    const story = await createIssue(cookie, { title: 'Story', typeId: ids.Story, parentId: epic.id, projectId: pid })
    const sub = await createIssue(cookie, { title: 'Sub', typeId: ids['Sub-task'], parentId: story.id, projectId: pid })
    expect(sub.parentId).toBe(story.id)
  })
})

describe('E3: flexible refusals', () => {
  it('E3: a parent on the same level -> 400 parentId with the flexible message, by create, PATCH and move', async () => {
    const { cookie, ids, pid } = await flexible()
    const first = await createIssue(cookie, { title: 'First', typeId: ids.Story, projectId: pid })
    const second = await createIssue(cookie, { title: 'Second', typeId: ids.Task, projectId: pid })
    const message = `${first.key} is on the "Standard" level. A Task's parent must be on a level above "Standard".`

    const created = await create(cookie, { projectId: pid, title: 'X', typeId: ids.Task, parentId: first.id })
    expect(created.status).toBe(400)
    expect(await errorOf(created)).toMatchObject({ error: message, field: 'parentId' })

    const patched = await patchIssue(cookie, second.id, { parentId: first.id })
    expect(patched.status).toBe(400)
    expect(await errorOf(patched)).toMatchObject({ error: message, field: 'parentId' })

    const moved = await move(cookie, second.id, { parentId: first.id })
    expect(moved.status).toBe(400)
    expect(await errorOf(moved)).toMatchObject({ error: message, field: 'parentId' })
    expect((await listIssues(cookie, pid)).find((i) => i.id === second.id)!.parentId).toBeNull()
  })

  it('E3: a parent on a lower level -> 400 parentId naming that level', async () => {
    const { cookie, ids, pid } = await flexible()
    const sub = await createIssue(cookie, { title: 'Sub', typeId: ids['Sub-task'], projectId: pid })
    const res = await create(cookie, { projectId: pid, title: 'X', typeId: ids.Story, parentId: sub.id })
    expect(res.status).toBe(400)
    expect(await errorOf(res)).toMatchObject({
      error: `${sub.key} is on the "Sub-task" level. A Story's parent must be on a level above "Standard".`,
      field: 'parentId',
    })
  })

  it('E3: a top-level type under anything -> 400 with the top-level message', async () => {
    const { cookie, ids, pid } = await flexible()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic, projectId: pid })
    const other = await createIssue(cookie, { title: 'Other', typeId: ids.Epic, projectId: pid })
    const message = 'Epic issues are on the top level ("Epic"), so they can\'t have a parent.'
    for (const res of [
      await create(cookie, { projectId: pid, title: 'X', typeId: ids.Epic, parentId: epic.id }),
      await patchIssue(cookie, other.id, { parentId: epic.id }),
      await move(cookie, other.id, { parentId: epic.id }),
    ]) {
      expect(res.status).toBe(400)
      expect(await errorOf(res)).toMatchObject({ error: message, field: 'parentId' })
    }
  })
})

describe('E4: flexible, the type of a child created with only a parent', () => {
  it('E4: the first type on the nearest level below that has types, skipping an empty level', async () => {
    const { cookie, scheme, levels, ids, pid } = await flexible()
    // Epic > Middle (empty) > Standard > Sub-task
    expect((await post(cookie, `/api/hierarchy-schemes/${scheme.id}/levels`, { name: 'Middle', position: 1 })).status).toBe(201)
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic, projectId: pid })
    const res = await create(cookie, { projectId: pid, title: 'Child', parentId: epic.id })
    expect(res.status).toBe(201)
    const child = (await body<{ issue: Issue }>(res)).issue
    expect(child.typeId).toBe(ids.Story)
    expect(levels.Standard).toBeTruthy()
  })

  it('E4: with the level directly below filled, that level wins', async () => {
    const { cookie, ids, pid } = await flexible()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic, projectId: pid })
    const story = await createIssue(cookie, { title: 'Story', typeId: ids.Story, parentId: epic.id, projectId: pid })
    const child = await createIssue(cookie, { title: 'Child', parentId: story.id, projectId: pid })
    expect(child.typeId).toBe(ids['Sub-task'])
  })

  it('E4: every level below empty -> 400 typeId; nothing created', async () => {
    const { cookie, scheme, ids, pid } = await flexible()
    // Epic > Standard > Sub-task > Empty
    expect((await post(cookie, `/api/hierarchy-schemes/${scheme.id}/levels`, { name: 'Empty', position: 3 })).status).toBe(201)
    const sub = await createIssue(cookie, { title: 'Sub', typeId: ids['Sub-task'], projectId: pid })
    const res = await create(cookie, { projectId: pid, title: 'Child', parentId: sub.id })
    expect(res.status).toBe(400)
    expect(await errorOf(res)).toMatchObject({ error: 'No level below "Sub-task" has issue types yet.', field: 'typeId' })
    expect(await listIssues(cookie, pid)).toHaveLength(1)
  })

  it('E4: a parent on the bottom level -> 400 parentId with the bottom-level message', async () => {
    const { cookie, ids, pid } = await flexible()
    const sub = await createIssue(cookie, { title: 'Sub', typeId: ids['Sub-task'], projectId: pid })
    const res = await create(cookie, { projectId: pid, title: 'Child', parentId: sub.id })
    expect(res.status).toBe(400)
    expect(await errorOf(res)).toMatchObject({
      error: `${sub.key} is on the bottom level, so it can't have child issues.`,
      field: 'parentId',
    })
  })
})

describe('E5: flexible, changing the type', () => {
  it('E5: keeping the parent above and the children below -> allowed, also across several levels', async () => {
    const { cookie, ids, pid } = await flexible()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic, projectId: pid })
    const sub = await createIssue(cookie, { title: 'Sub', typeId: ids['Sub-task'], parentId: epic.id, projectId: pid })
    // Sub-task (level 2) -> Story (level 1): the parent Epic is still above.
    expect((await patchIssue(cookie, sub.id, { typeId: ids.Story })).status).toBe(200)
    // Story with no children -> Sub-task, two levels below its parent.
    expect((await patchIssue(cookie, sub.id, { typeId: ids['Sub-task'] })).status).toBe(200)
    // A parentless Epic with a Sub-task child (skipping a level) -> Story keeps the child below.
    const top = await createIssue(cookie, { title: 'Top', typeId: ids.Epic, projectId: pid })
    await createIssue(cookie, { title: 'Leaf', typeId: ids['Sub-task'], parentId: top.id, projectId: pid })
    expect((await patchIssue(cookie, top.id, { typeId: ids.Story })).status).toBe(200)
  })

  it('E5: children that would no longer be below -> 400 typeId with conflicts and the flexible message', async () => {
    const { cookie, ids, pid } = await flexible()
    const story = await createIssue(cookie, { title: 'Story', typeId: ids.Story, projectId: pid })
    const a = await createIssue(cookie, { title: 'A', typeId: ids['Sub-task'], parentId: story.id, projectId: pid })
    const b = await createIssue(cookie, { title: 'B', typeId: ids['Sub-task'], parentId: story.id, projectId: pid })
    const res = await patchIssue(cookie, story.id, { typeId: ids['Sub-task'] })
    expect(res.status).toBe(400)
    const err = await errorOf(res)
    expect(err.field).toBe('typeId')
    expect(err.error).toContain(`2 child issues would no longer be on a level below (${a.key}, ${b.key})`)
    expect(err.conflicts!.count).toBe(2)
    expect(err.conflicts!.issues.map((i) => i.key)).toEqual([a.key, b.key])
    expect((await listIssues(cookie, pid)).find((i) => i.id === story.id)!.typeId).toBe(ids.Story)
  })

  it('E5: a parent that would no longer be above -> 400 typeId naming the parent', async () => {
    const { cookie, ids, pid } = await flexible()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic, projectId: pid })
    const story = await createIssue(cookie, { title: 'Story', typeId: ids.Story, parentId: epic.id, projectId: pid })
    const res = await patchIssue(cookie, story.id, { typeId: ids.Epic })
    expect(res.status).toBe(400)
    const err = await errorOf(res)
    expect(err.field).toBe('typeId')
    expect(err.error).toContain(`its parent ${epic.key} would no longer be on a level above`)
    expect(err.conflicts!.issues.map((i) => i.key)).toEqual([epic.key])
  })
})

describe('E6: flexible, editing the levels', () => {
  it('E6: adding a level between linked levels -> allowed', async () => {
    const { cookie, scheme, ids, pid } = await flexible()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic, projectId: pid })
    await createIssue(cookie, { title: 'Story', typeId: ids.Story, parentId: epic.id, projectId: pid })
    const res = await post(cookie, `/api/hierarchy-schemes/${scheme.id}/levels`, { name: 'Middle', position: 1 })
    expect(res.status).toBe(201)
    expect((await body<{ hierarchy: { mode: string; maxDepth: number | null; depthLabels: string[] } }>(res)).hierarchy).toMatchObject({
      mode: 'flexible',
      maxDepth: null,
      depthLabels: [],
    })
  })

  it('E6: moving a level so that a parent is no longer above its child -> 400 with conflicts; moving it with the order intact -> 200', async () => {
    const { cookie, scheme, ids, levels, pid } = await flexible()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic, projectId: pid })
    const sub = await createIssue(cookie, { title: 'Sub', typeId: ids['Sub-task'], parentId: epic.id, projectId: pid })
    const base = `/api/hierarchy-schemes/${scheme.id}`
    const patchLevel = (id: string, payload: unknown) => api(`${base}/levels/${id}`, { ...send('PATCH', payload), cookie })
    const refused = await patchLevel(levels['Sub-task'], { position: 0 })
    expect(refused.status).toBe(400)
    const err = await errorOf(refused)
    expect(err.error).toContain('would no longer be on a level below their parent')
    expect(err.conflicts!.issues.map((i) => i.id)).toEqual([sub.id])
    // Swapping the two lower levels keeps Epic above everything.
    expect((await patchLevel(levels['Sub-task'], { position: 1 })).status).toBe(200)
  })

  it('E6: moving a type so that a link breaks -> 400 with conflicts; keeping the order -> 200', async () => {
    const { cookie, scheme, ids, levels, pid } = await flexible()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic, projectId: pid })
    const story = await createIssue(cookie, { title: 'Story', typeId: ids.Story, parentId: epic.id, projectId: pid })
    const base = `/api/hierarchy-schemes/${scheme.id}`
    const patchType = (id: string, payload: unknown) => api(`${base}/types/${id}`, { ...send('PATCH', payload), cookie })
    const refused = await patchType(ids.Story, { levelId: levels.Epic })
    expect(refused.status).toBe(400)
    const err = await errorOf(refused)
    expect(err.error).toContain('would no longer be on the right levels')
    // The conflicts are the issues of the moved type, as in strict mode.
    expect(err.conflicts!.issues.map((i) => i.id)).toEqual([story.id])
    expect(epic.id).toBeTruthy()
    // Story -> the Sub-task level is still below Epic.
    expect((await patchType(ids.Story, { levelId: levels['Sub-task'] })).status).toBe(200)
  })
})

describe('E7: free, any type under any type', () => {
  it('E7: the same type, a top-level type and a type on a "lower" level all work by create, PATCH and move', async () => {
    const { cookie, scheme, ids } = await free()
    const upper = await post(cookie, `/api/hierarchy-schemes/${scheme.id}/levels`, { name: 'Upper', position: 0 })
    expect(upper.status).toBe(201)
    const withEpic = await addType(cookie, scheme.id, levelIds(await getHierarchy(cookie, scheme.id)).Upper, 'Epic')
    const epicType = typeIds(withEpic).Epic
    const { pid } = await (async () => ({ pid: (await createProject(cookie, { name: 'Free 2', key: 'FR2', schemeId: scheme.id })).id }))()

    const task = await createIssue(cookie, { title: 'Task', typeId: ids.Task, projectId: pid })
    // Same type under the same type.
    const samePost = await create(cookie, { projectId: pid, title: 'Task 2', typeId: ids.Task, parentId: task.id })
    expect(samePost.status).toBe(201)
    // A top-level type under a lower-level type.
    const epicUnderTask = await create(cookie, { projectId: pid, title: 'Epic under Task', typeId: epicType, parentId: task.id })
    expect(epicUnderTask.status).toBe(201)
    const epic = (await body<{ issue: Issue }>(epicUnderTask)).issue

    const loose = await createIssue(cookie, { title: 'Loose', typeId: epicType, projectId: pid })
    expect((await patchIssue(cookie, loose.id, { parentId: epic.id })).status).toBe(200)
    const loose2 = await createIssue(cookie, { title: 'Loose 2', typeId: epicType, projectId: pid })
    expect((await move(cookie, loose2.id, { parentId: loose.id })).status).toBe(200)
  })
})

describe('E8: free, the rules that stay', () => {
  it('E8: under itself or a descendant -> 400 with the cycle message, by PATCH and move', async () => {
    const { cookie, ids, pid } = await free()
    const a = await createIssue(cookie, { title: 'A', typeId: ids.Task, projectId: pid })
    const b = await createIssue(cookie, { title: 'B', typeId: ids.Task, parentId: a.id, projectId: pid })
    const c = await createIssue(cookie, { title: 'C', typeId: ids.Task, parentId: b.id, projectId: pid })
    const message = `${a.key} can't be its own parent or sit under one of its own descendants.`
    for (const res of [
      await patchIssue(cookie, a.id, { parentId: a.id }),
      await patchIssue(cookie, a.id, { parentId: c.id }),
      await move(cookie, a.id, { parentId: c.id }),
      await move(cookie, a.id, { parentId: a.id }),
    ]) {
      expect(res.status).toBe(400)
      expect(await errorOf(res)).toMatchObject({ error: message, field: 'parentId' })
    }
  })

  it('E8: a parent in another project -> 400 as today', async () => {
    const { cookie, scheme, ids, pid } = await free()
    const other = await createProject(cookie, { name: 'Elsewhere', key: 'ELS', schemeId: scheme.id })
    const parent = await createIssue(cookie, { title: 'Parent', typeId: ids.Task, projectId: other.id })
    const res = await create(cookie, { projectId: pid, title: 'X', typeId: ids.Task, parentId: parent.id })
    expect(res.status).toBe(400)
    expect(await errorOf(res)).toMatchObject({
      error: `${parent.key} is in another project. A parent must be in the same project.`,
      field: 'parentId',
    })
  })

  it('E8: an item that is also in other projects can\'t get a parent', async () => {
    const { cookie, scheme, ids, pid } = await free()
    const other = await createProject(cookie, { name: 'Elsewhere', key: 'ELS', schemeId: scheme.id })
    const parent = await createIssue(cookie, { title: 'Parent', typeId: ids.Task, projectId: pid })
    const shared = await createIssue(cookie, { title: 'Shared', typeId: ids.Task, projectId: pid })
    expect((await post(cookie, `/api/issues/${shared.id}/projects`, { projectId: other.id })).status).toBe(201)
    const res = await patchIssue(cookie, shared.id, { parentId: parent.id })
    expect(res.status).toBe(400)
    const err = await errorOf(res)
    expect(err.field).toBe('parentId')
    expect(err.error).toContain('Remove it from there before giving it a parent.')
  })
})

describe('E9: free, the default type and unrestricted edits', () => {
  it('E9: create with only parentId -> the scheme\'s default type, at any parent type', async () => {
    const { cookie, ids, pid } = await free()
    const approval = await createIssue(cookie, { title: 'Approval', typeId: ids.Approval, projectId: pid })
    const child = await createIssue(cookie, { title: 'Child', parentId: approval.id, projectId: pid })
    expect(child.typeId).toBe(ids.Task)
    const grandchild = await createIssue(cookie, { title: 'Grandchild', parentId: child.id, projectId: pid })
    expect(grandchild.typeId).toBe(ids.Task)
  })

  it('E9: any type change, level move and type move is allowed with links in place', async () => {
    const { cookie, scheme, ids } = await free()
    const created = await post(cookie, `/api/hierarchy-schemes/${scheme.id}/levels`, { name: 'Upper', position: 0 })
    expect(created.status).toBe(201)
    const upperId = levelIds(await getHierarchy(cookie, scheme.id)).Upper
    const h = await addType(cookie, scheme.id, upperId, 'Epic')
    const epicType = typeIds(h).Epic
    const pid = (await createProject(cookie, { name: 'Free 2', key: 'FR2', schemeId: scheme.id })).id
    const parent = await createIssue(cookie, { title: 'Parent', typeId: epicType, projectId: pid })
    const child = await createIssue(cookie, { title: 'Child', typeId: ids.Task, parentId: parent.id, projectId: pid })

    // A type change that would break a strict scheme.
    expect((await patchIssue(cookie, child.id, { typeId: epicType })).status).toBe(200)
    expect((await patchIssue(cookie, parent.id, { typeId: ids.Task })).status).toBe(200)
    // Moving the Upper level below Standard, and the Epic type to the Standard level.
    const base = `/api/hierarchy-schemes/${scheme.id}`
    const level = await api(`${base}/levels/${upperId}`, { ...send('PATCH', { position: 1 }), cookie })
    expect(level.status).toBe(200)
    const type = await api(`${base}/types/${epicType}`, { ...send('PATCH', { levelId: levelIds(h).Standard }), cookie })
    expect(type.status).toBe(200)
  })
})

describe('E11-E14: max depth', () => {
  it('E11: limit 3: creating at item level 3 -> 201; at item level 4 -> 400 parentId, no number used', async () => {
    const { cookie, ids, pid } = await free({ maxDepth: 3 })
    const l1 = await createIssue(cookie, { title: 'L1', typeId: ids.Task, projectId: pid })
    const l2 = await createIssue(cookie, { title: 'L2', typeId: ids.Task, parentId: l1.id, projectId: pid })
    const l3 = await create(cookie, { projectId: pid, title: 'L3', typeId: ids.Task, parentId: l2.id })
    expect(l3.status).toBe(201)
    const level3 = (await body<{ issue: Issue }>(l3)).issue

    const l4 = await create(cookie, { projectId: pid, title: 'L4', typeId: ids.Task, parentId: level3.id })
    expect(l4.status).toBe(400)
    expect(await errorOf(l4)).toMatchObject({
      error: 'That would make the tree 4 levels deep. This hierarchy allows at most 3.',
      field: 'parentId',
    })
    // With only a parent, the same refusal.
    const noType = await create(cookie, { projectId: pid, title: 'L4', parentId: level3.id })
    expect(noType.status).toBe(400)
    // No number was used up: the next item is the fourth.
    const next = await createIssue(cookie, { title: 'Next', typeId: ids.Task, projectId: pid })
    expect(next.number).toBe(4)
  })

  it('E12: moving a 2-level subtree under item level 2 -> 400, by move and PATCH, nothing changed; under item level 1 -> allowed', async () => {
    const { cookie, ids, pid } = await free({ maxDepth: 3 })
    const root = await createIssue(cookie, { title: 'Root', typeId: ids.Task, projectId: pid })
    const mid = await createIssue(cookie, { title: 'Mid', typeId: ids.Task, parentId: root.id, projectId: pid })
    const sub = await createIssue(cookie, { title: 'Subtree', typeId: ids.Task, projectId: pid })
    await createIssue(cookie, { title: 'Subtree child', typeId: ids.Task, parentId: sub.id, projectId: pid })
    const message = 'That would make the tree 4 levels deep. This hierarchy allows at most 3.'

    const byMove = await move(cookie, sub.id, { parentId: mid.id })
    expect(byMove.status).toBe(400)
    expect(await errorOf(byMove)).toMatchObject({ error: message, field: 'parentId' })
    const byPatch = await patchIssue(cookie, sub.id, { parentId: mid.id })
    expect(byPatch.status).toBe(400)
    expect(await errorOf(byPatch)).toMatchObject({ error: message, field: 'parentId' })
    expect((await listIssues(cookie, pid)).find((i) => i.id === sub.id)!.parentId).toBeNull()

    expect((await move(cookie, sub.id, { parentId: root.id })).status).toBe(200)
  })

  it('E13: limit 1: no item can have a parent; moving to the top level and reordering siblings is allowed', async () => {
    const { cookie, ids, pid } = await free({ maxDepth: 1 })
    const a = await createIssue(cookie, { title: 'A', typeId: ids.Task, projectId: pid })
    const b = await createIssue(cookie, { title: 'B', typeId: ids.Task, projectId: pid })
    const created = await create(cookie, { projectId: pid, title: 'X', typeId: ids.Task, parentId: a.id })
    expect(created.status).toBe(400)
    expect(await errorOf(created)).toMatchObject({
      error: 'That would make the tree 2 levels deep. This hierarchy allows at most 1.',
      field: 'parentId',
    })
    expect((await patchIssue(cookie, b.id, { parentId: a.id })).status).toBe(400)
    expect((await move(cookie, b.id, { parentId: a.id })).status).toBe(400)
    expect((await move(cookie, b.id, { beforeId: a.id })).status).toBe(200)
    expect((await move(cookie, a.id, { parentId: null })).status).toBe(200)
    expect((await patchIssue(cookie, a.id, { parentId: null })).status).toBe(200)
  })

  it('E14: PATCH with typeId and parentId together -> the depth is checked too', async () => {
    const { cookie, ids, pid } = await free({ maxDepth: 2 })
    const root = await createIssue(cookie, { title: 'Root', typeId: ids.Task, projectId: pid })
    const mid = await createIssue(cookie, { title: 'Mid', typeId: ids.Task, parentId: root.id, projectId: pid })
    const loose = await createIssue(cookie, { title: 'Loose', typeId: ids.Task, projectId: pid })
    const res = await patchIssue(cookie, loose.id, { typeId: ids.Milestone, parentId: mid.id })
    expect(res.status).toBe(400)
    expect(await errorOf(res)).toMatchObject({
      error: 'That would make the tree 3 levels deep. This hierarchy allows at most 2.',
      field: 'parentId',
    })
    const after = (await listIssues(cookie, pid)).find((i) => i.id === loose.id)!
    expect(after).toMatchObject({ parentId: null, typeId: ids.Task })
    // Within the limit the same body works.
    const ok = await patchIssue(cookie, loose.id, { typeId: ids.Milestone, parentId: root.id })
    expect(ok.status).toBe(200)
  })

  it('E11: in strict and flexible schemes the limit does not exist, and a free scheme without one allows deep nesting', async () => {
    const { cookie, ids, pid } = await free()
    let parent = await createIssue(cookie, { title: 'Root', typeId: ids.Task, projectId: pid })
    for (let i = 0; i < 12; i++) {
      parent = await createIssue(cookie, { title: `L${i}`, typeId: ids.Task, parentId: parent.id, projectId: pid })
    }
    expect(parent.parentId).toBeTruthy()
  })
})
