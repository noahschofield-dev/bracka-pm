import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { Issue } from '../../shared/issue.ts'
import { api, body, closeDatabase, defaultProjectId, defaultTypeIds, defaultStatusIds, resetDatabase, signUp } from '../test/helpers.ts'
import { archiveProject, byKey, createProject, issueByKey, patchProject } from '../test/project-helpers.ts'
import { createIssue, hierarchyPath, listIssues, send, type ErrBody } from '../test/tree-helpers.ts'

let statusIds: Awaited<ReturnType<typeof defaultStatusIds>>
beforeEach(async () => {
  await resetDatabase()
  statusIds = await defaultStatusIds()
})
afterAll(closeDatabase)

const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000'
const post = (cookie: string, payload: unknown) => api('/api/issues', { ...send('POST', payload), cookie })
const ARCHIVED_OPS = "Operations is archived, so it can't be changed. Restore it first."

async function ops(cookie: string) {
  return createProject(cookie, { name: 'Operations', key: 'OPS' })
}

describe('E5: the new issue routes need a session', () => {
  const calls: [string, string][] = [
    ['GET', '/api/issues/by-key/BRK-1'],
    ['POST', `/api/issues/${UNKNOWN_ID}/move-to-project`],
    ['GET', `/api/issues?projectId=${UNKNOWN_ID}`],
    ['POST', '/api/issues'],
  ]
  for (const [method, path] of calls) {
    it(`E5: ${method} ${path} returns 401`, async () => {
      const res = await api(path, { method, body: method === 'GET' ? undefined : '{}' })
      expect(res.status).toBe(401)
    })
  }
})

describe('issues carry projectId and key', () => {
  it('a created issue has projectId and key, and the list returns them', async () => {
    const { cookie } = await signUp()
    const projectId = await defaultProjectId()
    const issue = await createIssue(cookie, { title: 'One' })
    expect(issue).toMatchObject({ projectId, number: 1, key: 'BRK-1' })
    expect((await listIssues(cookie))[0]).toMatchObject({ projectId, key: 'BRK-1' })
  })

  it('PATCH does not accept projectId: on its own it is "Nothing to update"', async () => {
    const { cookie } = await signUp()
    const other = await ops(cookie)
    const issue = await createIssue(cookie, { title: 'One' })
    const res = await api(`/api/issues/${issue.id}`, { ...send('PATCH', { projectId: other.id }), cookie })
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).error).toBe('Nothing to update')
    expect((await listIssues(cookie))[0].projectId).toBe(issue.projectId)
  })
})

describe('E16: numbering is per project', () => {
  it('E16: the first issue in a new project is OPS-1 while BRK continues its own count', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const a = await createIssue(cookie, { title: 'A' })
    const b = await createIssue(cookie, { title: 'B', projectId: o.id })
    const c = await createIssue(cookie, { title: 'C' })
    const d = await createIssue(cookie, { title: 'D', projectId: o.id })
    expect([a.key, c.key]).toEqual(['BRK-1', 'BRK-2'])
    expect([b.key, d.key]).toEqual(['OPS-1', 'OPS-2'])
  })
})

describe('E17: numbers under concurrent creates', () => {
  it('E17: 20 concurrent creates in one project -> numbers 1..20, no duplicates', async () => {
    const { cookie } = await signUp()
    const projectId = await defaultProjectId()
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) => post(cookie, { projectId, title: `Issue ${i}` })),
    )
    expect(results.map((r) => r.status)).toEqual(Array(20).fill(201))
    const issues = await Promise.all(results.map(async (r) => (await body<{ issue: Issue }>(r)).issue))
    expect(issues.map((i) => i.number).sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1))
  })

  it('E17: 10 concurrent creates in each of two projects -> contiguous per project', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const brk = await defaultProjectId()
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) => post(cookie, { projectId: i % 2 === 0 ? brk : o.id, title: `Issue ${i}` })),
    )
    expect(results.map((r) => r.status)).toEqual(Array(20).fill(201))
    const issues = await Promise.all(results.map(async (r) => (await body<{ issue: Issue }>(r)).issue))
    for (const id of [brk, o.id]) {
      expect(issues.filter((i) => i.projectId === id).map((i) => i.number).sort((a, b) => a - b)).toEqual(
        Array.from({ length: 10 }, (_, i) => i + 1),
      )
    }
  })

  it('E17: concurrent creates and a key rename never give a 500', async () => {
    const { cookie } = await signUp()
    const projectId = await defaultProjectId()
    const results = await Promise.all([
      ...Array.from({ length: 5 }, (_, i) => post(cookie, { projectId, title: `Issue ${i}` })),
      patchProject(cookie, projectId, { key: 'NEW' }),
    ])
    expect(results.map((r) => r.status)).toEqual(Array(6).fill(expect.any(Number)))
    expect(results.every((r) => r.status < 500)).toBe(true)
  })
})

describe('E18: failed creates use up no number', () => {
  it('E18: validation and rule failures do not consume a number', async () => {
    const { cookie } = await signUp()
    const projectId = await defaultProjectId()
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    expect(epic.number).toBe(1)

    expect((await post(cookie, { projectId, title: '   ' })).status).toBe(400)
    // A Story under a Sub-task level parent is refused by the hierarchy rules.
    expect((await post(cookie, { projectId, title: 'Bad', typeId: ids['Sub-task'], parentId: epic.id })).status).toBe(400)
    expect((await post(cookie, { projectId, title: 'X', assigneeId: 'no-such-user' })).status).toBe(400)

    const next = await createIssue(cookie, { title: 'Next' })
    expect(next.number).toBe(2)
  })
})

describe('E20 and E21: by-key', () => {
  it('E20: after BRK -> NEW, issues show NEW-12 and BRK-12, new-12 and NEW-12 find the same issue', async () => {
    const { cookie } = await signUp()
    const projectId = await defaultProjectId()
    let issue = await createIssue(cookie, { title: 'Twelve' })
    for (let i = 2; i <= 12; i++) issue = await createIssue(cookie, { title: `Issue ${i}` })
    expect(issue.key).toBe('BRK-12')
    expect((await patchProject(cookie, projectId, { key: 'NEW' })).status).toBe(200)

    expect((await listIssues(cookie, projectId)).find((i) => i.id === issue.id)?.key).toBe('NEW-12')
    for (const text of ['BRK-12', 'new-12', 'NEW-12', ' brk-12 ']) {
      const found = await issueByKey(cookie, text)
      expect(found.id).toBe(issue.id)
      expect(found.key).toBe('NEW-12')
    }
  })

  for (const text of ['BRK', 'BRK-0', 'BRK-01', 'BRK-99999999999', 'BRK-2147483648', '-5', 'ZZZ-1', 'BRK-2', 'BRK-1x', 'BRK--1', 'B-1']) {
    it(`E21: by-key ${JSON.stringify(text)} -> 404`, async () => {
      const { cookie } = await signUp()
      await createIssue(cookie, { title: 'One' })
      const res = await byKey(cookie, text)
      expect(res.status).toBe(404)
      expect(await body<ErrBody>(res)).toEqual({ error: 'Not found' })
    })
  }

  it('E21: BRK-1 resolves', async () => {
    const { cookie } = await signUp()
    const issue = await createIssue(cookie, { title: 'One' })
    expect((await issueByKey(cookie, 'BRK-1')).id).toBe(issue.id)
  })
})

describe('E22: list by project', () => {
  it('E22: missing projectId -> 400 "Choose a project"', async () => {
    const { cookie } = await signUp()
    const res = await api('/api/issues', { cookie })
    expect(res.status).toBe(400)
    expect(await body<ErrBody>(res)).toEqual({ error: 'Choose a project', field: 'projectId' })
  })

  it('E22: blank projectId -> 400 "Choose a project"', async () => {
    const { cookie } = await signUp()
    const res = await api('/api/issues?projectId=', { cookie })
    expect(res.status).toBe(400)
    expect(await body<ErrBody>(res)).toEqual({ error: 'Choose a project', field: 'projectId' })
  })

  it('E22: malformed projectId -> 400 "Invalid project id"', async () => {
    const { cookie } = await signUp()
    const res = await api('/api/issues?projectId=nope', { cookie })
    expect(res.status).toBe(400)
    expect(await body<ErrBody>(res)).toEqual({ error: 'Invalid project id', field: 'projectId' })
  })

  it('E22: unknown projectId -> 404 "Project not found"', async () => {
    const { cookie } = await signUp()
    const res = await api(`/api/issues?projectId=${UNKNOWN_ID}`, { cookie })
    expect(res.status).toBe(404)
    expect((await body<ErrBody>(res)).error).toBe('Project not found')
  })

  it('E22: a project with no issues -> { issues: [] }', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const res = await api(`/api/issues?projectId=${o.id}`, { cookie })
    expect(res.status).toBe(200)
    expect(await body(res)).toEqual({ issues: [] })
  })
})

describe('E23: the list is scoped to the project', () => {
  it('E23: only that project\'s issues, with correct roll-ups and labels', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const o = await ops(cookie)
    const brkEpic = await createIssue(cookie, { title: 'BRK epic', typeId: ids.Epic })
    await createIssue(cookie, { title: 'BRK story', parentId: brkEpic.id, statusId: statusIds.done, labels: ['Shared'] })
    const opsEpic = await createIssue(cookie, { title: 'OPS epic', typeId: ids.Epic, projectId: o.id, labels: ['OnlyOps'] })
    await createIssue(cookie, { title: 'OPS story 1', parentId: opsEpic.id, projectId: o.id })
    await createIssue(cookie, { title: 'OPS story 2', parentId: opsEpic.id, projectId: o.id, statusId: statusIds.done })
    await createIssue(cookie, { title: 'OPS story 3', parentId: opsEpic.id, projectId: o.id, statusId: statusIds.done })

    const brkList = await listIssues(cookie)
    const opsList = await listIssues(cookie, o.id)
    expect(brkList.map((i) => i.title)).toEqual(['BRK epic', 'BRK story'])
    expect(opsList.map((i) => i.title)).toEqual(['OPS epic', 'OPS story 1', 'OPS story 2', 'OPS story 3'])
    expect(brkList.every((i) => i.projectId === brkEpic.projectId)).toBe(true)
    expect(opsList.every((i) => i.projectId === o.id)).toBe(true)

    expect(brkList[0].rollup).toMatchObject({ total: 1, done: 1 })
    expect(opsList[0].rollup).toMatchObject({ total: 3, done: 2 })
    expect(brkList[0].labels).toEqual([])
    expect(brkList[1].labels).toEqual(['Shared'])
    expect(opsList[0].labels).toEqual(['OnlyOps'])
  })
})

describe('E24: create needs a valid project', () => {
  it('E24: no projectId -> 400 on projectId', async () => {
    const { cookie } = await signUp()
    const res = await post(cookie, { title: 'X' })
    expect(res.status).toBe(400)
    expect(await body<ErrBody>(res)).toEqual({ error: 'Choose a project', field: 'projectId' })
  })

  it('E24: unknown project -> 400 "Project not found" on projectId', async () => {
    const { cookie } = await signUp()
    const res = await post(cookie, { title: 'X', projectId: UNKNOWN_ID })
    expect(res.status).toBe(400)
    expect(await body<ErrBody>(res)).toEqual({ error: 'Project not found', field: 'projectId' })
  })

  it('E24: malformed project id -> 400 on projectId', async () => {
    const { cookie } = await signUp()
    const res = await post(cookie, { title: 'X', projectId: 'nope' })
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).field).toBe('projectId')
  })
})

describe('E25 and E26: a parent or sibling in another project', () => {
  it('E25: create with a parent in another project -> 400, nothing created', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const o = await ops(cookie)
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const res = await post(cookie, { projectId: o.id, title: 'Child', parentId: epic.id })
    expect(res.status).toBe(400)
    expect(await body<ErrBody>(res)).toEqual({
      error: 'BRK-1 is in another project. A parent must be in the same project.',
      field: 'parentId',
    })
    expect(await listIssues(cookie, o.id)).toEqual([])
  })

  it('E25: the project check comes before the level check', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const o = await ops(cookie)
    const sub = await createIssue(cookie, { title: 'Sub', typeId: ids['Sub-task'] })
    const res = await post(cookie, { projectId: o.id, title: 'X', parentId: sub.id })
    expect((await body<ErrBody>(res)).error).toBe('BRK-1 is in another project. A parent must be in the same project.')
  })

  it('E25: PATCH parentId to an issue in another project -> 400, unchanged', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const o = await ops(cookie)
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic, projectId: o.id })
    const story = await createIssue(cookie, { title: 'Story', typeId: ids.Story })
    const res = await api(`/api/issues/${story.id}`, { ...send('PATCH', { parentId: epic.id }), cookie })
    expect(res.status).toBe(400)
    expect(await body<ErrBody>(res)).toEqual({
      error: 'OPS-1 is in another project. A parent must be in the same project.',
      field: 'parentId',
    })
    expect((await listIssues(cookie))[0].parentId).toBeNull()
  })

  it('E25: move to a parent in another project -> 400, unchanged', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const o = await ops(cookie)
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic, projectId: o.id })
    const story = await createIssue(cookie, { title: 'Story', typeId: ids.Story })
    const res = await api(`/api/issues/${story.id}/move`, { ...send('POST', { parentId: epic.id }), cookie })
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).field).toBe('parentId')
    expect((await listIssues(cookie))[0].parentId).toBeNull()
  })

  it('E26: move next to a top-level sibling in another project -> 400 (before and after)', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const mine = await createIssue(cookie, { title: 'Mine' })
    const theirs = await createIssue(cookie, { title: 'Theirs', projectId: o.id })
    const before = await api(`/api/issues/${mine.id}/move`, { ...send('POST', { beforeId: theirs.id }), cookie })
    expect(before.status).toBe(400)
    expect(await body<ErrBody>(before)).toEqual({ error: 'OPS-1 is in another project.', field: 'beforeId' })
    const after = await api(`/api/issues/${mine.id}/move`, { ...send('POST', { afterId: theirs.id }), cookie })
    expect(after.status).toBe(400)
    expect(await body<ErrBody>(after)).toEqual({ error: 'OPS-1 is in another project.', field: 'afterId' })
    expect((await listIssues(cookie))[0].rank).toBe(mine.rank)
  })

  it('E26: a top-level move with no sibling goes after the last sibling in its own project only', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const a = await createIssue(cookie, { title: 'A' })
    const b = await createIssue(cookie, { title: 'B' })
    await createIssue(cookie, { title: 'Z', projectId: o.id })
    const res = await api(`/api/issues/${a.id}/move`, { ...send('POST', { parentId: null }), cookie })
    expect(res.status).toBe(200)
    expect((await listIssues(cookie)).map((i) => i.title)).toEqual(['B', 'A'])
    expect(b.projectId).toBe(a.projectId)
  })
})

describe('E27: archived projects are read-only', () => {
  it('E27: create -> 400 archived message on projectId, nothing created', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    await archiveProject(cookie, o.id)
    const res = await post(cookie, { projectId: o.id, title: 'X' })
    expect(res.status).toBe(400)
    expect(await body<ErrBody>(res)).toEqual({ error: ARCHIVED_OPS, field: 'projectId' })
    expect(await listIssues(cookie, o.id)).toEqual([])
  })

  it('E27: PATCH, move and bulk -> 400 archived message, nothing changed; reading still works', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const a = await createIssue(cookie, { title: 'A', projectId: o.id })
    const b = await createIssue(cookie, { title: 'B', projectId: o.id })
    await archiveProject(cookie, o.id)

    const patch = await api(`/api/issues/${a.id}`, { ...send('PATCH', { title: 'Changed' }), cookie })
    expect(patch.status).toBe(400)
    expect((await body<ErrBody>(patch)).error).toBe(ARCHIVED_OPS)

    const move = await api(`/api/issues/${a.id}/move`, { ...send('POST', { afterId: b.id }), cookie })
    expect(move.status).toBe(400)
    expect((await body<ErrBody>(move)).error).toBe(ARCHIVED_OPS)

    const bulk = await api('/api/issues/bulk', { ...send('POST', { ids: [a.id, b.id], statusId: statusIds.done }), cookie })
    expect(bulk.status).toBe(400)
    expect((await body<ErrBody>(bulk)).error).toBe(ARCHIVED_OPS)

    const list = await listIssues(cookie, o.id)
    expect(list.map((i) => [i.title, i.statusId, i.rank])).toEqual([
      ['A', statusIds.todo, a.rank],
      ['B', statusIds.todo, b.rank],
    ])
    expect((await issueByKey(cookie, 'OPS-1')).id).toBe(a.id)
    expect((await api(`/api/issues/${a.id}/children`, { cookie })).status).toBe(200)
  })

  it('E27: a bulk edit with one archived issue changes none', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const mine = await createIssue(cookie, { title: 'Mine' })
    const theirs = await createIssue(cookie, { title: 'Theirs', projectId: o.id })
    await archiveProject(cookie, o.id)
    const res = await api('/api/issues/bulk', { ...send('POST', { ids: [mine.id, theirs.id], statusId: statusIds.done }), cookie })
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).error).toBe(ARCHIVED_OPS)
    expect((await listIssues(cookie))[0].statusId).toBe(statusIds.todo)
  })

  it('E27: issues in an active project stay editable when another project is archived', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const mine = await createIssue(cookie, { title: 'Mine' })
    await archiveProject(cookie, o.id)
    expect((await api(`/api/issues/${mine.id}`, { ...send('PATCH', { title: 'Fine' }), cookie })).status).toBe(200)
  })
})

describe('E28: conflicts across projects show each issue\'s own key', () => {
  it('E28: deleting a type in use by issues in two projects lists BRK-n and OPS-n', async () => {
    const { cookie } = await signUp()
    const ids = await defaultTypeIds()
    const o = await ops(cookie)
    await createIssue(cookie, { title: 'Filler', projectId: o.id })
    await createIssue(cookie, { title: 'Filler 2', projectId: o.id })
    await createIssue(cookie, { title: 'Bug in OPS', typeId: ids.Bug, projectId: o.id })
    await createIssue(cookie, { title: 'Bug in BRK', typeId: ids.Bug })
    const res = await api(`${await hierarchyPath()}/types/${ids.Bug}`, { ...send('DELETE'), cookie })
    expect(res.status).toBe(400)
    const b = await body<ErrBody>(res)
    expect(b.conflicts?.count).toBe(2)
    expect(b.conflicts?.issues.map((i) => [i.key, i.number, i.title])).toEqual([
      ['BRK-1', 1, 'Bug in BRK'],
      ['OPS-3', 3, 'Bug in OPS'],
    ])
  })
})
