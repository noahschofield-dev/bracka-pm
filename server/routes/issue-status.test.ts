// Issue statuses: E17 to E24 of the "Workflows and custom statuses (phase 1)" spec.
import { eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { Issue } from '../../shared/issue.ts'
import { computeRollups } from '../../shared/rollup.ts'
import { db } from '../db/index.ts'
import { issue as issueTable } from '../db/schema.ts'
import { api, body, closeDatabase, defaultStatusIds, defaultTypeIds, resetDatabase, signUp } from '../test/helpers.ts'
import { createProject } from '../test/project-helpers.ts'
import { createIssue, listIssues, send, type ErrBody } from '../test/tree-helpers.ts'
import { addStatus, createWorkflow, expectWorkflowsConsistent, statusIdsByName } from '../test/workflow-helpers.ts'

let ids: Awaited<ReturnType<typeof defaultStatusIds>>
beforeEach(async () => {
  await resetDatabase()
  ids = await defaultStatusIds()
})
afterAll(closeDatabase)

const UNKNOWN = '00000000-0000-4000-8000-000000000000'
const patch = (cookie: string, id: string, payload: unknown) => api(`/api/issues/${id}`, { ...send('PATCH', payload), cookie })
const bulk = (cookie: string, payload: unknown) => api('/api/issues/bulk', { ...send('POST', payload), cookie })
const create = (cookie: string, payload: unknown) => api('/api/issues', { ...send('POST', payload), cookie })
const get = async (cookie: string, id: string, projectId?: string) => (await listIssues(cookie, projectId)).find((i) => i.id === id)!

async function expect400(res: Response, field: string | undefined, error: string) {
  expect(res.status).toBe(400)
  const b = await body<ErrBody>(res)
  expect(b.error).toBe(error)
  expect(b.field).toBe(field)
}

/** A workflow with an extra Done status ("Shipped") and a project on it. */
async function second(cookie: string) {
  const w = await createWorkflow(cookie, { name: 'Flow' })
  await addStatus(cookie, w.id, { name: 'Shipped', category: 'done' })
  await addStatus(cookie, w.id, { name: 'Backlog', category: 'todo', position: 0 })
  const s = await statusIdsByName(w.id)
  const p = await createProject(cookie, { name: 'Operations', key: 'OPS', workflowId: w.id })
  return { w, s, p }
}

describe('E17: create', () => {
  it('E17: without statusId -> the first To do status of that project\'s workflow', async () => {
    const { cookie } = await signUp()
    const issue = await createIssue(cookie, { title: 'A' })
    expect(issue).toMatchObject({ statusId: ids.todo, statusCategory: 'todo', completedAt: null })
    const { s, p } = await second(cookie)
    // "Backlog" is the first To do status by position (position 0) in the second workflow.
    const other = await createIssue(cookie, { title: 'B', projectId: p.id })
    expect(other.statusId).toBe(s['Backlog'])
    expect(other.statusCategory).toBe('todo')
    await expectWorkflowsConsistent()
  })

  it('E17: with a Done status -> completedAt is set', async () => {
    const { cookie } = await signUp()
    const issue = await createIssue(cookie, { title: 'A', statusId: ids.done })
    expect(issue.statusCategory).toBe('done')
    expect(issue.completedAt).not.toBeNull()
    expect(Math.abs(Date.now() - new Date(issue.completedAt!).getTime())).toBeLessThan(60_000)
    await expectWorkflowsConsistent()
  })
})

describe('E18: bad status ids', () => {
  it('E18: unknown or from another workflow on create, PATCH and bulk -> 400 statusId, nothing changed', async () => {
    const { cookie } = await signUp()
    const { s, p } = await second(cookie)
    const a = await createIssue(cookie, { title: 'A' })
    const foreign = s['Shipped']

    await expect400(await create(cookie, { projectId: p.id, title: 'X', statusId: ids.todo }), 'statusId', 'Status not found')
    await expect400(await create(cookie, { projectId: a.projectId, title: 'X', statusId: UNKNOWN }), 'statusId', 'Status not found')
    await expect400(await patch(cookie, a.id, { statusId: foreign }), 'statusId', 'Status not found')
    await expect400(await patch(cookie, a.id, { statusId: UNKNOWN }), 'statusId', 'Status not found')
    await expect400(await bulk(cookie, { ids: [a.id], statusId: UNKNOWN }), 'statusId', 'Status not found')
    expect(await get(cookie, a.id)).toMatchObject({ statusId: ids.todo, completedAt: null })
    expect(await listIssues(cookie, p.id)).toHaveLength(0)
    expect(await listIssues(cookie)).toHaveLength(1)
    await expectWorkflowsConsistent()
  })

  it('E18: malformed -> 400 Invalid status id on create, PATCH and bulk', async () => {
    const { cookie } = await signUp()
    const a = await createIssue(cookie, { title: 'A' })
    await expect400(await create(cookie, { title: 'X', statusId: 'nope', projectId: a.projectId }), 'statusId', 'Invalid status id')
    await expect400(await patch(cookie, a.id, { statusId: 'nope' }), 'statusId', 'Invalid status id')
    await expect400(await bulk(cookie, { ids: [a.id], statusId: 'nope' }), 'statusId', 'Invalid status id')
  })
})

describe('E19: PATCH and the completed date', () => {
  it('E19: into Done sets it; Done to another Done or the same one keeps it; leaving clears it; other edits leave it', async () => {
    const { cookie } = await signUp()
    const w = await createWorkflow(cookie, { name: 'Flow' })
    await addStatus(cookie, w.id, { name: 'Shipped', category: 'done' })
    const s = await statusIdsByName(w.id)
    const p = await createProject(cookie, { name: 'Operations', key: 'OPS', workflowId: w.id })
    const a = await createIssue(cookie, { title: 'A', projectId: p.id })
    expect(a.completedAt).toBeNull()

    const done = (await body<{ issue: Issue }>(await patch(cookie, a.id, { statusId: s['Done'] }))).issue
    expect(done.completedAt).not.toBeNull()
    expect(done.statusCategory).toBe('done')
    await new Promise((r) => setTimeout(r, 15))

    const shipped = (await body<{ issue: Issue }>(await patch(cookie, a.id, { statusId: s['Shipped'] }))).issue
    expect(shipped.completedAt).toBe(done.completedAt)
    const same = (await body<{ issue: Issue }>(await patch(cookie, a.id, { statusId: s['Shipped'] }))).issue
    expect(same.completedAt).toBe(done.completedAt)
    const edited = (await body<{ issue: Issue }>(await patch(cookie, a.id, { title: 'Renamed' }))).issue
    expect(edited.completedAt).toBe(done.completedAt)

    const back = (await body<{ issue: Issue }>(await patch(cookie, a.id, { statusId: s['In progress'] }))).issue
    expect(back.completedAt).toBeNull()
    expect(back.statusCategory).toBe('in_progress')
    await expectWorkflowsConsistent()
  })

  it('E19: no response carries a status key, and the old status values are not writable (E22)', async () => {
    const { cookie } = await signUp()
    const a = await createIssue(cookie, { title: 'A' })
    expect(a).not.toHaveProperty('status')
    expect(a).not.toHaveProperty('legacyStatus')
    const listed = await listIssues(cookie)
    expect(listed.every((i) => !('status' in i))).toBe(true)
  })
})

describe('E20: bulk', () => {
  it('E20: per item: in a mixed selection, items already done keep their date', async () => {
    const { cookie } = await signUp()
    const a = await createIssue(cookie, { title: 'A', statusId: ids.done })
    const b = await createIssue(cookie, { title: 'B' })
    const c = await createIssue(cookie, { title: 'C', statusId: ids.in_progress })
    const aDate = (await get(cookie, a.id)).completedAt!
    await new Promise((r) => setTimeout(r, 15))
    const res = await bulk(cookie, { ids: [a.id, b.id, c.id], statusId: ids.done })
    expect(res.status).toBe(200)
    const out = new Map((await body<{ issues: Issue[] }>(res)).issues.map((i) => [i.id, i]))
    expect(out.get(a.id)!.completedAt).toBe(aDate)
    expect(out.get(b.id)!.completedAt).not.toBeNull()
    expect(out.get(c.id)!.completedAt).not.toBeNull()
    expect(out.get(b.id)!.statusCategory).toBe('done')

    const back = await bulk(cookie, { ids: [a.id, b.id], statusId: ids.todo })
    expect(back.status).toBe(200)
    expect((await body<{ issues: Issue[] }>(back)).issues.every((i) => i.completedAt === null)).toBe(true)
    expect((await get(cookie, c.id)).completedAt).not.toBeNull()
    await expectWorkflowsConsistent()
  })
})

describe('E21: bulk across workflows', () => {
  it('E21: a selection across workflows with statusId -> 400 naming the items that don\'t fit, nothing changed; without statusId it works', async () => {
    const { cookie } = await signUp()
    const { p } = await second(cookie)
    const a = await createIssue(cookie, { title: 'A' })
    const b = await createIssue(cookie, { title: 'B', projectId: p.id })
    const c = await createIssue(cookie, { title: 'C', projectId: p.id })
    await expect400(
      await bulk(cookie, { ids: [a.id, b.id, c.id], statusId: ids.done }),
      'statusId',
      `This status isn't in the workflow of OPS-1, OPS-2.`,
    )
    expect((await get(cookie, a.id)).statusId).toBe(ids.todo)
    expect((await get(cookie, b.id, p.id)).completedAt).toBeNull()
    const ok = await bulk(cookie, { ids: [a.id, b.id], priority: 'high' })
    expect(ok.status).toBe(200)
    expect((await body<{ issues: Issue[] }>(ok)).issues.every((i) => i.priority === 'high')).toBe(true)
    await expectWorkflowsConsistent()
  })

  it('E21: more than 5 misfits -> lists 5 keys and ", and N more"', async () => {
    const { cookie } = await signUp()
    const { p } = await second(cookie)
    const made: Issue[] = []
    for (let i = 0; i < 7; i++) made.push(await createIssue(cookie, { title: `I${i}`, projectId: p.id }))
    const res = await bulk(cookie, { ids: made.map((i) => i.id), statusId: ids.done })
    await expect400(res, 'statusId', `This status isn't in the workflow of OPS-1, OPS-2, OPS-3, OPS-4, OPS-5, and 2 more.`)
  })
})

describe('E22: the old status key', () => {
  it('E22: { status: "done" } alone -> 400 Nothing to update, on PATCH and bulk', async () => {
    const { cookie } = await signUp()
    const a = await createIssue(cookie, { title: 'A' })
    const r1 = await patch(cookie, a.id, { status: 'done' })
    expect(r1.status).toBe(400)
    expect((await body<ErrBody>(r1)).error).toBe('Nothing to update')
    const r2 = await bulk(cookie, { ids: [a.id], status: 'done' })
    expect(r2.status).toBe(400)
    expect((await body<ErrBody>(r2)).error).toBe('Nothing to update')
    expect((await get(cookie, a.id)).statusId).toBe(ids.todo)
  })

  it('E22: a leftover status key next to real fields is ignored, and issue responses have no status key', async () => {
    const { cookie } = await signUp()
    const a = await createIssue(cookie, { title: 'A' })
    const res = await patch(cookie, a.id, { status: 'done', title: 'B' })
    expect(res.status).toBe(200)
    const out = (await body<{ issue: Issue }>(res)).issue
    expect(out).toMatchObject({ title: 'B', statusId: ids.todo })
    expect(out).not.toHaveProperty('status')
    const row = (await db.select().from(issueTable).where(eq(issueTable.id, a.id)))[0]
    expect(row.legacyStatus).toBe('todo')
  })
})

describe('E23: roll-ups by category', () => {
  it('E23: every Done-category status counts, not only one named "Done"; server and computeRollups agree', async () => {
    const { cookie } = await signUp()
    const w = await createWorkflow(cookie, { name: 'Flow' })
    await addStatus(cookie, w.id, { name: 'Shipped', category: 'done' })
    await addStatus(cookie, w.id, { name: 'Closed', category: 'done' })
    await addStatus(cookie, w.id, { name: 'Review', category: 'in_progress' })
    const s = await statusIdsByName(w.id)
    const p = await createProject(cookie, { name: 'Operations', key: 'OPS', workflowId: w.id })
    const types = await defaultTypeIds()
    const epic = await createIssue(cookie, { title: 'Epic', projectId: p.id, typeId: types.Epic })
    const mk = (title: string, statusId: string) => createIssue(cookie, { title, projectId: p.id, parentId: epic.id, statusId })
    await mk('S1', s['Done'])
    await mk('S2', s['Shipped'])
    await mk('S3', s['Closed'])
    await mk('S4', s['Review'])
    await mk('S5', s['To do'])
    const all = await listIssues(cookie, p.id)
    const server = all.find((i) => i.id === epic.id)!.rollup
    expect(server).toMatchObject({ done: 3, total: 5 })
    const expected = computeRollups(all.map((i) => ({ id: i.id, parentId: i.parentId, statusCategory: i.statusCategory, estimate: i.estimate })))
    const local = expected.get(epic.id)
    expect(local).toMatchObject({ done: server!.done, total: server!.total })
    await expectWorkflowsConsistent()
  })
})

describe('E24: concurrent status deletion', () => {
  it('E24: deleting a status with a replacement while items are PATCHed and bulk-edited into it -> only 200 or 400, I20 to I22 hold', async () => {
    const { cookie } = await signUp()
    const w = await createWorkflow(cookie, { name: 'Flow' })
    await addStatus(cookie, w.id, { name: 'Review', category: 'in_progress' })
    const s = await statusIdsByName(w.id)
    const p = await createProject(cookie, { name: 'Operations', key: 'OPS', workflowId: w.id })
    const items: Issue[] = []
    for (let i = 0; i < 6; i++) items.push(await createIssue(cookie, { title: `I${i}`, projectId: p.id, statusId: s['In progress'] }))

    const calls: Promise<Response>[] = [
      api(`/api/workflows/${w.id}/statuses/${s['Review']}?replaceWith=${s['In progress']}`, { ...send('DELETE'), cookie }),
    ]
    for (const item of items.slice(0, 3)) calls.push(patch(cookie, item.id, { statusId: s['Review'] }))
    calls.push(bulk(cookie, { ids: items.slice(3).map((i) => i.id), statusId: s['Review'] }))
    calls.push(bulk(cookie, { ids: items.map((i) => i.id), statusId: s['Done'] }))
    const results = await Promise.all(calls)
    for (const res of results) expect([200, 400]).toContain(res.status)
    await expectWorkflowsConsistent()
  })
})
