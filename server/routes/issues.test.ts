import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { Issue } from '../../shared/issue.ts'
import { api, body, closeDatabase, defaultProjectId, defaultTypeIds, defaultStatusIds, resetDatabase, signUp } from '../test/helpers.ts'
import { createIssue, getHierarchy, hierarchyPath, listIssues, send, type ErrBody } from '../test/tree-helpers.ts'

let statusIds: Awaited<ReturnType<typeof defaultStatusIds>>
beforeEach(async () => {
  await resetDatabase()
  statusIds = await defaultStatusIds()
})
afterAll(closeDatabase)

const json = (body: unknown) => ({ method: 'POST', body: JSON.stringify(body) })

describe('/api/issues', () => {
  it('rejects requests without a session', async () => {
    const res = await api('/api/issues')
    expect(res.status).toBe(401)
  })

  it('creates an issue and lists it', async () => {
    const { cookie } = await signUp()

    const created = await api('/api/issues', { ...json({ projectId: await defaultProjectId(), title: '  Fix login  ' }), cookie })
    expect(created.status).toBe(201)
    const { issue } = await body<{ issue: Issue }>(created)
    expect(issue).toMatchObject({ number: 1, title: 'Fix login', statusId: statusIds.todo, description: null })

    const list = await api(`/api/issues?projectId=${await defaultProjectId()}`, { cookie })
    expect((await body<{ issues: Issue[] }>(list)).issues).toHaveLength(1)
  })

  it('rejects an empty title', async () => {
    const { cookie } = await signUp()
    const res = await api('/api/issues', { ...json({ projectId: await defaultProjectId(), title: '   ' }), cookie })
    expect(res.status).toBe(400)
    expect((await body<{ error: string }>(res)).error).toBe('Title is required')
  })

  it('moves an issue to another status', async () => {
    const { cookie } = await signUp()
    const { issue } = await body<{ issue: Issue }>(await api('/api/issues', { ...json({ projectId: await defaultProjectId(), title: 'Ship it' }), cookie }))

    const res = await api(`/api/issues/${issue.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ statusId: statusIds.done }),
      cookie,
    })
    expect(res.status).toBe(200)
    expect((await body<{ issue: Issue }>(res)).issue.statusId).toBe(statusIds.done)
  })

  it('returns 404 for an id that is not a UUID', async () => {
    const { cookie } = await signUp()
    const res = await api('/api/issues/not-a-uuid', { method: 'PATCH', body: '{"status":"done"}', cookie })
    expect(res.status).toBe(404)
  })
})

type IssueRes = { issue: Issue }

describe('E1: new issue routes need a session', () => {
  const id = '00000000-0000-4000-8000-000000000000'
  for (const [method, path] of [
    ['POST', `/api/issues/${id}/move`],
    ['GET', `/api/issues/${id}/children`],
    ['GET', `/api/issues/${id}/ancestors`],
  ]) {
    it(`E1: ${method} ${path} returns 401`, async () => {
      const res = await api(path, { method, body: method === 'POST' ? '{}' : undefined })
      expect(res.status).toBe(401)
      expect(await body<ErrBody>(res)).toEqual({ error: 'Unauthorized' })
    })
  }
})

describe('E18-E19: create defaults', () => {
  it('E18: no typeId or parentId -> Task, no parent, null rollup, rank above all others', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const first = await createIssue(cookie, { title: 'First' })
    const second = await createIssue(cookie, { title: 'Second' })
    expect(first).toMatchObject({ typeId: ids.Task, parentId: null, rollup: null })
    expect(second.rank > first.rank).toBe(true)
  })

  it('E19: only parentId = an Epic -> Story (first type on the level below)', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const child = await createIssue(cookie, { title: 'Child', parentId: epic.id })
    expect(child.typeId).toBe(ids.Story)
    expect(child.parentId).toBe(epic.id)
  })

  it('E19: parent on the bottom level -> 400 bottom-level message', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const story = await createIssue(cookie, { title: 'Story', parentId: epic.id })
    const sub = await createIssue(cookie, { title: 'Sub', parentId: story.id })
    const res = await api('/api/issues', { ...send('POST', { projectId: await defaultProjectId(), title: 'Too deep', parentId: sub.id }), cookie })
    expect(res.status).toBe(400)
    expect(await body<ErrBody>(res)).toEqual({
      error: `BRK-${sub.number} is on the bottom level, so it can't have child issues.`,
      field: 'parentId',
    })
  })

  it('E19: level below is empty -> 400 no issue types yet', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    expect((await api(`${await hierarchyPath()}/types/${ids['Sub-task']}`, { ...send('DELETE'), cookie })).status).toBe(200)
    expect((await getHierarchy(cookie)).levels[2].types).toHaveLength(0)
    const story = await createIssue(cookie, { title: 'Story', typeId: ids.Story })
    const res = await api('/api/issues', { ...send('POST', { projectId: await defaultProjectId(), title: 'Child', parentId: story.id }), cookie })
    expect(res.status).toBe(400)
    expect(await body<ErrBody>(res)).toEqual({ error: 'The "Sub-task" level has no issue types yet.', field: 'typeId' })
  })
})

describe('E20: id validation on create', () => {
  it('E20: malformed and unknown typeId / parentId', async () => {
    const { cookie } = await signUp()
    const unknown = '11111111-1111-4111-8111-111111111111'
    const cases: [object, string, string][] = [
      [{ typeId: 'nope' }, 'Invalid issue type id', 'typeId'],
      [{ typeId: unknown }, 'Issue type not found', 'typeId'],
      [{ parentId: 'nope' }, 'Invalid parent id', 'parentId'],
      [{ parentId: unknown }, 'Parent issue not found', 'parentId'],
    ]
    for (const [extra, error, field] of cases) {
      const res = await api('/api/issues', { ...send('POST', { projectId: await defaultProjectId(), title: 'X', ...extra }), cookie })
      expect(res.status).toBe(400)
      expect(await body<ErrBody>(res)).toEqual({ error, field })
    }
    expect(await listIssues(cookie)).toHaveLength(0)
  })
})

describe('E21: depth rules on create', () => {
  it('E21: an Epic with a parent -> top-level message', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const res = await api('/api/issues', { ...send('POST', { projectId: await defaultProjectId(), title: 'E2', typeId: ids.Epic, parentId: epic.id }), cookie })
    expect(res.status).toBe(400)
    expect(await body<ErrBody>(res)).toEqual({
      error: `Epic issues are on the top level ("Epic"), so they can't have a parent.`,
      field: 'parentId',
    })
  })

  it('E21: a Story under a Story and a Sub-task under an Epic -> wrong-level message', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const story = await createIssue(cookie, { title: 'Story', parentId: epic.id })
    const a = await api('/api/issues', { ...send('POST', { projectId: await defaultProjectId(), title: 'x', typeId: ids.Story, parentId: story.id }), cookie })
    expect(a.status).toBe(400)
    expect(await body<ErrBody>(a)).toEqual({
      error: `BRK-${story.number} is on the "Standard" level. A Story's parent must be on the "Epic" level.`,
      field: 'parentId',
    })
    const b = await api('/api/issues', {
      ...send('POST', { projectId: await defaultProjectId(), title: 'y', typeId: ids['Sub-task'], parentId: epic.id }),
      cookie,
    })
    expect(b.status).toBe(400)
    expect((await body<ErrBody>(b)).error).toBe(
      `BRK-${epic.number} is on the "Epic" level. A Sub-task's parent must be on the "Standard" level.`,
    )
  })

  it('E21: a Story under an Epic -> 201', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const res = await api('/api/issues', { ...send('POST', { projectId: await defaultProjectId(), title: 'S', typeId: ids.Story, parentId: epic.id }), cookie })
    expect(res.status).toBe(201)
    expect((await body<IssueRes>(res)).issue.parentId).toBe(epic.id)
  })
})

describe('E22-E26: PATCH tree rules', () => {
  async function tree(cookie: string) {
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const story = await createIssue(cookie, { title: 'Story', parentId: epic.id })
    const sub1 = await createIssue(cookie, { title: 'Sub1', parentId: story.id })
    const sub2 = await createIssue(cookie, { title: 'Sub2', parentId: story.id })
    return { ids, epic, story, sub1, sub2 }
  }
  const patch = (cookie: string, id: string, payload: unknown) =>
    api(`/api/issues/${id}`, { ...send('PATCH', payload), cookie })

  it('E22: parent = self -> 400 cycle message', async () => {
    const { cookie } = await signUp()
    const { story } = await tree(cookie)
    const res = await patch(cookie, story.id, { parentId: story.id })
    expect(res.status).toBe(400)
    expect(await body<ErrBody>(res)).toEqual({
      error: `BRK-${story.number} can't be its own parent or sit under one of its own descendants.`,
      field: 'parentId',
    })
  })

  it('E22: an Epic under its own Sub-task grandchild -> cycle message, not the level message', async () => {
    const { cookie } = await signUp()
    const { epic, sub1 } = await tree(cookie)
    const res = await patch(cookie, epic.id, { parentId: sub1.id })
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).error).toBe(
      `BRK-${epic.number} can't be its own parent or sit under one of its own descendants.`,
    )
  })

  it('E23: parentId null detaches and keeps rank', async () => {
    const { cookie } = await signUp()
    const { story } = await tree(cookie)
    const res = await patch(cookie, story.id, { parentId: null })
    expect(res.status).toBe(200)
    const out = (await body<IssueRes>(res)).issue
    expect(out.parentId).toBeNull()
    expect(out.rank).toBe(story.rank)
  })

  it('E24: Story -> Bug (same level) is allowed with parent and children', async () => {
    const { cookie } = await signUp()
    const { story, ids } = await tree(cookie)
    const res = await patch(cookie, story.id, { typeId: ids.Bug })
    expect(res.status).toBe(200)
    expect((await body<IssueRes>(res)).issue.typeId).toBe(ids.Bug)
  })

  it('E25: Story -> Epic with an Epic parent and 2 Sub-task children -> 400 with 3 conflicts', async () => {
    const { cookie } = await signUp()
    const { story, epic, sub1, sub2, ids } = await tree(cookie)
    const res = await patch(cookie, story.id, { typeId: ids.Epic })
    expect(res.status).toBe(400)
    const b = await body<ErrBody>(res)
    expect(b.field).toBe('typeId')
    expect(b.error).toBe(
      `Can't change BRK-${story.number} to Epic: its parent BRK-${epic.number} would no longer be one level up; 2 child issues would no longer be one level down (BRK-${sub1.number}, BRK-${sub2.number}). Remove those links first.`,
    )
    expect(b.conflicts?.count).toBe(3)
    expect(b.conflicts?.issues).toHaveLength(3)
    const unchanged = (await listIssues(cookie)).find((i) => i.id === story.id)!
    expect(unchanged.typeId).toBe(ids.Story)
    expect(unchanged.parentId).toBe(epic.id)
  })

  it('E25: a lone Task -> Epic -> 200', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const t = await createIssue(cookie, { title: 'Lone' })
    const res = await patch(cookie, t.id, { typeId: ids.Epic })
    expect(res.status).toBe(200)
  })

  it('E25: more than 5 broken children -> "and M more"', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const story = await createIssue(cookie, { title: 'Story', typeId: ids.Story })
    for (let i = 0; i < 7; i++) await createIssue(cookie, { title: `c${i}`, parentId: story.id })
    const res = await patch(cookie, story.id, { typeId: ids.Epic })
    expect(res.status).toBe(400)
    const b = await body<ErrBody>(res)
    expect(b.error).toContain('7 child issues would no longer be one level down')
    expect(b.error).toContain(', and 2 more)')
    expect(b.conflicts?.count).toBe(7)
  })

  it('E26: Task -> Sub-task with parentId Story -> 200', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const story = await createIssue(cookie, { title: 'Story', typeId: ids.Story })
    const task = await createIssue(cookie, { title: 'Task' })
    const res = await patch(cookie, task.id, { typeId: ids['Sub-task'], parentId: story.id })
    expect(res.status).toBe(200)
    expect((await body<IssueRes>(res)).issue).toMatchObject({ typeId: ids['Sub-task'], parentId: story.id })
  })
})

describe('E27-E29', () => {
  it('E27: status-only PATCH works as before', async () => {
    const { cookie } = await signUp()
    const t = await createIssue(cookie, { title: 'T' })
    const res = await api(`/api/issues/${t.id}`, { ...send('PATCH', { statusId: statusIds.done }), cookie })
    expect(res.status).toBe(200)
    expect((await body<IssueRes>(res)).issue).toMatchObject({ statusId: statusIds.done, rank: t.rank })
  })

  it('E28: unknown issue -> 404 (plain and with tree fields); unknown parentId -> 400', async () => {
    const { cookie } = await signUp()
    const unknown = '11111111-1111-4111-8111-111111111111'
    expect((await api(`/api/issues/${unknown}`, { ...send('PATCH', { statusId: statusIds.done }), cookie })).status).toBe(404)
    expect((await api(`/api/issues/${unknown}`, { ...send('PATCH', { parentId: null }), cookie })).status).toBe(404)
    const t = await createIssue(cookie, { title: 'T' })
    const res = await api(`/api/issues/${t.id}`, { ...send('PATCH', { parentId: unknown }), cookie })
    expect(res.status).toBe(400)
    expect(await body<ErrBody>(res)).toEqual({ error: 'Parent issue not found', field: 'parentId' })
    const bad = await api(`/api/issues/${t.id}`, { ...send('PATCH', { typeId: unknown }), cookie })
    expect(bad.status).toBe(400)
    expect((await body<ErrBody>(bad)).error).toBe('Issue type not found')
  })

  it('E29: title of 200 characters works, 201 -> 400', async () => {
    const { cookie } = await signUp()
    expect((await api('/api/issues', { ...send('POST', { projectId: await defaultProjectId(), title: 'a'.repeat(200) }), cookie })).status).toBe(201)
    const res = await api('/api/issues', { ...send('POST', { projectId: await defaultProjectId(), title: 'a'.repeat(201) }), cookie })
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).field).toBe('title')
  })
})
