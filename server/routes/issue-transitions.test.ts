// Status changes with the transitions rule: E10 to E19 of the "Workflow transitions (phase 2)" spec.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { Issue } from '../../shared/issue.ts'
import { api, body, closeDatabase, defaultStatusIds, defaultWorkflowId, resetDatabase, signUp } from '../test/helpers.ts'
import { addToProject, createProject, switchWorkflow } from '../test/project-helpers.ts'
import { createIssue, listIssues, send, type ErrBody } from '../test/tree-helpers.ts'
import { addStatus, createWorkflow, expectWorkflowsConsistent, setTransitions, statusIdsByName } from '../test/workflow-helpers.ts'

let ids: Awaited<ReturnType<typeof defaultStatusIds>>
beforeEach(async () => {
  await resetDatabase()
  ids = await defaultStatusIds()
})
afterAll(closeDatabase)

const UNKNOWN = '00000000-0000-4000-8000-000000000000'
const pair = (fromId: string, toId: string) => ({ fromId, toId })
const patch = (cookie: string, id: string, payload: unknown) => api(`/api/issues/${id}`, { ...send('PATCH', payload), cookie })
const bulk = (cookie: string, payload: unknown) => api('/api/issues/bulk', { ...send('POST', payload), cookie })
const get = async (cookie: string, id: string, projectId?: string) => (await listIssues(cookie, projectId)).find((i) => i.id === id)!

async function expect400(res: Response, field: string | undefined, error: string) {
  expect(res.status, await res.clone().text()).toBe(400)
  const b = await body<ErrBody>(res)
  expect(b.error).toBe(error)
  expect(b.field).toBe(field)
}

async function enforce(cookie: string, workflowId: string, transitions: { fromId: string; toId: string }[], on = true) {
  const res = await setTransitions(cookie, workflowId, { enforce: on, transitions })
  expect(res.status).toBe(200)
}

const refused = (items: string, to: string, workflow = 'Default') => `The workflow "${workflow}" doesn't allow moving ${items} to "${to}".`

describe('E10: PATCH', () => {
  it('E10: a listed move -> 200 and completedAt follows the category', async () => {
    const { cookie } = await signUp()
    const wid = await defaultWorkflowId()
    await enforce(cookie, wid, [pair(ids.todo, ids.in_progress), pair(ids.in_progress, ids.done), pair(ids.done, ids.todo)])
    const a = await createIssue(cookie, { title: 'A' })
    expect((await patch(cookie, a.id, { statusId: ids.in_progress })).status).toBe(200)
    expect((await get(cookie, a.id)).completedAt).toBeNull()
    expect((await patch(cookie, a.id, { statusId: ids.done })).status).toBe(200)
    expect((await get(cookie, a.id)).completedAt).not.toBeNull()
    expect((await patch(cookie, a.id, { statusId: ids.todo })).status).toBe(200)
    expect(await get(cookie, a.id)).toMatchObject({ statusId: ids.todo, completedAt: null })
    await expectWorkflowsConsistent()
  })

  it('E10: an unlisted move -> 400 on statusId with the exact message; other fields in the request are not saved', async () => {
    const { cookie } = await signUp()
    await enforce(cookie, await defaultWorkflowId(), [pair(ids.todo, ids.in_progress)])
    const a = await createIssue(cookie, { title: 'Original' })
    const res = await patch(cookie, a.id, { statusId: ids.done, title: 'Changed', priority: 'high' })
    await expect400(res, 'statusId', refused(`BRK-${a.number} (To do)`, 'Done'))
    const after = await get(cookie, a.id)
    expect(after).toMatchObject({ title: 'Original', statusId: ids.todo, completedAt: null, priority: a.priority })
    expect(after.updatedAt).toBe(a.updatedAt)
    await expectWorkflowsConsistent()
  })

  it('E10: the message uses the workflow name and the status names', async () => {
    const { cookie } = await signUp()
    const w = await createWorkflow(cookie, { name: 'Flow' })
    await addStatus(cookie, w.id, { name: 'Shipped', category: 'done' })
    const s = await statusIdsByName(w.id)
    await enforce(cookie, w.id, [pair(s['To do'], s['In progress'])])
    const p = await createProject(cookie, { name: 'Operations', key: 'OPS', workflowId: w.id })
    const i = await createIssue(cookie, { title: 'X', projectId: p.id })
    await expect400(await patch(cookie, i.id, { statusId: s['Shipped'] }), 'statusId', refused('OPS-1 (To do)', 'Shipped', 'Flow'))
  })
})

describe('E11: direction', () => {
  it('E11: A to B allowed does not allow B to A', async () => {
    const { cookie } = await signUp()
    await enforce(cookie, await defaultWorkflowId(), [pair(ids.todo, ids.in_progress)])
    const a = await createIssue(cookie, { title: 'A' })
    expect((await patch(cookie, a.id, { statusId: ids.in_progress })).status).toBe(200)
    await expect400(await patch(cookie, a.id, { statusId: ids.todo }), 'statusId', refused(`BRK-${a.number} (In progress)`, 'To do'))
    expect((await get(cookie, a.id)).statusId).toBe(ids.in_progress)
    await expectWorkflowsConsistent()
  })
})

describe('E12: same status and no status', () => {
  it('E12: PATCH with the current status -> 200 even with an empty list', async () => {
    const { cookie } = await signUp()
    await enforce(cookie, await defaultWorkflowId(), [])
    const a = await createIssue(cookie, { title: 'A' })
    const res = await patch(cookie, a.id, { statusId: ids.todo })
    expect(res.status).toBe(200)
    expect((await get(cookie, a.id)).statusId).toBe(ids.todo)
  })

  it('E12: PATCH without statusId is never checked, even when the issue sits in a status that has no way out', async () => {
    const { cookie } = await signUp()
    await enforce(cookie, await defaultWorkflowId(), [])
    const a = await createIssue(cookie, { title: 'A' })
    const res = await patch(cookie, a.id, { title: 'Renamed' })
    expect(res.status).toBe(200)
    expect((await get(cookie, a.id)).title).toBe('Renamed')
  })

  it('E12: bulk with the current status or without a status is not checked', async () => {
    const { cookie } = await signUp()
    await enforce(cookie, await defaultWorkflowId(), [])
    const a = await createIssue(cookie, { title: 'A' })
    expect((await bulk(cookie, { ids: [a.id], statusId: ids.todo })).status).toBe(200)
    expect((await bulk(cookie, { ids: [a.id], priority: 'high' })).status).toBe(200)
  })
})

describe('E13: bulk', () => {
  it('E13: every item may move -> 200', async () => {
    const { cookie } = await signUp()
    await enforce(cookie, await defaultWorkflowId(), [pair(ids.todo, ids.done), pair(ids.in_progress, ids.done)])
    const a = await createIssue(cookie, { title: 'A' })
    const b = await createIssue(cookie, { title: 'B', statusId: ids.in_progress })
    const res = await bulk(cookie, { ids: [a.id, b.id], statusId: ids.done })
    expect(res.status).toBe(200)
    expect((await get(cookie, a.id)).statusId).toBe(ids.done)
    expect((await get(cookie, b.id)).statusId).toBe(ids.done)
    expect((await get(cookie, a.id)).completedAt).not.toBeNull()
    await expectWorkflowsConsistent()
  })

  it('E13: one item that may not move -> 400 naming only that item; nothing changed, other fields included', async () => {
    const { cookie } = await signUp()
    await enforce(cookie, await defaultWorkflowId(), [pair(ids.todo, ids.done)])
    const a = await createIssue(cookie, { title: 'A' })
    const b = await createIssue(cookie, { title: 'B', statusId: ids.in_progress })
    const res = await bulk(cookie, { ids: [a.id, b.id], statusId: ids.done, priority: 'high' })
    await expect400(res, 'statusId', refused(`BRK-${b.number} (In progress)`, 'Done'))
    const after = await listIssues(cookie)
    expect(after.find((i) => i.id === a.id)).toMatchObject({ statusId: ids.todo, priority: a.priority, completedAt: null })
    expect(after.find((i) => i.id === b.id)).toMatchObject({ statusId: ids.in_progress, priority: b.priority })
    await expectWorkflowsConsistent()
  })

  it('E13: more than 5 items -> the first 5 in key order, then ", and N more"', async () => {
    const { cookie } = await signUp()
    await enforce(cookie, await defaultWorkflowId(), [])
    const made: Issue[] = []
    for (let n = 0; n < 8; n++) made.push(await createIssue(cookie, { title: `I${n}` }))
    // Send them in reverse to prove the order comes from project key and number.
    const res = await bulk(cookie, { ids: made.map((i) => i.id).reverse(), statusId: ids.done })
    expect(res.status).toBe(400)
    const b = await body<ErrBody>(res)
    expect(b.field).toBe('statusId')
    const first5 = made.slice(0, 5).map((i) => `BRK-${i.number} (To do)`)
    expect(b.error).toBe(refused(`${first5.join(', ')}, and 3 more`, 'Done'))
    for (const i of made) expect((await get(cookie, i.id)).statusId).toBe(ids.todo)
  })

  it('E13: items already in the target status do not count', async () => {
    const { cookie } = await signUp()
    await enforce(cookie, await defaultWorkflowId(), [pair(ids.todo, ids.done)])
    const a = await createIssue(cookie, { title: 'A' })
    const done = await createIssue(cookie, { title: 'Done already', statusId: ids.done })
    const res = await bulk(cookie, { ids: [a.id, done.id], statusId: ids.done })
    expect(res.status).toBe(200)
    expect((await get(cookie, a.id)).statusId).toBe(ids.done)
    // A group where only already-in-target items remain is fine too.
    expect((await bulk(cookie, { ids: [done.id], statusId: ids.done })).status).toBe(200)
    await expectWorkflowsConsistent()
  })
})

describe('E14: another workflow', () => {
  it('E14: bulk with an item of another workflow -> today\'s message first, not the transition message', async () => {
    const { cookie } = await signUp()
    await enforce(cookie, await defaultWorkflowId(), [])
    const w = await createWorkflow(cookie, { name: 'Flow' })
    const p = await createProject(cookie, { name: 'Operations', key: 'OPS', workflowId: w.id })
    const a = await createIssue(cookie, { title: 'A' })
    const o = await createIssue(cookie, { title: 'O', projectId: p.id })
    await expect400(
      await bulk(cookie, { ids: [a.id, o.id], statusId: ids.done }),
      'statusId',
      `This status isn't in the workflow of OPS-${o.number}.`,
    )
    expect((await get(cookie, a.id)).statusId).toBe(ids.todo)
    await expectWorkflowsConsistent()
  })
})

describe('E15: unknown statuses', () => {
  it('E15: unknown status or one from another workflow -> still "Status not found" (PATCH) or the workflow message (bulk), not a transition message', async () => {
    const { cookie } = await signUp()
    await enforce(cookie, await defaultWorkflowId(), [])
    const w = await createWorkflow(cookie, { name: 'Flow' })
    const s = await statusIdsByName(w.id)
    const a = await createIssue(cookie, { title: 'A' })
    await expect400(await patch(cookie, a.id, { statusId: UNKNOWN }), 'statusId', 'Status not found')
    await expect400(await patch(cookie, a.id, { statusId: s['Done'] }), 'statusId', 'Status not found')
    await expect400(await bulk(cookie, { ids: [a.id], statusId: UNKNOWN }), 'statusId', 'Status not found')
    await expect400(await bulk(cookie, { ids: [a.id], statusId: s['Done'] }), 'statusId', `This status isn't in the workflow of BRK-${a.number}.`)
    expect((await get(cookie, a.id)).statusId).toBe(ids.todo)
  })
})

describe('E16: rule off', () => {
  it('E16: with a saved list but the rule off, every move is allowed on PATCH and bulk', async () => {
    const { cookie } = await signUp()
    await enforce(cookie, await defaultWorkflowId(), [pair(ids.todo, ids.in_progress)], false)
    const a = await createIssue(cookie, { title: 'A' })
    const b = await createIssue(cookie, { title: 'B' })
    expect((await patch(cookie, a.id, { statusId: ids.done })).status).toBe(200)
    expect((await patch(cookie, a.id, { statusId: ids.todo })).status).toBe(200)
    expect((await bulk(cookie, { ids: [a.id, b.id], statusId: ids.done })).status).toBe(200)
    await expectWorkflowsConsistent()
  })

  it('E16: with no list and the rule off (the default) every move is allowed', async () => {
    const { cookie } = await signUp()
    const a = await createIssue(cookie, { title: 'A' })
    expect((await patch(cookie, a.id, { statusId: ids.done })).status).toBe(200)
    expect((await bulk(cookie, { ids: [a.id], statusId: ids.in_progress })).status).toBe(200)
  })

  it('E16: turning the rule off after it was on lifts the refusal', async () => {
    const { cookie } = await signUp()
    const wid = await defaultWorkflowId()
    await enforce(cookie, wid, [])
    const a = await createIssue(cookie, { title: 'A' })
    expect((await patch(cookie, a.id, { statusId: ids.done })).status).toBe(400)
    await enforce(cookie, wid, [], false)
    expect((await patch(cookie, a.id, { statusId: ids.done })).status).toBe(200)
  })
})

describe('E17: an item in two projects', () => {
  it('E17: an item of project A that was added to project B follows A\'s workflow, whichever workflow B has', async () => {
    const { cookie } = await signUp()
    const w = await createWorkflow(cookie, { name: 'Flow' })
    const p = await createProject(cookie, { name: 'Operations', key: 'OPS', workflowId: w.id })
    // Home project BRK enforces; project OPS's workflow does not.
    await enforce(cookie, await defaultWorkflowId(), [pair(ids.todo, ids.in_progress)])
    const a = await createIssue(cookie, { title: 'A' })
    expect((await addToProject(cookie, a.id, p.id)).status).toBe(201)
    await expect400(await patch(cookie, a.id, { statusId: ids.done }), 'statusId', refused(`BRK-${a.number} (To do)`, 'Done'))
    expect((await patch(cookie, a.id, { statusId: ids.in_progress })).status).toBe(200)
    await expect400(await bulk(cookie, { ids: [a.id], statusId: ids.todo }), 'statusId', refused(`BRK-${a.number} (In progress)`, 'To do'))
    await expectWorkflowsConsistent()
  })

  it('E17: when only the other project\'s workflow enforces, the home workflow (rule off) lets the item move', async () => {
    const { cookie } = await signUp()
    const w = await createWorkflow(cookie, { name: 'Flow' })
    const p = await createProject(cookie, { name: 'Operations', key: 'OPS', workflowId: w.id })
    await enforce(cookie, w.id, [])
    const a = await createIssue(cookie, { title: 'A' })
    expect((await addToProject(cookie, a.id, p.id)).status).toBe(201)
    expect((await patch(cookie, a.id, { statusId: ids.done })).status).toBe(200)
    await expectWorkflowsConsistent()
  })
})

describe('E18: changes that are not checked', () => {
  it('E18: creating an issue in any status works with the rule on', async () => {
    const { cookie } = await signUp()
    await enforce(cookie, await defaultWorkflowId(), [])
    const done = await createIssue(cookie, { title: 'Straight to done', statusId: ids.done })
    expect(done.statusId).toBe(ids.done)
    expect((await createIssue(cookie, { title: 'Plain' })).statusId).toBe(ids.todo)
    await expectWorkflowsConsistent()
  })

  it('E18: deleting a status with a replacement moves its items even without a transition', async () => {
    const { cookie } = await signUp()
    const wid = await defaultWorkflowId()
    const review = (await addStatus(cookie, wid, { name: 'Review', category: 'in_progress' })).statuses.find((s) => s.name === 'Review')!
    const a = await createIssue(cookie, { title: 'A', statusId: review.id })
    await enforce(cookie, wid, [])
    const res = await api(`/api/workflows/${wid}/statuses/${review.id}?replaceWith=${ids.done}`, { ...send('DELETE'), cookie })
    expect(res.status).toBe(200)
    expect(await get(cookie, a.id)).toMatchObject({ statusId: ids.done })
    expect((await get(cookie, a.id)).completedAt).not.toBeNull()
    await expectWorkflowsConsistent()
  })

  it('E18: switching a project\'s workflow and moving an item to a project on another workflow both work with the rule on', async () => {
    const { cookie } = await signUp()
    const w = await createWorkflow(cookie, { name: 'Flow' })
    const s = await statusIdsByName(w.id)
    await enforce(cookie, await defaultWorkflowId(), [])
    await enforce(cookie, w.id, [])
    const ops = await createProject(cookie, { name: 'Operations', key: 'OPS' })
    const x = await createIssue(cookie, { title: 'X', projectId: ops.id, statusId: ids.in_progress })
    const sw = await switchWorkflow(cookie, ops.id, { workflowId: w.id, statusMap: { [ids.todo]: s['Done'], [ids.in_progress]: s['To do'], [ids.done]: s['In progress'] } })
    expect(sw.status, await sw.clone().text()).toBe(200)
    expect(await get(cookie, x.id, ops.id)).toMatchObject({ statusId: s['To do'] })

    const home = await createIssue(cookie, { title: 'H', statusId: ids.done })
    const mv = await api(`/api/issues/${home.id}/move-to-project`, {
      ...send('POST', { projectId: ops.id, statusMap: { [ids.done]: s['In progress'] } }),
      cookie,
    })
    expect(mv.status, await mv.clone().text()).toBe(200)
    expect(await get(cookie, home.id, ops.id)).toMatchObject({ statusId: s['In progress'] })
    await expectWorkflowsConsistent()
  })
})

describe('E19: concurrency', () => {
  it('E19: saving transitions while issues are PATCHed and bulk-edited -> only 200 or 400, and I20 to I23 hold', async () => {
    const { cookie } = await signUp()
    const wid = await defaultWorkflowId()
    const made: Issue[] = []
    for (let n = 0; n < 6; n++) made.push(await createIssue(cookie, { title: `I${n}` }))
    const lists = [
      [pair(ids.todo, ids.in_progress), pair(ids.in_progress, ids.done), pair(ids.done, ids.todo)],
      [],
      [pair(ids.todo, ids.done), pair(ids.done, ids.in_progress), pair(ids.in_progress, ids.todo)],
    ]
    const targets = [ids.todo, ids.in_progress, ids.done]
    const calls: Promise<Response>[] = []
    for (let round = 0; round < 6; round++) {
      calls.push(setTransitions(cookie, wid, { enforce: round % 4 !== 3, transitions: lists[round % lists.length] }))
      for (const [n, i] of made.entries()) calls.push(patch(cookie, i.id, { statusId: targets[(round + n) % 3] }))
      calls.push(bulk(cookie, { ids: made.slice(0, 3).map((i) => i.id), statusId: targets[round % 3] }))
    }
    const results = await Promise.all(calls)
    for (const res of results) expect([200, 400], await res.clone().text()).toContain(res.status)
    expect(results.some((r) => r.status === 200)).toBe(true)
    await expectWorkflowsConsistent()
  }, 60_000)
})
