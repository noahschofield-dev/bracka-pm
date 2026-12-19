// Workflows API: E4 to E16 of the "Workflows and custom statuses (phase 1)" spec.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { Issue } from '../../shared/issue.ts'
import type { Workflow } from '../../shared/workflow.ts'
import { pool } from '../db/index.ts'
import { api, body, closeDatabase, defaultStatusIds, defaultWorkflowId, resetDatabase, signUp } from '../test/helpers.ts'
import { archiveProject, createProject } from '../test/project-helpers.ts'
import { createIssue, listIssues, send, type ErrBody } from '../test/tree-helpers.ts'
import { addStatus, createWorkflow, expectWorkflowsConsistent, getWorkflow, statusIdsByName } from '../test/workflow-helpers.ts'

beforeEach(resetDatabase)
afterAll(closeDatabase)

const UNKNOWN = '00000000-0000-4000-8000-000000000000'
const wf = (cookie: string, method: string, path: string, payload?: unknown) =>
  api(`/api/workflows${path}`, { ...send(method, payload), cookie })

async function expect400(res: Response, field: string | undefined, error: string) {
  expect(res.status).toBe(400)
  const b = await body<ErrBody>(res)
  expect(b.error).toBe(error)
  expect(b.field).toBe(field)
}

const statusNames = (w: Workflow) => w.statuses.map((s) => s.name)
const positions = (w: Workflow) => w.statuses.map((s) => s.position)

describe('E4: authentication', () => {
  it('E4: no session gives 401 on every route', async () => {
    const routes: [string, string][] = [
      ['GET', ''],
      ['GET', `/${UNKNOWN}`],
      ['POST', ''],
      ['PATCH', `/${UNKNOWN}`],
      ['DELETE', `/${UNKNOWN}`],
      ['POST', `/${UNKNOWN}/statuses`],
      ['PATCH', `/${UNKNOWN}/statuses/${UNKNOWN}`],
      ['DELETE', `/${UNKNOWN}/statuses/${UNKNOWN}`],
    ]
    for (const [method, path] of routes) {
      const res = await api(`/api/workflows${path}`, send(method, method === 'GET' || method === 'DELETE' ? undefined : { name: 'x' }))
      expect(res.status, `${method} ${path}`).toBe(401)
    }
    for (const [method, path] of [
      ['GET', `/api/projects/${UNKNOWN}/status-usage`],
      ['POST', `/api/projects/${UNKNOWN}/workflow`],
    ]) {
      expect((await api(path, send(method, method === 'POST' ? {} : undefined))).status).toBe(401)
    }
    await expectWorkflowsConsistent()
  })
})

describe('happy path', () => {
  it('lists the default workflow first with counts, then by name', async () => {
    const { cookie } = await signUp()
    await createWorkflow(cookie, { name: 'Zeta' })
    await createWorkflow(cookie, { name: 'alpha' })
    const res = await wf(cookie, 'GET', '')
    expect(res.status).toBe(200)
    const { workflows } = await body<{ workflows: Workflow[] }>(res)
    expect(workflows.map((w) => w.name)).toEqual(['Default', 'alpha', 'Zeta'])
    expect(workflows[0]).toMatchObject({ isDefault: true, projectCount: 1 })
    expect(workflows[0].statuses.map((s) => [s.name, s.category, s.position, s.issueCount])).toEqual([
      ['To do', 'todo', 0, 0],
      ['In progress', 'in_progress', 1, 0],
      ['Done', 'done', 2, 0],
    ])
    expect(workflows[1]).toMatchObject({ isDefault: false, projectCount: 0 })
    await expectWorkflowsConsistent()
  })

  it('GET /:id returns one workflow with issue counts per status', async () => {
    const { cookie } = await signUp()
    const ids = await defaultStatusIds()
    await createIssue(cookie, { title: 'A' })
    await createIssue(cookie, { title: 'B', statusId: ids.done })
    const w = await getWorkflow(cookie, await defaultWorkflowId())
    expect(w.statuses.map((s) => s.issueCount)).toEqual([1, 0, 1])
    expect(w.projectCount).toBe(1)
    await expectWorkflowsConsistent()
  })
})

describe('E5: names', () => {
  it('E5: blank or 51-character workflow name, or a duplicate in another case -> 400 name', async () => {
    const { cookie } = await signUp()
    await expect400(await wf(cookie, 'POST', '', { name: '   ' }), 'name', 'Name is required')
    await expect400(await wf(cookie, 'POST', '', {}), 'name', 'Name is required')
    await expect400(await wf(cookie, 'POST', '', { name: 'x'.repeat(51) }), 'name', 'Name must be 50 characters or fewer')
    expect((await wf(cookie, 'POST', '', { name: 'x'.repeat(50) })).status).toBe(201)
    await expect400(await wf(cookie, 'POST', '', { name: 'DEFAULT' }), 'name', 'A workflow named "DEFAULT" already exists.')
    const other = await createWorkflow(cookie, { name: 'Other' })
    await expect400(await wf(cookie, 'PATCH', `/${other.id}`, { name: 'default' }), 'name', 'A workflow named "default" already exists.')
    await expectWorkflowsConsistent()
  })

  it('E5: renaming a workflow to its own name in another case -> 200', async () => {
    const { cookie } = await signUp()
    const w = await createWorkflow(cookie, { name: 'Support' })
    const res = await wf(cookie, 'PATCH', `/${w.id}`, { name: 'SUPPORT' })
    expect(res.status).toBe(200)
    expect((await body<{ workflow: Workflow }>(res)).workflow.name).toBe('SUPPORT')
  })

  it('E5: status names: blank, 51 characters, duplicate in another case -> 400 name; renaming to its own name in another case -> 200', async () => {
    const { cookie } = await signUp()
    const id = await defaultWorkflowId()
    const base = { category: 'in_progress', color: '#112233' }
    await expect400(await wf(cookie, 'POST', `/${id}/statuses`, { ...base, name: ' ' }), 'name', 'Name is required')
    await expect400(await wf(cookie, 'POST', `/${id}/statuses`, { ...base, name: 'x'.repeat(51) }), 'name', 'Name must be 50 characters or fewer')
    await expect400(await wf(cookie, 'POST', `/${id}/statuses`, { ...base, name: 'done' }), 'name', 'A status named "done" already exists in this workflow.')
    const ids = await statusIdsByName(id)
    await expect400(await wf(cookie, 'PATCH', `/${id}/statuses/${ids['In progress']}`, { name: 'DONE' }), 'name', 'A status named "DONE" already exists in this workflow.')
    expect((await wf(cookie, 'PATCH', `/${id}/statuses/${ids['In progress']}`, { name: 'IN PROGRESS' })).status).toBe(200)
    await expectWorkflowsConsistent()
  })

  it('E5: the same status name in two workflows is allowed', async () => {
    const { cookie } = await signUp()
    const w = await createWorkflow(cookie, { name: 'Second' })
    const after = await addStatus(cookie, w.id, { name: 'Review', category: 'in_progress' })
    const again = await addStatus(cookie, await defaultWorkflowId(), { name: 'Review', category: 'in_progress' })
    expect(statusNames(after)).toContain('Review')
    expect(statusNames(again)).toContain('Review')
    await expectWorkflowsConsistent()
  })

  it('E5: the name is trimmed', async () => {
    const { cookie } = await signUp()
    expect((await createWorkflow(cookie, { name: '  Padded  ' })).name).toBe('Padded')
  })
})

describe('E6: create and copy', () => {
  it('E6: without copyFromId -> the three starter statuses', async () => {
    const { cookie } = await signUp()
    const w = await createWorkflow(cookie, { name: 'Fresh' })
    expect(w.isDefault).toBe(false)
    expect(w.projectCount).toBe(0)
    expect(w.statuses.map((s) => [s.name, s.category, s.color, s.position])).toEqual([
      ['To do', 'todo', '#475569', 0],
      ['In progress', 'in_progress', '#2563eb', 1],
      ['Done', 'done', '#16a34a', 2],
    ])
    await expectWorkflowsConsistent()
  })

  it('E6: as a copy -> same statuses with new ids, and later edits never touch the source', async () => {
    const { cookie } = await signUp()
    const srcId = await defaultWorkflowId()
    await addStatus(cookie, srcId, { name: 'Review', category: 'in_progress', color: '#AA00BB', position: 1 })
    const source = await getWorkflow(cookie, srcId)
    const copy = await createWorkflow(cookie, { name: 'Copy', copyFromId: srcId })
    expect(copy.isDefault).toBe(false)
    expect(copy.statuses.map((s) => [s.name, s.category, s.color, s.position])).toEqual(
      source.statuses.map((s) => [s.name, s.category, s.color, s.position]),
    )
    expect(copy.statuses.some((s) => source.statuses.some((o) => o.id === s.id))).toBe(false)
    expect(copy.statuses.every((s) => s.issueCount === 0)).toBe(true)

    const ids = await statusIdsByName(copy.id)
    await wf(cookie, 'PATCH', `/${copy.id}/statuses/${ids['Review']}`, { name: 'Changed', color: '#000000' })
    await wf(cookie, 'DELETE', `/${copy.id}/statuses/${ids['In progress']}`)
    expect(await getWorkflow(cookie, srcId)).toEqual(source)
    await expectWorkflowsConsistent()
  })

  it('E6: unknown source -> 400 copyFromId', async () => {
    const { cookie } = await signUp()
    await expect400(await wf(cookie, 'POST', '', { name: 'X', copyFromId: UNKNOWN }), 'copyFromId', 'Workflow not found')
    await expectWorkflowsConsistent()
  })
})

describe('E7: delete and rename workflows', () => {
  it('E7: the default can not be deleted, also after renaming it', async () => {
    const { cookie } = await signUp()
    const id = await defaultWorkflowId()
    await expect400(await wf(cookie, 'DELETE', `/${id}`), undefined, `Can't delete "Default" because it's the default workflow.`)
    const renamed = await wf(cookie, 'PATCH', `/${id}`, { name: 'Standard' })
    expect(renamed.status).toBe(200)
    expect((await body<{ workflow: Workflow }>(renamed)).workflow).toMatchObject({ name: 'Standard', isDefault: true })
    await expect400(await wf(cookie, 'DELETE', `/${id}`), undefined, `Can't delete "Standard" because it's the default workflow.`)
    await expectWorkflowsConsistent()
  })

  it('E7: editing the default workflow statuses -> 200 and it stays the default', async () => {
    const { cookie } = await signUp()
    const id = await defaultWorkflowId()
    const w = await addStatus(cookie, id, { name: 'Review', category: 'in_progress' })
    expect(w.isDefault).toBe(true)
    expect(await defaultWorkflowId()).toBe(id)
  })

  it('E7: used only by an archived project -> 400 naming it; unused -> 200 and its statuses are gone', async () => {
    const { cookie } = await signUp()
    const w = await createWorkflow(cookie, { name: 'Support flow' })
    const p = await createProject(cookie, { name: 'Support', key: 'SUP', workflowId: w.id })
    await archiveProject(cookie, p.id)
    await expect400(
      await wf(cookie, 'DELETE', `/${w.id}`),
      undefined,
      `Can't delete "Support flow": it's used by Support (archived). Switch them to another workflow first.`,
    )
    expect((await wf(cookie, 'GET', `/${w.id}`)).status).toBe(200)

    const spare = await createWorkflow(cookie, { name: 'Spare' })
    const res = await wf(cookie, 'DELETE', `/${spare.id}`)
    expect(res.status).toBe(200)
    expect(await body(res)).toEqual({ ok: true })
    expect((await wf(cookie, 'GET', `/${spare.id}`)).status).toBe(404)
    expect(Object.keys(await statusIdsByName(spare.id))).toEqual([])
    await expectWorkflowsConsistent()
  })

  it('E7: used by several projects -> 400 listing them', async () => {
    const { cookie } = await signUp()
    const w = await createWorkflow(cookie, { name: 'Shared' })
    await createProject(cookie, { name: 'Operations', key: 'OPS', workflowId: w.id })
    await createProject(cookie, { name: 'Support', key: 'SUP', workflowId: w.id })
    const res = await wf(cookie, 'DELETE', `/${w.id}`)
    expect(res.status).toBe(400)
    const b = await body<ErrBody>(res)
    expect(b.error).toContain('Operations')
    expect(b.error).toContain('Support')
  })
})

describe('E8: not found', () => {
  it('E8: unknown or malformed ids, and a status under another workflow -> 404', async () => {
    const { cookie } = await signUp()
    const a = await createWorkflow(cookie, { name: 'A' })
    const b = await createWorkflow(cookie, { name: 'B' })
    const bStatus = (await statusIdsByName(b.id))['To do']
    const aStatus = (await statusIdsByName(a.id))['To do']
    const cases: [string, string, unknown?][] = [
      ['GET', `/${UNKNOWN}`],
      ['GET', '/not-a-uuid'],
      ['PATCH', `/${UNKNOWN}`, { name: 'x' }],
      ['PATCH', '/nope', { name: 'x' }],
      ['DELETE', `/${UNKNOWN}`],
      ['DELETE', '/nope'],
      ['POST', `/${UNKNOWN}/statuses`, { name: 'x', category: 'todo', color: '#000000' }],
      ['POST', '/nope/statuses', { name: 'x', category: 'todo', color: '#000000' }],
      ['PATCH', `/${a.id}/statuses/${UNKNOWN}`, { name: 'x' }],
      ['PATCH', `/${a.id}/statuses/nope`, { name: 'x' }],
      ['PATCH', `/${a.id}/statuses/${bStatus}`, { name: 'x' }],
      ['DELETE', `/${a.id}/statuses/${bStatus}`],
      ['DELETE', `/${a.id}/statuses/${UNKNOWN}`],
      ['DELETE', `/${UNKNOWN}/statuses/${aStatus}`],
    ]
    for (const [method, path, payload] of cases) {
      const res = await wf(cookie, method, path, payload)
      expect(res.status, `${method} ${path}`).toBe(404)
      expect(await body(res)).toMatchObject({ error: 'Not found' })
    }
    await expectWorkflowsConsistent()
  })
})

describe('E9: bad input', () => {
  it('E9: bad category, colour, position, empty PATCH, invalid JSON -> 400 with the message', async () => {
    const { cookie } = await signUp()
    const id = await defaultWorkflowId()
    const ids = await statusIdsByName(id)
    const ok = { name: 'Review', category: 'in_progress', color: '#112233' }
    await expect400(await wf(cookie, 'POST', `/${id}/statuses`, { ...ok, category: 'blocked' }), 'category', 'Unknown category')
    await expect400(await wf(cookie, 'POST', `/${id}/statuses`, { ...ok, color: 'red' }), 'color', 'Color must be a hex value like #4f46e5')
    await expect400(await wf(cookie, 'POST', `/${id}/statuses`, { ...ok, color: '#12345' }), 'color', 'Color must be a hex value like #4f46e5')
    await expect400(await wf(cookie, 'POST', `/${id}/statuses`, { ...ok, position: 4 }), 'position', 'Position is out of range')
    await expect400(await wf(cookie, 'POST', `/${id}/statuses`, { ...ok, position: -1 }), 'position', 'Position is out of range')
    await expect400(await wf(cookie, 'PATCH', `/${id}/statuses/${ids['Done']}`, { position: 3 }), 'position', 'Position is out of range')
    await expect400(await wf(cookie, 'PATCH', `/${id}/statuses/${ids['Done']}`, { category: 'x' }), 'category', 'Unknown category')
    await expect400(await wf(cookie, 'PATCH', `/${id}/statuses/${ids['Done']}`, { color: 'blue' }), 'color', 'Color must be a hex value like #4f46e5')
    const empty = await wf(cookie, 'PATCH', `/${id}/statuses/${ids['Done']}`, {})
    expect(empty.status).toBe(400)
    expect((await body<ErrBody>(empty)).error).toBe('Nothing to update')
    for (const [path, method] of [
      ['', 'POST'],
      [`/${id}`, 'PATCH'],
      [`/${id}/statuses`, 'POST'],
      [`/${id}/statuses/${ids['Done']}`, 'PATCH'],
    ]) {
      const res = await api(`/api/workflows${path}`, { method, body: '{not json', cookie })
      expect(res.status, `${method} ${path}`).toBe(400)
    }
    await expectWorkflowsConsistent()
  })

  it('E9: colours are stored in lower case', async () => {
    const { cookie } = await signUp()
    const w = await addStatus(cookie, await defaultWorkflowId(), { name: 'Review', category: 'in_progress', color: '#ABCDEF' })
    expect(w.statuses.find((s) => s.name === 'Review')!.color).toBe('#abcdef')
  })
})

describe('E10: positions', () => {
  it('E10: adding at a position, and moving first to last and back -> positions are 0 to n-1', async () => {
    const { cookie } = await signUp()
    const w = await createWorkflow(cookie, { name: 'Flow' })
    const added = await addStatus(cookie, w.id, { name: 'Review', category: 'in_progress', position: 1 })
    expect(statusNames(added)).toEqual(['To do', 'Review', 'In progress', 'Done'])
    expect(positions(added)).toEqual([0, 1, 2, 3])
    const atStart = await addStatus(cookie, w.id, { name: 'Backlog', category: 'todo', position: 0 })
    expect(statusNames(atStart)).toEqual(['Backlog', 'To do', 'Review', 'In progress', 'Done'])
    const atEnd = await addStatus(cookie, w.id, { name: 'Archived', category: 'done', position: 5 })
    expect(statusNames(atEnd).at(-1)).toBe('Archived')
    expect(positions(atEnd)).toEqual([0, 1, 2, 3, 4, 5])

    const ids = await statusIdsByName(w.id)
    const toLast = await wf(cookie, 'PATCH', `/${w.id}/statuses/${ids['Backlog']}`, { position: 5 })
    const afterLast = (await body<{ workflow: Workflow }>(toLast)).workflow
    expect(statusNames(afterLast)).toEqual(['To do', 'Review', 'In progress', 'Done', 'Archived', 'Backlog'])
    expect(positions(afterLast)).toEqual([0, 1, 2, 3, 4, 5])
    const back = await wf(cookie, 'PATCH', `/${w.id}/statuses/${ids['Backlog']}`, { position: 0 })
    const afterBack = (await body<{ workflow: Workflow }>(back)).workflow
    expect(statusNames(afterBack)).toEqual(['Backlog', 'To do', 'Review', 'In progress', 'Done', 'Archived'])
    expect(positions(afterBack)).toEqual([0, 1, 2, 3, 4, 5])
    await expectWorkflowsConsistent()
  })

  it('E10: deleting a status closes the gap', async () => {
    const { cookie } = await signUp()
    const w = await createWorkflow(cookie, { name: 'Flow' })
    await addStatus(cookie, w.id, { name: 'Review', category: 'in_progress' })
    const ids = await statusIdsByName(w.id)
    const res = await wf(cookie, 'DELETE', `/${w.id}/statuses/${ids['In progress']}`)
    expect(res.status).toBe(200)
    const after = (await body<{ workflow: Workflow }>(res)).workflow
    expect(statusNames(after)).toEqual(['To do', 'Done', 'Review'])
    expect(positions(after)).toEqual([0, 1, 2])
    await expectWorkflowsConsistent()
  })
})

/** A project on a copy of Default plus a second Done-category status ("Shipped"). */
async function inUse() {
  const { cookie } = await signUp()
  const w = await createWorkflow(cookie, { name: 'Flow' })
  await addStatus(cookie, w.id, { name: 'Shipped', category: 'done' })
  const s = await statusIdsByName(w.id)
  const p = await createProject(cookie, { name: 'Operations', key: 'OPS', workflowId: w.id })
  const mk = (title: string, statusId: string) => createIssue(cookie, { title, projectId: p.id, statusId })
  return { cookie, w, s, p, mk }
}

const dbIssue = async (cookie: string, projectId: string, id: string): Promise<Issue> =>
  (await listIssues(cookie, projectId)).find((i) => i.id === id)!

describe('E11: changing a category', () => {
  it('E11: to Done -> items get completedAt; from Done -> cleared; updatedAt unchanged; roll-ups follow', async () => {
    const { cookie, w, s, p, mk } = await inUse()
    const epic = await mk('Epic', s['To do'])
    const child = await createIssue(cookie, { title: 'Child', projectId: p.id, parentId: epic.id, statusId: s['In progress'] })
    const before = await dbIssue(cookie, p.id, child.id)
    expect(before.completedAt).toBeNull()
    expect((await dbIssue(cookie, p.id, epic.id)).rollup).toMatchObject({ done: 0, total: 1 })

    const toDone = await wf(cookie, 'PATCH', `/${w.id}/statuses/${s['In progress']}`, { category: 'done' })
    expect(toDone.status).toBe(200)
    const doneChild = await dbIssue(cookie, p.id, child.id)
    expect(doneChild.completedAt).not.toBeNull()
    expect(doneChild.statusCategory).toBe('done')
    expect(doneChild.updatedAt).toBe(before.updatedAt)
    expect((await dbIssue(cookie, p.id, epic.id)).rollup).toMatchObject({ done: 1, total: 1 })
    await expectWorkflowsConsistent()

    const fromDone = await wf(cookie, 'PATCH', `/${w.id}/statuses/${s['In progress']}`, { category: 'todo' })
    expect(fromDone.status).toBe(200)
    const reopened = await dbIssue(cookie, p.id, child.id)
    expect(reopened.completedAt).toBeNull()
    expect(reopened.updatedAt).toBe(before.updatedAt)
    expect((await dbIssue(cookie, p.id, epic.id)).rollup).toMatchObject({ done: 0, total: 1 })
    await expectWorkflowsConsistent()
  })

  it('E11: a Done status changed to another Done-less category clears the date (Shipped -> in progress)', async () => {
    const { cookie, w, s, p, mk } = await inUse()
    const item = await mk('Done item', s['Shipped'])
    expect((await dbIssue(cookie, p.id, item.id)).completedAt).not.toBeNull()
    await wf(cookie, 'PATCH', `/${w.id}/statuses/${s['Shipped']}`, { category: 'in_progress' })
    expect((await dbIssue(cookie, p.id, item.id)).completedAt).toBeNull()
    await expectWorkflowsConsistent()
  })

  it('E11: renaming or recolouring does not touch completedAt or updatedAt', async () => {
    const { cookie, w, s, p, mk } = await inUse()
    const item = await mk('Done item', s['Done'])
    const before = await dbIssue(cookie, p.id, item.id)
    await wf(cookie, 'PATCH', `/${w.id}/statuses/${s['Done']}`, { name: 'Finished', color: '#010101' })
    const after = await dbIssue(cookie, p.id, item.id)
    expect(after.completedAt).toBe(before.completedAt)
    expect(after.updatedAt).toBe(before.updatedAt)
  })
})

describe('E12: the last To do or Done status', () => {
  it('E12: deleting or recategorising the last To do or Done status -> 400, even with replaceWith', async () => {
    const { cookie } = await signUp()
    const id = await defaultWorkflowId()
    const ids = await statusIdsByName(id)
    await expect400(await wf(cookie, 'DELETE', `/${id}/statuses/${ids['To do']}`), undefined, `Can't delete "To do": a workflow needs at least one To do status.`)
    await expect400(
      await wf(cookie, 'DELETE', `/${id}/statuses/${ids['Done']}?replaceWith=${ids['In progress']}`),
      undefined,
      `Can't delete "Done": a workflow needs at least one Done status.`,
    )
    await expect400(
      await wf(cookie, 'PATCH', `/${id}/statuses/${ids['Done']}`, { category: 'in_progress' }),
      'category',
      `Can't change "Done": a workflow needs at least one Done status.`,
    )
    await expect400(
      await wf(cookie, 'PATCH', `/${id}/statuses/${ids['To do']}`, { category: 'done' }),
      'category',
      `Can't change "To do": a workflow needs at least one To do status.`,
    )
    await expectWorkflowsConsistent()
  })

  it('E12: deleting the last In progress status is allowed', async () => {
    const { cookie } = await signUp()
    const w = await createWorkflow(cookie, { name: 'Flow' })
    const ids = await statusIdsByName(w.id)
    const res = await wf(cookie, 'DELETE', `/${w.id}/statuses/${ids['In progress']}`)
    expect(res.status).toBe(200)
    expect(statusNames((await body<{ workflow: Workflow }>(res)).workflow)).toEqual(['To do', 'Done'])
    await expectWorkflowsConsistent()
  })

  it('E12: a second To do status makes the first recategorisable', async () => {
    const { cookie } = await signUp()
    const w = await createWorkflow(cookie, { name: 'Flow' })
    await addStatus(cookie, w.id, { name: 'Backlog', category: 'todo' })
    const ids = await statusIdsByName(w.id)
    expect((await wf(cookie, 'PATCH', `/${w.id}/statuses/${ids['To do']}`, { category: 'in_progress' })).status).toBe(200)
    await expectWorkflowsConsistent()
  })
})

describe('E13 to E15: deleting a status', () => {
  it('E13: in use without a replacement -> 400 with conflicts, nothing changed', async () => {
    const { cookie, w, s, p, mk } = await inUse()
    const a = await mk('A', s['In progress'])
    const b = await mk('B', s['In progress'])
    const res = await wf(cookie, 'DELETE', `/${w.id}/statuses/${s['In progress']}`)
    expect(res.status).toBe(400)
    const b400 = await body<ErrBody>(res)
    expect(b400.error).toBe(`Can't delete "In progress": 2 issues use it. Choose a replacement status.`)
    expect(b400.field).toBe('replaceWith')
    expect(b400.conflicts?.count).toBe(2)
    expect(b400.conflicts?.issues.map((i) => i.key).sort()).toEqual(['OPS-1', 'OPS-2'])
    expect((await dbIssue(cookie, p.id, a.id)).statusId).toBe(s['In progress'])
    expect((await dbIssue(cookie, p.id, b.id)).statusId).toBe(s['In progress'])
    expect(statusNames(await getWorkflow(cookie, w.id))).toContain('In progress')
  })

  it('E13: singular wording for one issue', async () => {
    const { cookie, w, s, mk } = await inUse()
    await mk('A', s['In progress'])
    const res = await wf(cookie, 'DELETE', `/${w.id}/statuses/${s['In progress']}`)
    expect((await body<ErrBody>(res)).error).toBe(`Can't delete "In progress": 1 issue uses it. Choose a replacement status.`)
  })

  it('E14: with a replacement -> every project on the workflow (archived too) moves; Done to Done keeps completedAt, To do to Done sets it', async () => {
    const { cookie, w, s, p, mk } = await inUse()
    const other = await createProject(cookie, { name: 'Support', key: 'SUP', workflowId: w.id })
    const doneItem = await mk('Shipped item', s['Shipped'])
    const doneAt = (await dbIssue(cookie, p.id, doneItem.id)).completedAt
    const todoItem = await createIssue(cookie, { title: 'Todo item', projectId: other.id, statusId: s['In progress'] })
    const inOps = await mk('Progress item', s['In progress'])
    await archiveProject(cookie, other.id)

    const res1 = await wf(cookie, 'DELETE', `/${w.id}/statuses/${s['In progress']}?replaceWith=${s['Done']}`)
    expect(res1.status).toBe(200)
    const a = await dbIssue(cookie, p.id, inOps.id)
    const b = await dbIssue(cookie, other.id, todoItem.id)
    expect([a.statusId, b.statusId]).toEqual([s['Done'], s['Done']])
    expect(a.completedAt).not.toBeNull()
    expect(b.completedAt).not.toBeNull()
    expect(a.updatedAt).toBe(inOps.updatedAt)

    const res2 = await wf(cookie, 'DELETE', `/${w.id}/statuses/${s['Shipped']}?replaceWith=${s['Done']}`)
    expect(res2.status).toBe(200)
    const kept = await dbIssue(cookie, p.id, doneItem.id)
    expect(kept.statusId).toBe(s['Done'])
    expect(kept.completedAt).toBe(doneAt)
    const after = await body<{ workflow: Workflow }>(res2)
    expect(statusNames(after.workflow)).toEqual(['To do', 'Done'])
    expect(positions(after.workflow)).toEqual([0, 1])
    expect(after.workflow.statuses.find((x) => x.name === 'Done')!.issueCount).toBe(3)
    await expectWorkflowsConsistent()
  })

  it('E14: replacing a Done status by a To do status clears completedAt', async () => {
    const { cookie, w, s, p, mk } = await inUse()
    const item = await mk('Item', s['Shipped'])
    expect((await dbIssue(cookie, p.id, item.id)).completedAt).not.toBeNull()
    expect((await wf(cookie, 'DELETE', `/${w.id}/statuses/${s['Shipped']}?replaceWith=${s['To do']}`)).status).toBe(200)
    const after = await dbIssue(cookie, p.id, item.id)
    expect(after.statusId).toBe(s['To do'])
    expect(after.completedAt).toBeNull()
    await expectWorkflowsConsistent()
  })

  it('E15: replaceWith malformed, the status itself, or from another workflow -> 400 replaceWith', async () => {
    const { cookie, w, s, mk } = await inUse()
    const other = await createWorkflow(cookie, { name: 'Elsewhere' })
    const foreign = (await statusIdsByName(other.id))['To do']
    await mk('A', s['In progress'])
    const msg = 'Choose another status in this workflow.'
    const base = `/${w.id}/statuses/${s['In progress']}`
    await expect400(await wf(cookie, 'DELETE', `${base}?replaceWith=nope`), 'replaceWith', msg)
    await expect400(await wf(cookie, 'DELETE', `${base}?replaceWith=${s['In progress']}`), 'replaceWith', msg)
    await expect400(await wf(cookie, 'DELETE', `${base}?replaceWith=${foreign}`), 'replaceWith', msg)
    await expect400(await wf(cookie, 'DELETE', `${base}?replaceWith=${UNKNOWN}`), 'replaceWith', msg)
    expect(statusNames(await getWorkflow(cookie, w.id))).toContain('In progress')
    await expectWorkflowsConsistent()
  })
})

describe('R4: a category change locks the status\'s issues in id order', () => {
  it('R4: while the lowest-id issue is locked elsewhere, the change waits on it and has locked no other issue', async () => {
    const { cookie, w, s, mk } = await inUse()
    const created = await Promise.all(['a', 'b', 'c', 'd', 'e', 'f'].map((t) => mk(t, s['In progress'])))
    const ids = created.map((i) => i.id).sort()
    const holder = await pool.connect()
    let patch: Promise<Response> | undefined
    try {
      await holder.query('begin')
      await holder.query('select id from issue where id = $1 for update', [ids[0]])
      patch = wf(cookie, 'PATCH', `/${w.id}/statuses/${s['In progress']}`, { category: 'done' })
      // Wait until the PATCH is blocked on a row lock.
      let waiting = false
      for (let i = 0; i < 100 && !waiting; i++) {
        const r = await pool.query(
          `select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock' and query ilike '%for update%'`,
        )
        waiting = r.rows.length > 0
        if (!waiting) await new Promise((resolve) => setTimeout(resolve, 50))
      }
      expect(waiting, 'the change should be waiting on the held row').toBe(true)
      // Rows are locked in id order: it is stuck on ids[0], so every other issue is still free.
      const free = await pool.query('select id from issue where status_id = $1 for update skip locked', [s['In progress']])
      expect(free.rows.map((r: { id: string }) => r.id).sort()).toEqual(ids.slice(1))
    } finally {
      await holder.query('rollback')
      holder.release()
    }
    expect((await patch!).status).toBe(200)
    await expectWorkflowsConsistent()
  })
})

describe('E16: concurrency', () => {
  it('E16: two concurrent creates with the same name -> one 201 and one 400 (workflows and statuses)', async () => {
    const { cookie } = await signUp()
    const results = await Promise.all([wf(cookie, 'POST', '', { name: 'Race' }), wf(cookie, 'POST', '', { name: 'race' })])
    expect(results.map((r) => r.status).sort()).toEqual([201, 400])
    const id = await defaultWorkflowId()
    const second = await Promise.all([
      wf(cookie, 'POST', `/${id}/statuses`, { name: 'Review', category: 'in_progress', color: '#112233' }),
      wf(cookie, 'POST', `/${id}/statuses`, { name: 'REVIEW', category: 'in_progress', color: '#112233' }),
    ])
    expect(second.map((r) => r.status).sort()).toEqual([201, 400])
    await expectWorkflowsConsistent()
  })
})
