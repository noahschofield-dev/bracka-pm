// Transitions API: E2 to E9 of the "Workflow transitions (phase 2)" spec.
import { sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { Workflow } from '../../shared/workflow.ts'
import { db } from '../db/index.ts'
import { api, body, closeDatabase, defaultStatusIds, defaultWorkflowId, resetDatabase, signUp } from '../test/helpers.ts'
import { createIssue, send, type ErrBody } from '../test/tree-helpers.ts'
import { addStatus, createWorkflow, expectWorkflowsConsistent, getWorkflow, setTransitions, statusIdsByName } from '../test/workflow-helpers.ts'

let ids: Awaited<ReturnType<typeof defaultStatusIds>>
beforeEach(async () => {
  await resetDatabase()
  ids = await defaultStatusIds()
})
afterAll(closeDatabase)

const UNKNOWN = '00000000-0000-4000-8000-000000000000'
const pair = (fromId: string, toId: string) => ({ fromId, toId })

async function expect400(res: Response, field: string | undefined, error: string) {
  expect(res.status).toBe(400)
  const b = await body<ErrBody>(res)
  expect(b.error).toBe(error)
  expect(b.field).toBe(field)
}

async function save(cookie: string, workflowId: string, payload: Record<string, unknown>): Promise<Workflow> {
  const res = await setTransitions(cookie, workflowId, payload)
  expect(res.status, await res.clone().text()).toBe(200)
  return (await body<{ workflow: Workflow }>(res)).workflow
}

describe('happy path', () => {
  it('a new workflow has the rule off and no transitions; saving shows them in GET and the list', async () => {
    const { cookie } = await signUp()
    const wid = await defaultWorkflowId()
    const before = await getWorkflow(cookie, wid)
    expect(before).toMatchObject({ enforceTransitions: false, transitions: [] })
    const out = await save(cookie, wid, { enforce: true, transitions: [pair(ids.todo, ids.in_progress)] })
    expect(out.enforceTransitions).toBe(true)
    expect(out.transitions).toEqual([pair(ids.todo, ids.in_progress)])
    expect(await getWorkflow(cookie, wid)).toMatchObject({ enforceTransitions: true, transitions: [pair(ids.todo, ids.in_progress)] })
    const list = await body<{ workflows: Workflow[] }>(await api('/api/workflows', { cookie }))
    expect(list.workflows[0].transitions).toEqual([pair(ids.todo, ids.in_progress)])
    await expectWorkflowsConsistent()
  })
})

describe('E2: authentication and ids', () => {
  it('E2: no session -> 401', async () => {
    const res = await api(`/api/workflows/${await defaultWorkflowId()}/transitions`, send('PUT', { enforce: true, transitions: [] }))
    expect(res.status).toBe(401)
    await expectWorkflowsConsistent()
  })

  it('E2: an unknown or malformed workflow id -> 404', async () => {
    const { cookie } = await signUp()
    for (const id of [UNKNOWN, 'not-a-uuid']) {
      const res = await setTransitions(cookie, id, { enforce: true, transitions: [] })
      expect(res.status, id).toBe(404)
      expect((await body<ErrBody>(res)).error).toBe('Not found')
    }
    await expectWorkflowsConsistent()
  })
})

describe('E3: body validation', () => {
  it('E3: bad bodies -> 400 with the spec messages, nothing changed', async () => {
    const { cookie } = await signUp()
    const wid = await defaultWorkflowId()
    await save(cookie, wid, { enforce: false, transitions: [pair(ids.todo, ids.done)] })
    const unchanged = async () =>
      expect(await getWorkflow(cookie, wid)).toMatchObject({ enforceTransitions: false, transitions: [pair(ids.todo, ids.done)] })

    await expect400(await setTransitions(cookie, wid, { transitions: [] }), 'enforce', 'enforce must be true or false')
    await expect400(await setTransitions(cookie, wid, { enforce: 'yes', transitions: [] }), 'enforce', 'enforce must be true or false')
    await expect400(await setTransitions(cookie, wid, { enforce: true }), 'transitions', 'transitions must be a list')
    await expect400(await setTransitions(cookie, wid, { enforce: true, transitions: 'x' }), 'transitions', 'transitions must be a list')
    await expect400(
      await setTransitions(cookie, wid, { enforce: true, transitions: [{ fromId: 'nope', toId: ids.done }] }),
      'transitions',
      'Invalid status id',
    )
    await expect400(
      await setTransitions(cookie, wid, { enforce: true, transitions: [{ fromId: ids.todo }] }),
      'transitions',
      'Invalid status id',
    )
    await expect400(
      await setTransitions(cookie, wid, { enforce: true, transitions: [pair(ids.todo, ids.todo)] }),
      'transitions',
      'A transition needs two different statuses.',
    )
    await unchanged()
    await expectWorkflowsConsistent()
  })

  it('E3: invalid JSON -> 400', async () => {
    const { cookie } = await signUp()
    const wid = await defaultWorkflowId()
    const res = await api(`/api/workflows/${wid}/transitions`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: '{not json',
      cookie,
    })
    expect(res.status).toBe(400)
    expect(typeof (await body<ErrBody>(res)).error).toBe('string')
    expect(await getWorkflow(cookie, wid)).toMatchObject({ enforceTransitions: false, transitions: [] })
  })
})

describe('E4: statuses that do not belong', () => {
  const message = 'The statuses of this workflow have changed. Check the transitions and try again.'

  it('E4: unknown status, status of another workflow, or a deleted status -> 400 on transitions, nothing changed', async () => {
    const { cookie } = await signUp()
    const wid = await defaultWorkflowId()
    const other = await createWorkflow(cookie, { name: 'Other' })
    const otherIds = await statusIdsByName(other.id)
    await save(cookie, wid, { enforce: true, transitions: [pair(ids.todo, ids.done)] })

    await expect400(await setTransitions(cookie, wid, { enforce: false, transitions: [pair(ids.todo, UNKNOWN)] }), 'transitions', message)
    await expect400(await setTransitions(cookie, wid, { enforce: false, transitions: [pair(ids.todo, otherIds['Done'])] }), 'transitions', message)
    await expect400(await setTransitions(cookie, wid, { enforce: false, transitions: [pair(otherIds['To do'], otherIds['Done'])] }), 'transitions', message)

    const extra = (await addStatus(cookie, wid, { name: 'Review', category: 'in_progress' })).statuses.find((s) => s.name === 'Review')!
    expect((await api(`/api/workflows/${wid}/statuses/${extra.id}`, { ...send('DELETE'), cookie })).status).toBe(200)
    await expect400(await setTransitions(cookie, wid, { enforce: false, transitions: [pair(ids.todo, extra.id)] }), 'transitions', message)

    expect(await getWorkflow(cookie, wid)).toMatchObject({ enforceTransitions: true, transitions: [pair(ids.todo, ids.done)] })
    expect((await getWorkflow(cookie, other.id)).transitions).toEqual([])
    await expectWorkflowsConsistent()
  })
})

describe('E5: duplicates and order', () => {
  it('E5: the same pair twice is stored once; the response lists pairs in matrix order', async () => {
    const { cookie } = await signUp()
    const wid = await defaultWorkflowId()
    const out = await save(cookie, wid, {
      enforce: true,
      transitions: [
        pair(ids.done, ids.todo),
        pair(ids.in_progress, ids.done),
        pair(ids.todo, ids.done),
        pair(ids.todo, ids.in_progress),
        pair(ids.todo, ids.done),
        pair(ids.done, ids.todo),
      ],
    })
    expect(out.transitions).toEqual([
      pair(ids.todo, ids.in_progress),
      pair(ids.todo, ids.done),
      pair(ids.in_progress, ids.done),
      pair(ids.done, ids.todo),
    ])
    await expectWorkflowsConsistent()
  })
})

describe('E6: replace, keep, empty', () => {
  it('E6: saving replaces the whole list', async () => {
    const { cookie } = await signUp()
    const wid = await defaultWorkflowId()
    await save(cookie, wid, { enforce: true, transitions: [pair(ids.todo, ids.in_progress), pair(ids.in_progress, ids.done)] })
    const out = await save(cookie, wid, { enforce: true, transitions: [pair(ids.done, ids.todo)] })
    expect(out.transitions).toEqual([pair(ids.done, ids.todo)])
    await expectWorkflowsConsistent()
  })

  it('E6: enforce false keeps the list it was sent', async () => {
    const { cookie } = await signUp()
    const wid = await defaultWorkflowId()
    const out = await save(cookie, wid, { enforce: false, transitions: [pair(ids.todo, ids.done)] })
    expect(out).toMatchObject({ enforceTransitions: false, transitions: [pair(ids.todo, ids.done)] })
    expect(await getWorkflow(cookie, wid)).toMatchObject({ enforceTransitions: false, transitions: [pair(ids.todo, ids.done)] })
    await expectWorkflowsConsistent()
  })

  it('E6: an empty list with enforce true -> 200 and an empty list', async () => {
    const { cookie } = await signUp()
    const wid = await defaultWorkflowId()
    await save(cookie, wid, { enforce: true, transitions: [pair(ids.todo, ids.done)] })
    const out = await save(cookie, wid, { enforce: true, transitions: [] })
    expect(out).toMatchObject({ enforceTransitions: true, transitions: [] })
    await expectWorkflowsConsistent()
  })
})

describe('E7: copy', () => {
  it('E7: copying an enforced workflow copies the rule and the moves onto the new statuses; edits to the copy leave the source alone', async () => {
    const { cookie } = await signUp()
    const wid = await defaultWorkflowId()
    await save(cookie, wid, { enforce: true, transitions: [pair(ids.todo, ids.in_progress), pair(ids.in_progress, ids.done), pair(ids.done, ids.todo)] })
    const copy = await createWorkflow(cookie, { name: 'Copy', copyFromId: wid })
    const c = await statusIdsByName(copy.id)
    expect(copy.enforceTransitions).toBe(true)
    expect(copy.transitions).toEqual([pair(c['To do'], c['In progress']), pair(c['In progress'], c['Done']), pair(c['Done'], c['To do'])])
    for (const t of copy.transitions) {
      expect(Object.values(ids)).not.toContain(t.fromId)
      expect(Object.values(ids)).not.toContain(t.toId)
    }
    await save(cookie, copy.id, { enforce: false, transitions: [] })
    expect(await getWorkflow(cookie, wid)).toMatchObject({
      enforceTransitions: true,
      transitions: [pair(ids.todo, ids.in_progress), pair(ids.in_progress, ids.done), pair(ids.done, ids.todo)],
    })
    await expectWorkflowsConsistent()
  })

  it('E7: a copy of a workflow that has a saved list but the rule off keeps the list and the rule off', async () => {
    const { cookie } = await signUp()
    const wid = await defaultWorkflowId()
    await save(cookie, wid, { enforce: false, transitions: [pair(ids.todo, ids.done)] })
    const copy = await createWorkflow(cookie, { name: 'Copy', copyFromId: wid })
    const c = await statusIdsByName(copy.id)
    expect(copy).toMatchObject({ enforceTransitions: false, transitions: [pair(c['To do'], c['Done'])] })
  })

  it('E7: a workflow without copyFromId has the rule off and no transitions', async () => {
    const { cookie } = await signUp()
    const w = await createWorkflow(cookie, { name: 'Fresh' })
    expect(w).toMatchObject({ enforceTransitions: false, transitions: [] })
    expect(await getWorkflow(cookie, w.id)).toMatchObject({ enforceTransitions: false, transitions: [] })
    await expectWorkflowsConsistent()
  })
})

describe('E8: status edits', () => {
  it('E8: a new status has no transitions; rename, reorder, recolour and category change keep them', async () => {
    const { cookie } = await signUp()
    const wid = await defaultWorkflowId()
    const list = [pair(ids.todo, ids.in_progress), pair(ids.in_progress, ids.done), pair(ids.done, ids.todo)]
    await save(cookie, wid, { enforce: true, transitions: list })

    const added = await addStatus(cookie, wid, { name: 'Review', category: 'in_progress' })
    const review = added.statuses.find((s) => s.name === 'Review')!
    expect(added.transitions).toEqual(list)
    expect(added.transitions.some((t) => t.fromId === review.id || t.toId === review.id)).toBe(false)

    const edit = async (payload: Record<string, unknown>) => {
      const res = await api(`/api/workflows/${wid}/statuses/${review.id}`, { ...send('PATCH', payload), cookie })
      expect(res.status, await res.clone().text()).toBe(200)
      return (await body<{ workflow: Workflow }>(res)).workflow
    }
    expect((await edit({ name: 'Code review' })).transitions).toEqual(list)
    expect((await edit({ color: '#ff0000' })).transitions).toEqual(list)
    expect((await edit({ position: 0 })).transitions.map((t) => [t.fromId, t.toId]).sort()).toEqual(list.map((t) => [t.fromId, t.toId]).sort())
    expect((await edit({ category: 'todo' })).transitions).toHaveLength(3)
    expect(await getWorkflow(cookie, wid)).toMatchObject({ enforceTransitions: true })
    await expectWorkflowsConsistent()
  })
})

describe('E9: deletes', () => {
  it('E9: deleting a status removes its transitions and keeps the others', async () => {
    const { cookie } = await signUp()
    const wid = await defaultWorkflowId()
    const review = (await addStatus(cookie, wid, { name: 'Review', category: 'in_progress' })).statuses.find((s) => s.name === 'Review')!
    await save(cookie, wid, {
      enforce: true,
      transitions: [pair(ids.todo, review.id), pair(review.id, ids.done), pair(ids.todo, ids.done), pair(ids.done, ids.todo)],
    })
    const res = await api(`/api/workflows/${wid}/statuses/${review.id}`, { ...send('DELETE'), cookie })
    expect(res.status).toBe(200)
    expect((await body<{ workflow: Workflow }>(res)).workflow.transitions).toEqual([pair(ids.todo, ids.done), pair(ids.done, ids.todo)])
    await expectWorkflowsConsistent()
  })

  it('E9: deleting a workflow removes its transitions and leaves other workflows alone', async () => {
    const { cookie } = await signUp()
    const wid = await defaultWorkflowId()
    await save(cookie, wid, { enforce: true, transitions: [pair(ids.todo, ids.done)] })
    const copy = await createWorkflow(cookie, { name: 'Copy', copyFromId: wid })
    const res = await api(`/api/workflows/${copy.id}`, { ...send('DELETE'), cookie })
    expect(res.status).toBe(200)
    const count = await db.execute<{ n: number }>(sql`select count(*)::int as n from workflow_transition`)
    expect(count.rows[0].n).toBe(1)
    expect((await getWorkflow(cookie, wid)).transitions).toEqual([pair(ids.todo, ids.done)])
    await expectWorkflowsConsistent()
  })

  it('E9: deleting a status that has items with a replacement removes its transitions', async () => {
    const { cookie } = await signUp()
    const wid = await defaultWorkflowId()
    const review = (await addStatus(cookie, wid, { name: 'Review', category: 'in_progress' })).statuses.find((s) => s.name === 'Review')!
    await createIssue(cookie, { title: 'A', statusId: review.id })
    await save(cookie, wid, { enforce: true, transitions: [pair(ids.todo, review.id), pair(review.id, ids.done)] })
    const res = await api(`/api/workflows/${wid}/statuses/${review.id}?replaceWith=${ids.todo}`, { ...send('DELETE'), cookie })
    expect(res.status).toBe(200)
    expect((await getWorkflow(cookie, wid)).transitions).toEqual([])
    await expectWorkflowsConsistent()
  })
})
