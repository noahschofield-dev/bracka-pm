// Projects and workflows: E25 to E31 and E34 of the "Workflows and custom statuses (phase 1)" spec.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { Issue } from '../../shared/issue.ts'
import type { Project } from '../../shared/project.ts'
import type { StatusUsage } from '../../shared/workflow.ts'
import { rankBetween } from '../../shared/rank.ts'
import { db } from '../db/index.ts'
import { issue as issueTable, projectSection } from '../db/schema.ts'
import { eq } from 'drizzle-orm'
import { api, body, closeDatabase, defaultStatusIds, defaultTypeIds, defaultWorkflowId, resetDatabase, signUp } from '../test/helpers.ts'
import { addToProject, archiveProject, createProject, listProjects, patchProject, switchWorkflow } from '../test/project-helpers.ts'
import { createIssue, listIssues, send, type ErrBody } from '../test/tree-helpers.ts'
import { addStatus, createWorkflow, expectWorkflowsConsistent, getWorkflow, statusIdsByName } from '../test/workflow-helpers.ts'

let ids: Awaited<ReturnType<typeof defaultStatusIds>>
beforeEach(async () => {
  await resetDatabase()
  ids = await defaultStatusIds()
})
afterAll(closeDatabase)

const UNKNOWN = '00000000-0000-4000-8000-000000000000'
const usage = async (cookie: string, projectId: string) =>
  (await body<{ statuses: StatusUsage[] }>(await api(`/api/projects/${projectId}/status-usage`, { cookie }))).statuses
const projectOf = async (cookie: string, id: string): Promise<Project> => (await listProjects(cookie)).find((p) => p.id === id)!

async function expect400(res: Response, field: string | undefined, error: string) {
  expect(res.status).toBe(400)
  const b = await body<ErrBody>(res)
  expect(b.error).toBe(error)
  expect(b.field).toBe(field)
}

/** A target workflow with Draft (todo), Review (in progress), Published (done), and an OPS project on the default workflow with one issue per status. */
async function setup() {
  const { cookie } = await signUp()
  const w = await createWorkflow(cookie, { name: 'Editorial' })
  const target = await statusIdsByName(w.id)
  const ops = await createProject(cookie, { name: 'Operations', key: 'OPS' })
  const mk = (title: string, statusId: string, projectId = ops.id) => createIssue(cookie, { title, projectId, statusId })
  return { cookie, w, target, ops, mk }
}

describe('E25: workflowId on projects', () => {
  it('E25: without workflowId -> the default; with a workflow -> that one; unknown -> 400 workflowId', async () => {
    const { cookie } = await signUp()
    const a = await createProject(cookie, { name: 'Operations', key: 'OPS' })
    expect(a.workflowId).toBe(await defaultWorkflowId())
    const w = await createWorkflow(cookie, { name: 'Other' })
    const b = await createProject(cookie, { name: 'Support', key: 'SUP', workflowId: w.id })
    expect(b.workflowId).toBe(w.id)
    expect((await projectOf(cookie, b.id)).workflowId).toBe(w.id)
    await expect400(
      await api('/api/projects', { ...send('POST', { name: 'Bad', key: 'BAD', workflowId: UNKNOWN }), cookie }),
      'workflowId',
      'Workflow not found',
    )
    await expect400(
      await api('/api/projects', { ...send('POST', { name: 'Bad', key: 'BAD', workflowId: 'nope' }), cookie }),
      'workflowId',
      'Invalid workflow id',
    )
    expect((await listProjects(cookie)).some((p) => p.key === 'BAD')).toBe(false)
    await expectWorkflowsConsistent()
  })

  it('E25: PATCH with only workflowId -> 400 Nothing to update', async () => {
    const { cookie, ops, w } = await setup()
    const res = await patchProject(cookie, ops.id, { workflowId: w.id })
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).error).toBe('Nothing to update')
    expect((await projectOf(cookie, ops.id)).workflowId).toBe(await defaultWorkflowId())
  })
})

describe('E26: status usage', () => {
  it('E26: counts home items only, in status order; unknown project -> 404; empty -> []; archived works', async () => {
    const { cookie, ops, mk } = await setup()
    await mk('A', ids.done)
    await mk('B', ids.todo)
    await mk('C', ids.done)
    const brkItem = await createIssue(cookie, { title: 'Home elsewhere' })
    expect(await addToProject(cookie, brkItem.id, ops.id).then((r) => r.status)).toBe(201)

    expect(await usage(cookie, ops.id)).toEqual([
      { statusId: ids.todo, name: 'To do', category: 'todo', count: 1 },
      { statusId: ids.done, name: 'Done', category: 'done', count: 2 },
    ])
    const empty = await createProject(cookie, { name: 'Empty', key: 'EMP' })
    expect(await usage(cookie, empty.id)).toEqual([])
    const missing = await api(`/api/projects/${UNKNOWN}/status-usage`, { cookie })
    expect(missing.status).toBe(404)
    await archiveProject(cookie, ops.id)
    expect(await usage(cookie, ops.id)).toHaveLength(2)
  })
})

describe('E27: switching', () => {
  it('E27: full mapping -> statuses replaced, completedAt follows the rule, updatedAt unchanged, project switched', async () => {
    const { cookie, w, target, ops, mk } = await setup()
    const todo = await mk('T', ids.todo)
    const prog = await mk('P', ids.in_progress)
    const done = await mk('D', ids.done)
    const doneAt = (await listIssues(cookie, ops.id)).find((i) => i.id === done.id)!.completedAt
    const before = await projectOf(cookie, ops.id)
    const res = await switchWorkflow(cookie, ops.id, {
      workflowId: w.id,
      statusMap: { [ids.todo]: target['Done'], [ids.in_progress]: target['To do'], [ids.done]: target['In progress'] },
    })
    expect(res.status).toBe(200)
    const out = (await body<{ project: Project }>(res)).project
    expect(out.workflowId).toBe(w.id)
    expect(new Date(out.updatedAt).getTime()).toBeGreaterThanOrEqual(new Date(before.updatedAt).getTime())
    const after = new Map((await listIssues(cookie, ops.id)).map((i) => [i.id, i]))
    expect(after.get(todo.id)).toMatchObject({ statusId: target['Done'], statusCategory: 'done' })
    expect(after.get(todo.id)!.completedAt).not.toBeNull()
    expect(after.get(prog.id)).toMatchObject({ statusId: target['To do'], completedAt: null })
    expect(after.get(done.id)).toMatchObject({ statusId: target['In progress'], completedAt: null })
    for (const i of [todo, prog, done]) expect(after.get(i.id)!.updatedAt).toBe(i.updatedAt)
    expect(doneAt).not.toBeNull()
    await expectWorkflowsConsistent()
  })

  it('E27: Done -> Done keeps completedAt; an empty project needs no mapping', async () => {
    const { cookie, w, target, ops, mk } = await setup()
    const done = await mk('D', ids.done)
    const at = (await listIssues(cookie, ops.id))[0].completedAt
    expect((await switchWorkflow(cookie, ops.id, { workflowId: w.id, statusMap: { [ids.done]: target['Done'] } })).status).toBe(200)
    const out = (await listIssues(cookie, ops.id)).find((i) => i.id === done.id)!
    expect(out.completedAt).toBe(at)
    const empty = await createProject(cookie, { name: 'Empty', key: 'EMP' })
    expect((await switchWorkflow(cookie, empty.id, { workflowId: w.id })).status).toBe(200)
    expect((await projectOf(cookie, empty.id)).workflowId).toBe(w.id)
    await expectWorkflowsConsistent()
  })
})

describe('E28: mapping errors', () => {
  it('E28: a status in use is not mapped -> 400 naming it with its count; nothing changed', async () => {
    const { cookie, w, target, ops, mk } = await setup()
    await mk('A', ids.todo)
    await mk('B', ids.todo)
    await mk('C', ids.done)
    await expect400(
      await switchWorkflow(cookie, ops.id, { workflowId: w.id }),
      'statusMap',
      'Choose a status in "Editorial" for To do (2 issues), Done (1 issue).',
    )
    await expect400(
      await switchWorkflow(cookie, ops.id, { workflowId: w.id, statusMap: { [ids.todo]: target['To do'] } }),
      'statusMap',
      'Choose a status in "Editorial" for Done (1 issue).',
    )
    expect((await projectOf(cookie, ops.id)).workflowId).toBe(await defaultWorkflowId())
    expect((await listIssues(cookie, ops.id)).every((i) => [ids.todo, ids.done].includes(i.statusId))).toBe(true)
    await expectWorkflowsConsistent()
  })

  it('E28: a value outside the target, or a malformed map -> 400 statusMap', async () => {
    const { cookie, w, ops, mk } = await setup()
    await mk('A', ids.todo)
    await expect400(await switchWorkflow(cookie, ops.id, { workflowId: w.id, statusMap: { [ids.todo]: ids.done } }), 'statusMap', 'Status not found')
    await expect400(await switchWorkflow(cookie, ops.id, { workflowId: w.id, statusMap: { [ids.todo]: UNKNOWN } }), 'statusMap', 'Status not found')
    for (const bad of ['x', [1], { nope: 'nope' }, { [ids.todo]: 5 }]) {
      const res = await switchWorkflow(cookie, ops.id, { workflowId: w.id, statusMap: bad })
      expect(res.status, JSON.stringify(bad)).toBe(400)
      expect((await body<ErrBody>(res)).field).toBe('statusMap')
    }
    expect((await projectOf(cookie, ops.id)).workflowId).toBe(await defaultWorkflowId())
  })

  it('E28: extra keys are ignored, and two statuses mapped to one works', async () => {
    const { cookie, w, target, ops, mk } = await setup()
    const a = await mk('A', ids.todo)
    const b = await mk('B', ids.in_progress)
    const res = await switchWorkflow(cookie, ops.id, {
      workflowId: w.id,
      statusMap: { [ids.todo]: target['To do'], [ids.in_progress]: target['To do'], [ids.done]: target['Done'], [UNKNOWN]: UNKNOWN },
    })
    expect(res.status).toBe(200)
    const after = await listIssues(cookie, ops.id)
    expect(after.filter((i) => [a.id, b.id].includes(i.id)).map((i) => i.statusId)).toEqual([target['To do'], target['To do']])
    await expectWorkflowsConsistent()
  })
})

describe('E29: other switch outcomes', () => {
  it('E29: the current workflow, or a double submit -> 200, nothing written', async () => {
    const { cookie, w, target, ops, mk } = await setup()
    const a = await mk('A', ids.done)
    const before = await projectOf(cookie, ops.id)
    const same = await switchWorkflow(cookie, ops.id, { workflowId: await defaultWorkflowId() })
    expect(same.status).toBe(200)
    expect((await projectOf(cookie, ops.id)).updatedAt).toBe(before.updatedAt)
    const payload = { workflowId: w.id, statusMap: { [ids.done]: target['Done'] } }
    const [r1, r2] = await Promise.all([switchWorkflow(cookie, ops.id, payload), switchWorkflow(cookie, ops.id, payload)])
    expect([r1.status, r2.status]).toEqual([200, 200])
    const issue = (await listIssues(cookie, ops.id)).find((i) => i.id === a.id)!
    expect(issue.statusId).toBe(target['Done'])
    const afterFirst = await projectOf(cookie, ops.id)
    const again = await switchWorkflow(cookie, ops.id, payload)
    expect(again.status).toBe(200)
    expect((await projectOf(cookie, ops.id)).updatedAt).toBe(afterFirst.updatedAt)
    await expectWorkflowsConsistent()
  })

  it('E29: archived project -> 400; unknown workflow -> 400 workflowId; unknown project -> 404; malformed ids -> 400', async () => {
    const { cookie, w, ops } = await setup()
    await expect400(await switchWorkflow(cookie, ops.id, { workflowId: UNKNOWN }), 'workflowId', 'Workflow not found')
    await expect400(await switchWorkflow(cookie, ops.id, { workflowId: 'nope' }), 'workflowId', 'Invalid workflow id')
    expect((await switchWorkflow(cookie, UNKNOWN, { workflowId: w.id })).status).toBe(404)
    await archiveProject(cookie, ops.id)
    const res = await switchWorkflow(cookie, ops.id, { workflowId: w.id })
    expect(res.status).toBe(400)
    expect((await projectOf(cookie, ops.id)).workflowId).toBe(await defaultWorkflowId())
  })
})

describe('E30: concurrency', () => {
  it('E30: switching during creates and bulk edits -> no 500, and I20 to I22 hold', async () => {
    const { cookie, w, target, ops, mk } = await setup()
    const seed: Issue[] = []
    for (let i = 0; i < 4; i++) seed.push(await mk(`S${i}`, ids.in_progress))
    const map = { [ids.todo]: target['To do'], [ids.in_progress]: target['In progress'], [ids.done]: target['Done'] }
    const calls: Promise<Response>[] = [
      switchWorkflow(cookie, ops.id, { workflowId: w.id, statusMap: map }),
      api('/api/issues', { ...send('POST', { projectId: ops.id, title: 'New' }), cookie }),
      api('/api/issues', { ...send('POST', { projectId: ops.id, title: 'New done', statusId: ids.done }), cookie }),
      api('/api/issues/bulk', { ...send('POST', { ids: seed.map((i) => i.id), statusId: ids.done }), cookie }),
      api(`/api/issues/${seed[0].id}`, { ...send('PATCH', { statusId: ids.todo }), cookie }),
      api(`/api/issues/${seed[1].id}`, { ...send('PATCH', { statusId: target['Done'] }), cookie }),
    ]
    for (const res of await Promise.all(calls)) expect([200, 201, 400]).toContain(res.status)
    await expectWorkflowsConsistent()
  })
})

describe('E31: size', () => {
  it('E31: switching a project with 5,000 items takes under 5 seconds', async () => {
    const { cookie, w, target, ops } = await setup()
    const [section] = await db.select({ id: projectSection.id }).from(projectSection).where(eq(projectSection.projectId, ops.id))
    const types = await defaultTypeIds()
    const rows: (typeof issueTable.$inferInsert)[] = []
    let prev: string | null = null
    for (let i = 0; i < 5000; i++) {
      prev = rankBetween(prev, null)
      const statusId = [ids.todo, ids.in_progress, ids.done][i % 3]
      rows.push({
        projectId: ops.id,
        number: i + 1,
        title: `Item ${i}`,
        typeId: types.Task,
        rank: prev,
        sectionId: section.id,
        statusId,
        completedAt: statusId === ids.done ? new Date() : null,
      })
    }
    for (let i = 0; i < rows.length; i += 1000) await db.insert(issueTable).values(rows.slice(i, i + 1000))
    const started = Date.now()
    const res = await switchWorkflow(cookie, ops.id, {
      workflowId: w.id,
      statusMap: { [ids.todo]: target['To do'], [ids.in_progress]: target['In progress'], [ids.done]: target['Done'] },
    })
    const took = Date.now() - started
    expect(res.status).toBe(200)
    expect(took).toBeLessThan(5000)
    const counts = (await getWorkflow(cookie, w.id)).statuses.map((s) => s.issueCount)
    expect(counts.reduce((a, b) => a + b, 0)).toBe(5000)
    await expectWorkflowsConsistent()
  }, 60_000)
})

describe('E34: items from another project', () => {
  it('E34: an item of A added to B on another workflow keeps A\'s status, accepts only A\'s statuses, and isn\'t changed when B switches', async () => {
    const { cookie, w, target, ops } = await setup()
    const home = await createIssue(cookie, { title: 'Home item', statusId: ids.done })
    expect((await addToProject(cookie, home.id, ops.id)).status).toBe(201)
    const other = await createWorkflow(cookie, { name: 'Third' })
    const third = await statusIdsByName(other.id)
    // Move OPS to a workflow where the foreign item has no status of its own.
    expect((await switchWorkflow(cookie, ops.id, { workflowId: w.id })).status).toBe(200)
    const shown = (await listIssues(cookie, ops.id)).find((i) => i.id === home.id)!
    expect(shown.statusId).toBe(ids.done)
    expect(shown.projectId).not.toBe(ops.id)

    // It accepts A's statuses only.
    const bad = await api(`/api/issues/${home.id}`, { ...send('PATCH', { statusId: target['Review'] ?? target['In progress'] }), cookie })
    await expect400(bad, 'statusId', 'Status not found')
    const ok = await api(`/api/issues/${home.id}`, { ...send('PATCH', { statusId: ids.in_progress }), cookie })
    expect(ok.status).toBe(200)

    // B switching again leaves it alone.
    expect((await switchWorkflow(cookie, ops.id, { workflowId: other.id })).status).toBe(200)
    const still = (await listIssues(cookie, ops.id)).find((i) => i.id === home.id)!
    expect(still.statusId).toBe(ids.in_progress)
    expect(Object.values(third)).not.toContain(still.statusId)
    expect((await usage(cookie, ops.id))).toEqual([])
    await expectWorkflowsConsistent()
  })

  it('E34: bulk of a foreign item with another project\'s item fails with statusId named', async () => {
    const { cookie, w, ops, mk } = await setup()
    await switchWorkflow(cookie, ops.id, { workflowId: w.id })
    const home = await createIssue(cookie, { title: 'Home item' })
    await addToProject(cookie, home.id, ops.id)
    const own = await mk('Own', (await statusIdsByName(w.id))['To do'])
    const res = await api('/api/issues/bulk', { ...send('POST', { ids: [home.id, own.id], statusId: ids.done }), cookie })
    expect(res.status).toBe(400)
    expect((await body<ErrBody>(res)).field).toBe('statusId')
    await addStatus(cookie, w.id, { name: 'Extra', category: 'in_progress' })
    await expectWorkflowsConsistent()
  })
})
