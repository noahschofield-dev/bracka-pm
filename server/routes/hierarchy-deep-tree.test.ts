// E10 of the "Flexible and free modes" spec: a deep tree and a wide parent in a free scheme.
import { afterAll, beforeEach, describe, expect, it, afterEach } from 'vitest'
import { computeRollups } from '../../shared/rollup.ts'
import type { Issue } from '../../shared/issue.ts'
import { api, body, closeDatabase, defaultStatusIds, resetDatabase, signUp } from '../test/helpers.ts'
import { createProject } from '../test/project-helpers.ts'
import { addType, freeScheme, levelIds, typeIds } from '../test/scheme-helpers.ts'
import { createIssue, getHierarchy, listIssues, send, expectTreeConsistent } from '../test/tree-helpers.ts'

let statusIds: Awaited<ReturnType<typeof defaultStatusIds>>
beforeEach(async () => {
  await resetDatabase()
  statusIds = await defaultStatusIds()
})
afterEach(expectTreeConsistent)
afterAll(closeDatabase)

describe('E10: deep and wide trees', () => {
  it('E10: a 7-level item tree (six Tasks and an Approval leaf, 8 levels with the section) and 75 children under one parent', async () => {
    const { cookie } = await signUp()
    const scheme = await freeScheme(cookie)
    await addType(cookie, scheme.id, levelIds(scheme).Standard, 'Approval')
    const ids = typeIds(await getHierarchy(cookie, scheme.id))
    const project = await createProject(cookie, { name: 'Deep', key: 'DEP', schemeId: scheme.id })
    const pid = project.id

    const chain: Issue[] = []
    for (let i = 0; i < 6; i++) {
      chain.push(
        await createIssue(cookie, { title: `Task ${i + 1}`, typeId: ids.Task, projectId: pid, ...(i > 0 ? { parentId: chain[i - 1].id } : {}) }),
      )
    }
    const leaf = await createIssue(cookie, { title: 'Approval', typeId: ids.Approval, parentId: chain[5].id, projectId: pid })
    expect(leaf.parentId).toBe(chain[5].id)

    // 75 children under one parent (the middle of the chain).
    const wide = chain[2]
    for (let i = 0; i < 75; i++) {
      await createIssue(cookie, { title: `Wide ${i}`, typeId: ids.Task, parentId: wide.id, projectId: pid })
    }

    const issues = await listIssues(cookie, pid)
    expect(issues).toHaveLength(6 + 1 + 75)

    // The leaf's ancestors come root first.
    const res = await api(`/api/issues/${leaf.id}/ancestors`, { cookie })
    expect(res.status).toBe(200)
    expect((await body<{ issues: Issue[] }>(res)).issues.map((i) => i.id)).toEqual(chain.map((i) => i.id))

    // Roll-ups count every descendant, on the server and in the client twin.
    const byId = new Map(issues.map((i) => [i.id, i]))
    expect(byId.get(chain[0].id)!.rollup).toMatchObject({ total: 81 })
    expect(byId.get(wide.id)!.rollup!.total).toBe(75 + 3 + 1)
    expect(byId.get(chain[5].id)!.rollup!.total).toBe(1)
    expect(byId.get(leaf.id)!.rollup).toBeNull()
    const twin = computeRollups(issues)
    for (const issue of issues) expect(twin.get(issue.id)?.total ?? null).toBe(issue.rollup?.total ?? null)

    // The direct children of the wide parent: 75 plus the next Task in the chain.
    const children = (await body<{ issues: Issue[] }>(await api(`/api/issues/${wide.id}/children`, { cookie }))).issues
    expect(children).toHaveLength(76)
  })

  it('E10: marking a deep descendant done moves the roll-up of every ancestor', async () => {
    const { cookie } = await signUp()
    const scheme = await freeScheme(cookie)
    const ids = typeIds(await getHierarchy(cookie, scheme.id))
    const project = await createProject(cookie, { name: 'Deep', key: 'DEP', schemeId: scheme.id })
    let parent = await createIssue(cookie, { title: 'Root', typeId: ids.Task, projectId: project.id })
    const root = parent
    for (let i = 0; i < 6; i++) {
      parent = await createIssue(cookie, { title: `L${i}`, typeId: ids.Task, parentId: parent.id, projectId: project.id })
    }
    const done = await api(`/api/issues/${parent.id}`, { ...send('PATCH', { statusId: statusIds.done }), cookie })
    expect(done.status).toBe(200)
    const issues = await listIssues(cookie, project.id)
    expect(issues.find((i) => i.id === root.id)!.rollup).toMatchObject({ done: 1, total: 6 })
  })
})
