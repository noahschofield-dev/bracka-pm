// Moving issues between projects on different workflows: E32 and E33 of the "Workflows and custom statuses (phase 1)" spec.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { Issue, MoveToProjectResult } from '../../shared/issue.ts'
import { api, body, closeDatabase, defaultStatusIds, defaultTypeIds, resetDatabase, signUp } from '../test/helpers.ts'
import { createProject } from '../test/project-helpers.ts'
import { flatScheme, typeIds } from '../test/scheme-helpers.ts'
import { createIssue, getHierarchy, listIssues, send, type ErrBody } from '../test/tree-helpers.ts'
import { addStatus, createWorkflow, expectWorkflowsConsistent, statusIdsByName } from '../test/workflow-helpers.ts'

let ids: Awaited<ReturnType<typeof defaultStatusIds>>
beforeEach(async () => {
  await resetDatabase()
  ids = await defaultStatusIds()
})
afterAll(closeDatabase)

const moveTo = (cookie: string, id: string, payload: unknown) =>
  api(`/api/issues/${id}/move-to-project`, { ...send('POST', payload), cookie })

async function expect400(res: Response, field: string | undefined, error: string) {
  expect(res.status).toBe(400)
  const b = await body<ErrBody>(res)
  expect(b.error).toBe(error)
  expect(b.field).toBe(field)
}

/** An epic (done) with a story (in progress) and a sub-task (to do) in BRK. */
async function tree(cookie: string) {
  const types = await defaultTypeIds()
  const epic = await createIssue(cookie, { title: 'Epic', typeId: types.Epic, statusId: ids.done })
  const story = await createIssue(cookie, { title: 'Story', typeId: types.Story, parentId: epic.id, statusId: ids.in_progress })
  const sub = await createIssue(cookie, { title: 'Sub', typeId: types['Sub-task'], parentId: story.id })
  return { epic, story, sub }
}

describe('E32: same workflow', () => {
  it('E32: status and completedAt don\'t change, with or without statusMap', async () => {
    const { cookie } = await signUp()
    const ops = await createProject(cookie, { name: 'Operations', key: 'OPS' })
    const { epic, story } = await tree(cookie)
    const before = (await listIssues(cookie)).find((i) => i.id === epic.id)!
    expect(before.completedAt).not.toBeNull()
    const res = await moveTo(cookie, epic.id, { projectId: ops.id })
    expect(res.status).toBe(200)
    const moved = new Map((await listIssues(cookie, ops.id)).map((i) => [i.id, i]))
    expect(moved.get(epic.id)).toMatchObject({ statusId: ids.done, completedAt: before.completedAt, projectId: ops.id })
    expect(moved.get(story.id)).toMatchObject({ statusId: ids.in_progress, completedAt: null })

    const back = await createProject(cookie, { name: 'Support', key: 'SUP' })
    const res2 = await moveTo(cookie, epic.id, { projectId: back.id, statusMap: { [ids.done]: ids.todo, [UNKNOWN]: UNKNOWN } })
    expect(res2.status).toBe(200)
    const after = new Map((await listIssues(cookie, back.id)).map((i) => [i.id, i]))
    expect(after.get(epic.id)).toMatchObject({ statusId: ids.done, completedAt: before.completedAt })
    await expectWorkflowsConsistent()
  })
})

const UNKNOWN = '00000000-0000-4000-8000-000000000000'

describe('E33: another workflow', () => {
  async function setup() {
    const { cookie } = await signUp()
    const w = await createWorkflow(cookie, { name: 'Editorial' })
    await addStatus(cookie, w.id, { name: 'Review', category: 'in_progress' })
    const target = await statusIdsByName(w.id)
    const dest = await createProject(cookie, { name: 'Publishing', key: 'PUB', workflowId: w.id })
    return { cookie, w, target, dest }
  }

  it('E33: with a mapping -> statuses, keys and project change together, completedAt follows the rule', async () => {
    const { cookie, target, dest } = await setup()
    const { epic, story, sub } = await tree(cookie)
    const before = (await listIssues(cookie)).find((i) => i.id === epic.id)!
    const res = await moveTo(cookie, epic.id, {
      projectId: dest.id,
      statusMap: { [ids.done]: target['To do'], [ids.in_progress]: target['Done'], [ids.todo]: target['Review'] },
    })
    expect(res.status).toBe(200)
    const result = await body<MoveToProjectResult>(res)
    expect(result.movedIds).toHaveLength(3)
    const moved = new Map((await listIssues(cookie, dest.id)).map((i) => [i.id, i]))
    expect(moved.get(epic.id)).toMatchObject({ projectId: dest.id, key: 'PUB-1', statusId: target['To do'], completedAt: null })
    expect(moved.get(story.id)).toMatchObject({ projectId: dest.id, statusId: target['Done'], statusCategory: 'done' })
    expect(moved.get(story.id)!.completedAt).not.toBeNull()
    expect(moved.get(sub.id)).toMatchObject({ statusId: target['Review'], completedAt: null })
    expect(before.completedAt).not.toBeNull()
    expect(await listIssues(cookie)).toHaveLength(0)
    await expectWorkflowsConsistent()
  })

  it('E33: without a mapping -> 400 statusMap naming the statuses, nothing moved', async () => {
    const { cookie, target, dest } = await setup()
    const { epic, story, sub } = await tree(cookie)
    await expect400(
      await moveTo(cookie, epic.id, { projectId: dest.id }),
      'statusMap',
      'Choose a status in "Editorial" for To do (1 issue), In progress (1 issue), Done (1 issue).',
    )
    await expect400(
      await moveTo(cookie, epic.id, { projectId: dest.id, statusMap: { [ids.done]: target['To do'] } }),
      'statusMap',
      'Choose a status in "Editorial" for To do (1 issue), In progress (1 issue).',
    )
    const home = await listIssues(cookie)
    expect(home.map((i) => i.id).sort()).toEqual([epic.id, story.id, sub.id].sort())
    expect(home.find((i) => i.id === epic.id)!.statusId).toBe(ids.done)
    expect(await listIssues(cookie, dest.id)).toHaveLength(0)
    await expectWorkflowsConsistent()
  })

  it('E33: a value outside the target workflow -> 400 statusMap Status not found, nothing moved', async () => {
    const { cookie, dest } = await setup()
    const a = await createIssue(cookie, { title: 'A' })
    await expect400(await moveTo(cookie, a.id, { projectId: dest.id, statusMap: { [ids.todo]: ids.done } }), 'statusMap', 'Status not found')
    expect((await listIssues(cookie)).map((i) => i.id)).toEqual([a.id])
  })

  it('E33: scheme and workflow both different -> both maps are needed', async () => {
    const { cookie, w, target } = await setup()
    const flat = await flatScheme(cookie)
    const dest = await createProject(cookie, { name: 'Flat', key: 'FLT', schemeId: flat.id, workflowId: w.id })
    const flatTask = typeIds(await getHierarchy(cookie, flat.id)).Task
    const a = await createIssue(cookie, { title: 'A' })
    const types = typeIds(await getHierarchy(cookie))

    const noStatus = await moveTo(cookie, a.id, { projectId: dest.id, typeMap: { [types.Task]: flatTask } })
    expect(noStatus.status).toBe(400)
    expect((await body<ErrBody>(noStatus)).field).toBe('statusMap')
    const noType = await moveTo(cookie, a.id, { projectId: dest.id, statusMap: { [ids.todo]: target['To do'] } })
    expect(noType.status).toBe(400)
    expect((await body<ErrBody>(noType)).field).toBe('typeMap')
    expect((await listIssues(cookie)).map((i) => i.id)).toEqual([a.id])

    const both = await moveTo(cookie, a.id, { projectId: dest.id, typeMap: { [types.Task]: flatTask }, statusMap: { [ids.todo]: target['To do'] } })
    expect(both.status).toBe(200)
    const moved = (await listIssues(cookie, dest.id)) as Issue[]
    expect(moved[0]).toMatchObject({ typeId: flatTask, statusId: target['To do'] })
    await expectWorkflowsConsistent()
  })
})
