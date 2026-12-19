import { afterAll, beforeEach, describe, expect, it, afterEach } from 'vitest'
import type { Issue, MoveToProjectResult } from '../../shared/issue.ts'
import { api, body, closeDatabase, defaultProjectId, defaultTypeIds, defaultStatusIds, resetDatabase, signUp } from '../test/helpers.ts'
import { archiveProject, createProject, issueByKey, patchProject } from '../test/project-helpers.ts'
import { createIssue, listIssues, send, type ErrBody, expectTreeConsistent } from '../test/tree-helpers.ts'

let statusIds: Awaited<ReturnType<typeof defaultStatusIds>>
beforeEach(async () => {
  await resetDatabase()
  statusIds = await defaultStatusIds()
})
afterEach(expectTreeConsistent)
afterAll(closeDatabase)

const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000'
const moveTo = (cookie: string, id: string, payload: unknown) =>
  api(`/api/issues/${id}/move-to-project`, { ...send('POST', payload), cookie })

async function ok(res: Response): Promise<MoveToProjectResult> {
  expect(res.status).toBe(200)
  return body<MoveToProjectResult>(res)
}

async function ops(cookie: string) {
  return createProject(cookie, { name: 'Operations', key: 'OPS' })
}

/** An epic with two stories (the second has a sub-task), all labelled, in BRK. Numbers 1 to 4. */
async function tree(cookie: string) {
  const ids = await defaultTypeIds()
  const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic, labels: ['Alpha'] })
  const s1 = await createIssue(cookie, { title: 'Story 1', parentId: epic.id, labels: ['Beta'] })
  const s2 = await createIssue(cookie, { title: 'Story 2', parentId: epic.id, typeId: ids.Story })
  const sub = await createIssue(cookie, { title: 'Sub', parentId: s2.id, statusId: statusIds.done })
  return { epic, s1, s2, sub }
}

describe('E30: moving a whole subtree', () => {
  it('E30: epic with stories and a sub-task all move; links, ranks, labels kept; epic gets the lowest number', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    await createIssue(cookie, { title: 'Existing in OPS', projectId: o.id })
    const { epic, s1, s2, sub } = await tree(cookie)
    const bystander = await createIssue(cookie, { title: 'Bystander' })

    const result = await ok(await moveTo(cookie, epic.id, { projectId: o.id }))
    expect(result.movedIds).toEqual([epic.id, s1.id, s2.id, sub.id])
    expect(result.issue).toMatchObject({ id: epic.id, projectId: o.id, key: 'OPS-2', parentId: null })

    const moved = await listIssues(cookie, o.id)
    const byTitle = Object.fromEntries(moved.map((i) => [i.title, i]))
    expect(moved).toHaveLength(5)
    expect(byTitle['Epic'].number).toBe(2)
    expect(byTitle['Story 1'].number).toBe(3)
    expect(byTitle['Story 2'].number).toBe(4)
    expect(byTitle['Sub'].number).toBe(5)
    expect(byTitle['Story 1'].parentId).toBe(epic.id)
    expect(byTitle['Story 2'].parentId).toBe(epic.id)
    expect(byTitle['Sub'].parentId).toBe(s2.id)
    expect(byTitle['Epic'].labels).toEqual(['Alpha'])
    expect(byTitle['Story 1'].labels).toEqual(['Beta'])
    expect(byTitle['Sub'].statusId).toBe(statusIds.done)
    expect([byTitle['Epic'].rank, byTitle['Story 1'].rank, byTitle['Story 2'].rank, byTitle['Sub'].rank]).toEqual([
      epic.rank,
      s1.rank,
      s2.rank,
      sub.rank,
    ])
    expect(byTitle['Epic'].rollup).toMatchObject({ total: 3 })

    // Left behind: only the bystander, still BRK-5.
    const left = await listIssues(cookie)
    expect(left.map((i) => [i.title, i.key])).toEqual([['Bystander', 'BRK-5']])
    expect(left[0].id).toBe(bystander.id)
  })

  it('E30: every old key resolves to its issue, with the new key', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const { epic, s1, s2, sub } = await tree(cookie)
    await ok(await moveTo(cookie, epic.id, { projectId: o.id }))
    const expected: [string, Issue, string][] = [
      ['BRK-1', epic, 'OPS-1'],
      ['BRK-2', s1, 'OPS-2'],
      ['brk-3', s2, 'OPS-3'],
      ['BRK-4', sub, 'OPS-4'],
    ]
    for (const [oldKey, issue, newKey] of expected) {
      const found = await issueByKey(cookie, oldKey)
      expect(found.id).toBe(issue.id)
      expect(found.key).toBe(newKey)
      expect((await issueByKey(cookie, newKey)).id).toBe(issue.id)
    }
  })

  it('E30: siblings keep their order (numbers by depth, then rank)', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const ids = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic })
    const a = await createIssue(cookie, { title: 'A', parentId: epic.id })
    const b = await createIssue(cookie, { title: 'B', parentId: epic.id })
    // Put B before A.
    expect((await api(`/api/issues/${b.id}/move`, { ...send('POST', { beforeId: a.id }), cookie })).status).toBe(200)
    await ok(await moveTo(cookie, epic.id, { projectId: o.id }))
    const moved = await listIssues(cookie, o.id)
    expect(moved.find((i) => i.title === 'B')!.number).toBeLessThan(moved.find((i) => i.title === 'A')!.number)
  })

  it('E30: the target project counter continues after a move, so a later create does not reuse a number', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const { epic } = await tree(cookie)
    await ok(await moveTo(cookie, epic.id, { projectId: o.id }))
    const next = await createIssue(cookie, { title: 'After', projectId: o.id })
    expect(next.key).toBe('OPS-5')
  })

  it('E30: a project updatedAt is not what a move changes, and the moved issues\' updatedAt moves', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const { epic } = await tree(cookie)
    const before = (await listIssues(cookie)).find((i) => i.id === epic.id)!
    await new Promise((r) => setTimeout(r, 15))
    const result = await ok(await moveTo(cookie, epic.id, { projectId: o.id }))
    expect(result.issue.updatedAt > before.updatedAt).toBe(true)
  })
})

describe('E31: an issue with a parent', () => {
  it('E31: no detach -> 400 on detach, nothing changed', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const { s2 } = await tree(cookie)
    const res = await moveTo(cookie, s2.id, { projectId: o.id })
    expect(res.status).toBe(400)
    expect(await body<ErrBody>(res)).toEqual({
      error: 'BRK-3 is under BRK-1, which stays in Bracka. Moving it removes that link.',
      field: 'detach',
    })
    expect(await listIssues(cookie, o.id)).toEqual([])
    expect((await listIssues(cookie)).find((i) => i.id === s2.id)?.parentId).not.toBeNull()
  })

  it('E31: detach false is the same as no detach', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const { s2 } = await tree(cookie)
    const res = await moveTo(cookie, s2.id, { projectId: o.id, detach: false })
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).field).toBe('detach')
  })

  it('E31: detach true -> moves with its subtree, parent null, the old parent stays', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const { epic, s2, sub } = await tree(cookie)
    const result = await ok(await moveTo(cookie, s2.id, { projectId: o.id, detach: true }))
    expect(result.movedIds).toEqual([s2.id, sub.id])
    expect(result.issue).toMatchObject({ projectId: o.id, parentId: null, key: 'OPS-1' })

    const moved = await listIssues(cookie, o.id)
    expect(moved.map((i) => [i.title, i.key, i.parentId])).toEqual([
      ['Story 2', 'OPS-1', null],
      ['Sub', 'OPS-2', s2.id],
    ])
    const left = await listIssues(cookie)
    expect(left.map((i) => i.title)).toEqual(['Epic', 'Story 1'])
    expect(left.find((i) => i.id === epic.id)?.rollup).toMatchObject({ total: 1 })
  })

  it('E31: detach true on a top-level issue is harmless', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const a = await createIssue(cookie, { title: 'A' })
    expect((await moveTo(cookie, a.id, { projectId: o.id, detach: true })).status).toBe(200)
  })
})

describe('E32: refusals', () => {
  it('E32: same project -> 400 on projectId', async () => {
    const { cookie } = await signUp()
    const a = await createIssue(cookie, { title: 'A' })
    const res = await moveTo(cookie, a.id, { projectId: await defaultProjectId() })
    expect(res.status).toBe(400)
    expect(await body<ErrBody>(res)).toEqual({ error: 'BRK-1 is already in Bracka.', field: 'projectId' })
  })

  it('E32: unknown target -> 400 "Project not found" on projectId', async () => {
    const { cookie } = await signUp()
    const a = await createIssue(cookie, { title: 'A' })
    const res = await moveTo(cookie, a.id, { projectId: UNKNOWN_ID })
    expect(res.status).toBe(400)
    expect(await body<ErrBody>(res)).toEqual({ error: 'Project not found', field: 'projectId' })
  })

  it('E32: unknown issue -> 404; malformed issue id -> 404', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const res = await moveTo(cookie, UNKNOWN_ID, { projectId: o.id })
    expect(res.status).toBe(404)
    expect(await body<ErrBody>(res)).toEqual({ error: 'Not found' })
    expect((await moveTo(cookie, 'nope', { projectId: o.id })).status).toBe(404)
  })

  const bad: [string, unknown][] = [
    ['an empty body', {}],
    ['a malformed projectId', { projectId: 'nope' }],
    ['a non-boolean detach', { projectId: UNKNOWN_ID, detach: 'yes' }],
    ['a null body', null],
  ]
  for (const [label, payload] of bad) {
    it(`E32: ${label} -> 400, nothing moved`, async () => {
      const { cookie } = await signUp()
      const a = await createIssue(cookie, { title: 'A' })
      const res = await moveTo(cookie, a.id, payload)
      expect(res.status).toBe(400)
      expect((await listIssues(cookie)).map((i) => i.key)).toEqual(['BRK-1'])
    })
  }

  it('E32: an empty body names the projectId field', async () => {
    const { cookie } = await signUp()
    const a = await createIssue(cookie, { title: 'A' })
    expect(await body<ErrBody>(await moveTo(cookie, a.id, {}))).toEqual({ error: 'Choose a project', field: 'projectId' })
  })

  it('E32: unparsable JSON -> 400', async () => {
    const { cookie } = await signUp()
    const a = await createIssue(cookie, { title: 'A' })
    const res = await api(`/api/issues/${a.id}/move-to-project`, { method: 'POST', body: '{nope', cookie })
    expect(res.status).toBe(400)
  })
})

describe('E27: archived projects and moving', () => {
  it('E27: moving into an archived project -> 400 on projectId', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const a = await createIssue(cookie, { title: 'A' })
    await archiveProject(cookie, o.id)
    const res = await moveTo(cookie, a.id, { projectId: o.id })
    expect(res.status).toBe(400)
    expect(await body<ErrBody>(res)).toEqual({
      error: "Operations is archived, so it can't be changed. Restore it first.",
      field: 'projectId',
    })
    expect((await listIssues(cookie)).map((i) => i.key)).toEqual(['BRK-1'])
  })

  it('E27: moving out of an archived project -> 400, nothing changed', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const a = await createIssue(cookie, { title: 'A', projectId: o.id })
    await archiveProject(cookie, o.id)
    const res = await moveTo(cookie, a.id, { projectId: await defaultProjectId() })
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).error).toBe("Operations is archived, so it can't be changed. Restore it first.")
    expect((await listIssues(cookie, o.id)).map((i) => i.key)).toEqual(['OPS-1'])
  })
})

describe('E33: moving back and forth', () => {
  it('E33: BRK-5 -> OPS-1 -> back gets a new BRK number; both old keys still resolve', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const brk = await defaultProjectId()
    let five: Issue = await createIssue(cookie, { title: 'Five' })
    for (let i = 2; i <= 5; i++) five = await createIssue(cookie, { title: `Issue ${i}` })
    expect(five.key).toBe('BRK-5')

    const there = await ok(await moveTo(cookie, five.id, { projectId: o.id }))
    expect(there.issue.key).toBe('OPS-1')
    const back = await ok(await moveTo(cookie, five.id, { projectId: brk }))
    expect(back.issue.key).toBe('BRK-6')

    for (const key of ['BRK-5', 'OPS-1', 'BRK-6']) {
      const found = await issueByKey(cookie, key)
      expect(found.id).toBe(five.id)
      expect(found.key).toBe('BRK-6')
    }
    // The number given up is never reused.
    expect((await createIssue(cookie, { title: 'Seven' })).key).toBe('BRK-7')
    expect((await createIssue(cookie, { title: 'Next in OPS', projectId: o.id })).key).toBe('OPS-2')
  })

  it('E33: a second round trip works too (no alias collision)', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const brk = await defaultProjectId()
    const a = await createIssue(cookie, { title: 'A' })
    await ok(await moveTo(cookie, a.id, { projectId: o.id }))
    await ok(await moveTo(cookie, a.id, { projectId: brk }))
    await ok(await moveTo(cookie, a.id, { projectId: o.id }))
    const last = await ok(await moveTo(cookie, a.id, { projectId: brk }))
    expect(last.issue.key).toBe('BRK-3')
    for (const key of ['BRK-1', 'OPS-1', 'BRK-2', 'OPS-2', 'BRK-3']) {
      expect((await issueByKey(cookie, key)).id).toBe(a.id)
    }
  })
})

describe('E34: a move, then the old project is renamed', () => {
  it('E34: BRK-5 -> OPS, then BRK -> NEW: both BRK-5 and NEW-5 find it', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    let five: Issue = await createIssue(cookie, { title: 'Five' })
    for (let i = 2; i <= 5; i++) five = await createIssue(cookie, { title: `Issue ${i}` })
    await ok(await moveTo(cookie, five.id, { projectId: o.id }))
    expect((await patchProject(cookie, await defaultProjectId(), { key: 'NEW' })).status).toBe(200)

    for (const key of ['BRK-5', 'NEW-5', 'new-5']) {
      const found = await issueByKey(cookie, key)
      expect(found.id).toBe(five.id)
      expect(found.key).toBe('OPS-1')
    }
    // NEW-4 is still the fourth issue left in the renamed project.
    expect((await issueByKey(cookie, 'NEW-4')).key).toBe('NEW-4')
  })
})

describe('E35: a move and a bulk edit of the same issues at once', () => {
  it('E35: both finish with no deadlock, and the data stays consistent', async () => {
    const { cookie } = await signUp()
    const o = await ops(cookie)
    const { epic, s1, s2, sub } = await tree(cookie)
    const all = [epic.id, s1.id, s2.id, sub.id]

    for (let round = 0; round < 3; round++) {
      const results = await Promise.all([
        moveTo(cookie, epic.id, { projectId: round % 2 === 0 ? o.id : await defaultProjectId() }),
        api('/api/issues/bulk', { ...send('POST', { ids: all, statusId: statusIds.in_progress, addLabels: [`R${round}`] }), cookie }),
      ])
      expect(results.map((r) => r.status)).toEqual([200, 200])
    }

    const inBrk = await listIssues(cookie)
    const inOps = await listIssues(cookie, o.id)
    expect(inBrk.length + inOps.length).toBe(4)
    // The subtree stays together.
    expect(new Set([...inBrk, ...inOps].map((i) => i.projectId)).size).toBe(1)
    const numbers = [...inBrk, ...inOps].map((i) => `${i.projectId}:${i.number}`)
    expect(new Set(numbers).size).toBe(4)
  }, 30_000)
})
