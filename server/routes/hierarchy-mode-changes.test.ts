// Changing a scheme's mode, max depth and depth labels, and creating or copying free schemes:
// E15 to E25 of the "Flexible and free modes" spec (Phase 2 of "Flexible hierarchy").
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { HierarchyScheme } from '../../shared/hierarchy.ts'
import type { Issue } from '../../shared/issue.ts'
import { api, body, closeDatabase, resetDatabase, signUp } from '../test/helpers.ts'
import { archiveProject, createProject } from '../test/project-helpers.ts'
import { copyOfDefault, freeScheme, typeIds, updateScheme } from '../test/scheme-helpers.ts'
import { createIssue, createScheme, getHierarchy, listIssues, send, type ErrBody } from '../test/tree-helpers.ts'

beforeEach(resetDatabase)
afterAll(closeDatabase)

const UNKNOWN = '00000000-0000-4000-8000-000000000000'
const post = (cookie: string, path: string, payload: unknown) => api(path, { ...send('POST', payload), cookie })
const errorOf = (res: Response) => body<ErrBody>(res)
const schemeOf = async (cookie: string, id: string) => (await getHierarchy(cookie, id)) as HierarchyScheme
const settingsOf = async (cookie: string, id: string) => {
  const s = await schemeOf(cookie, id)
  return { mode: s.mode, maxDepth: s.maxDepth, depthLabels: s.depthLabels }
}
const FREE_ONLY = 'Max depth and depth labels are only for free mode.'

/** A copy of the default scheme with a project on it. */
async function setup(mode?: 'flexible' | 'free') {
  const { cookie } = await signUp()
  const scheme = await copyOfDefault(cookie, 'Copy')
  if (mode) expect((await updateScheme(cookie, scheme.id, { mode })).status).toBe(200)
  const project = await createProject(cookie, { name: 'Work', key: 'WRK', schemeId: scheme.id })
  const ids = typeIds(await getHierarchy(cookie, scheme.id))
  return { cookie, scheme, ids, pid: project.id }
}

describe('E1: schemes are strict by default', () => {
  it('E1: a created or copied scheme is strict with no max depth and no labels', async () => {
    const { cookie } = await signUp()
    const empty = await createScheme(cookie, { name: 'Empty' })
    const copy = await copyOfDefault(cookie, 'Copy')
    for (const s of [empty, copy, await schemeOf(cookie, empty.id)]) {
      expect(s).toMatchObject({ mode: 'strict', maxDepth: null, depthLabels: [] })
    }
    const list = (await body<{ schemes: HierarchyScheme[] }>(await api('/api/hierarchy-schemes', { cookie }))).schemes
    expect(list.every((s) => s.mode === 'strict' && s.maxDepth === null && s.depthLabels.length === 0)).toBe(true)
  })

  it('E1: a rename still works and keeps the settings', async () => {
    const { cookie, scheme } = await setup()
    const res = await updateScheme(cookie, scheme.id, { name: 'Renamed' })
    expect(res.status).toBe(200)
    expect((await body<{ scheme: HierarchyScheme }>(res)).scheme).toMatchObject({ name: 'Renamed', mode: 'strict', maxDepth: null })
  })
})

describe('E15: loosening always works', () => {
  it('E15: strict -> flexible -> free, and strict -> free, with items in place -> 200', async () => {
    const { cookie, scheme, ids, pid } = await setup()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic, projectId: pid })
    await createIssue(cookie, { title: 'Story', typeId: ids.Story, parentId: epic.id, projectId: pid })
    for (const mode of ['flexible', 'free'] as const) {
      const res = await updateScheme(cookie, scheme.id, { mode })
      expect(res.status).toBe(200)
      expect((await body<{ scheme: HierarchyScheme }>(res)).scheme.mode).toBe(mode)
    }
  })

  it('E15: strict -> free directly, with items in place -> 200', async () => {
    const { cookie, scheme, ids, pid } = await setup()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic, projectId: pid })
    await createIssue(cookie, { title: 'Story', typeId: ids.Story, parentId: epic.id, projectId: pid })
    expect((await updateScheme(cookie, scheme.id, { mode: 'free' })).status).toBe(200)
  })

  it('E15: setting the mode it already has is a 200 no-op', async () => {
    const { cookie, scheme } = await setup()
    expect((await updateScheme(cookie, scheme.id, { mode: 'strict' })).status).toBe(200)
  })
})

describe('E16: tightening is refused with the items in the way', () => {
  it('E16: flexible -> strict with links that skip a level -> 400 mode with conflicts; nothing changed; fixed links -> 200', async () => {
    const { cookie, scheme, ids, pid } = await setup('flexible')
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic, projectId: pid })
    const s1 = await createIssue(cookie, { title: 'S1', typeId: ids['Sub-task'], parentId: epic.id, projectId: pid })
    const s2 = await createIssue(cookie, { title: 'S2', typeId: ids['Sub-task'], parentId: epic.id, projectId: pid })
    const s3 = await createIssue(cookie, { title: 'S3', typeId: ids['Sub-task'], parentId: epic.id, projectId: pid })

    const res = await updateScheme(cookie, scheme.id, { mode: 'strict' })
    expect(res.status).toBe(400)
    const err = await errorOf(res)
    expect(err).toMatchObject({
      error: 'Can\'t change "Copy" to strict: 3 issues have a parent that isn\'t exactly one level above them. Change their parent or type first.',
      field: 'mode',
    })
    expect(err.conflicts!.count).toBe(3)
    expect(err.conflicts!.issues.map((i) => i.id)).toEqual([s1.id, s2.id, s3.id])
    expect(await settingsOf(cookie, scheme.id)).toEqual({ mode: 'flexible', maxDepth: null, depthLabels: [] })

    // Put a Story in between, then it works.
    const story = await createIssue(cookie, { title: 'Story', typeId: ids.Story, parentId: epic.id, projectId: pid })
    for (const s of [s1, s2, s3]) {
      expect((await api(`/api/issues/${s.id}`, { ...send('PATCH', { parentId: story.id }), cookie })).status).toBe(200)
    }
    expect((await updateScheme(cookie, scheme.id, { mode: 'strict' })).status).toBe(200)
    expect((await settingsOf(cookie, scheme.id)).mode).toBe('strict')
  })

  it('E16: free -> strict and free -> flexible with a link that is not above -> 400 mode with the flexible wording', async () => {
    const { cookie, scheme, ids, pid } = await setup('free')
    const a = await createIssue(cookie, { title: 'A', typeId: ids.Story, projectId: pid })
    const b = await createIssue(cookie, { title: 'B', typeId: ids.Task, parentId: a.id, projectId: pid })
    expect((await updateScheme(cookie, scheme.id, { depthLabels: ['Top', 'Next'], maxDepth: 4 })).status).toBe(200)
    const res = await updateScheme(cookie, scheme.id, { mode: 'flexible' })
    expect(res.status).toBe(400)
    const err = await errorOf(res)
    expect(err).toMatchObject({
      error: 'Can\'t change "Copy" to flexible: 1 issue has a parent that isn\'t on a level above them. Change their parent or type first.',
      field: 'mode',
    })
    expect(err.conflicts!.issues.map((i) => i.id)).toEqual([b.id])
    // Mode, max depth and labels are unchanged.
    expect(await settingsOf(cookie, scheme.id)).toEqual({ mode: 'free', maxDepth: 4, depthLabels: ['Top', 'Next'] })
  })

  it('E16: the items of every project on the scheme count, archived ones too', async () => {
    const { cookie, scheme, ids, pid } = await setup('flexible')
    const other = await createProject(cookie, { name: 'Other', key: 'OTH', schemeId: scheme.id })
    const archived = await createProject(cookie, { name: 'Old', key: 'OLD', schemeId: scheme.id })
    for (const projectId of [pid, other.id, archived.id]) {
      const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic, projectId })
      await createIssue(cookie, { title: 'Sub', typeId: ids['Sub-task'], parentId: epic.id, projectId })
    }
    expect((await archiveProject(cookie, archived.id)).status).toBe(200)
    const res = await updateScheme(cookie, scheme.id, { mode: 'strict' })
    expect(res.status).toBe(400)
    const err = await errorOf(res)
    expect(err.conflicts!.count).toBe(3)
    expect(err.conflicts!.issues.map((i) => i.key).sort()).toEqual(['OLD-2', 'OTH-2', 'WRK-2'])
  })

  it('E16: links in a project on another scheme are not counted', async () => {
    const { cookie, scheme } = await setup('flexible')
    const elsewhere = await copyOfDefault(cookie, 'Elsewhere')
    expect((await updateScheme(cookie, elsewhere.id, { mode: 'flexible' })).status).toBe(200)
    const project = await createProject(cookie, { name: 'Else', key: 'ELS', schemeId: elsewhere.id })
    const eids = typeIds(await getHierarchy(cookie, elsewhere.id))
    const epic = await createIssue(cookie, { title: 'Epic', typeId: eids.Epic, projectId: project.id })
    await createIssue(cookie, { title: 'Sub', typeId: eids['Sub-task'], parentId: epic.id, projectId: project.id })
    expect((await updateScheme(cookie, scheme.id, { mode: 'strict' })).status).toBe(200)
  })
})

describe('E17: leaving free mode', () => {
  it('E17: free -> flexible where links only go to levels above -> 200', async () => {
    const { cookie, scheme, ids, pid } = await setup('free')
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic, projectId: pid })
    await createIssue(cookie, { title: 'Sub', typeId: ids['Sub-task'], parentId: epic.id, projectId: pid })
    expect((await updateScheme(cookie, scheme.id, { mode: 'flexible' })).status).toBe(200)
  })

  it('E17: free -> strict with a skipped level -> 400; with consecutive levels only -> 200', async () => {
    const { cookie, scheme, ids, pid } = await setup('free')
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic, projectId: pid })
    const sub = await createIssue(cookie, { title: 'Sub', typeId: ids['Sub-task'], parentId: epic.id, projectId: pid })
    const refused = await updateScheme(cookie, scheme.id, { mode: 'strict' })
    expect(refused.status).toBe(400)
    expect((await errorOf(refused)).conflicts!.issues.map((i) => i.id)).toEqual([sub.id])
    const story = await createIssue(cookie, { title: 'Story', typeId: ids.Story, parentId: epic.id, projectId: pid })
    expect((await api(`/api/issues/${sub.id}`, { ...send('PATCH', { parentId: story.id }), cookie })).status).toBe(200)
    expect((await updateScheme(cookie, scheme.id, { mode: 'strict' })).status).toBe(200)
  })
})

describe('E18: the max depth against existing items', () => {
  it('E18: below the deepest item -> 400 maxDepth with the deeper items; equal, higher or null -> 200', async () => {
    const { cookie, scheme, ids, pid } = await setup('free')
    const l1 = await createIssue(cookie, { title: 'L1', typeId: ids.Task, projectId: pid })
    const l2 = await createIssue(cookie, { title: 'L2', typeId: ids.Task, parentId: l1.id, projectId: pid })
    const l3 = await createIssue(cookie, { title: 'L3', typeId: ids.Task, parentId: l2.id, projectId: pid })
    const l3b = await createIssue(cookie, { title: 'L3b', typeId: ids.Task, parentId: l2.id, projectId: pid })

    const res = await updateScheme(cookie, scheme.id, { maxDepth: 2 })
    expect(res.status).toBe(400)
    const err = await errorOf(res)
    expect(err).toMatchObject({
      error: "Can't set the max depth to 2: 2 issues are deeper than that. Move them up first.",
      field: 'maxDepth',
    })
    expect(err.conflicts!.issues.map((i) => i.id)).toEqual([l3.id, l3b.id])
    expect((await settingsOf(cookie, scheme.id)).maxDepth).toBeNull()

    expect((await updateScheme(cookie, scheme.id, { maxDepth: 3 })).status).toBe(200)
    expect((await settingsOf(cookie, scheme.id)).maxDepth).toBe(3)
    expect((await updateScheme(cookie, scheme.id, { maxDepth: 5 })).status).toBe(200)
    // Lowering below the deepest again is refused, and the saved value stays.
    expect((await updateScheme(cookie, scheme.id, { maxDepth: 2 })).status).toBe(400)
    expect((await settingsOf(cookie, scheme.id)).maxDepth).toBe(5)
    expect((await updateScheme(cookie, scheme.id, { maxDepth: null })).status).toBe(200)
    expect((await settingsOf(cookie, scheme.id)).maxDepth).toBeNull()
  })

  it('E18: items in archived projects and other projects on the scheme count', async () => {
    const { cookie, scheme, ids } = await setup('free')
    const old = await createProject(cookie, { name: 'Old', key: 'OLD', schemeId: scheme.id })
    const a = await createIssue(cookie, { title: 'A', typeId: ids.Task, projectId: old.id })
    await createIssue(cookie, { title: 'B', typeId: ids.Task, parentId: a.id, projectId: old.id })
    await archiveProject(cookie, old.id)
    const res = await updateScheme(cookie, scheme.id, { maxDepth: 1 })
    expect(res.status).toBe(400)
    expect((await errorOf(res)).conflicts!.count).toBe(1)
  })
})

describe('E19: loosening and limiting in one request', () => {
  it('E19: { mode: free, maxDepth: 2 } on a 3-level strict tree -> 400 maxDepth; the mode stays strict', async () => {
    const { cookie, scheme, ids, pid } = await setup()
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic, projectId: pid })
    const story = await createIssue(cookie, { title: 'Story', typeId: ids.Story, parentId: epic.id, projectId: pid })
    const sub = await createIssue(cookie, { title: 'Sub', typeId: ids['Sub-task'], parentId: story.id, projectId: pid })
    const res = await updateScheme(cookie, scheme.id, { mode: 'free', maxDepth: 2 })
    expect(res.status).toBe(400)
    const err = await errorOf(res)
    expect(err.field).toBe('maxDepth')
    expect(err.conflicts!.issues.map((i) => i.id)).toEqual([sub.id])
    expect(await settingsOf(cookie, scheme.id)).toEqual({ mode: 'strict', maxDepth: null, depthLabels: [] })
    expect((await updateScheme(cookie, scheme.id, { mode: 'free', maxDepth: 3 })).status).toBe(200)
    expect(await settingsOf(cookie, scheme.id)).toEqual({ mode: 'free', maxDepth: 3, depthLabels: [] })
  })
})

describe('E20: max depth and labels only belong to free mode', () => {
  it('E20: leaving free -> max depth null and labels []', async () => {
    const { cookie, scheme } = await setup('free')
    expect((await updateScheme(cookie, scheme.id, { maxDepth: 4, depthLabels: ['Plan', 'Review'] })).status).toBe(200)
    expect(await settingsOf(cookie, scheme.id)).toEqual({ mode: 'free', maxDepth: 4, depthLabels: ['Plan', 'Review'] })
    const res = await updateScheme(cookie, scheme.id, { mode: 'flexible' })
    expect(res.status).toBe(200)
    expect((await body<{ scheme: HierarchyScheme }>(res)).scheme).toMatchObject({ mode: 'flexible', maxDepth: null, depthLabels: [] })
    // Back to free: the old values are gone.
    expect((await updateScheme(cookie, scheme.id, { mode: 'free' })).status).toBe(200)
    expect(await settingsOf(cookie, scheme.id)).toEqual({ mode: 'free', maxDepth: null, depthLabels: [] })
  })

  it('E20: maxDepth or depthLabels for a scheme that is not free -> 400 on that field', async () => {
    const { cookie, scheme } = await setup('flexible')
    const depth = await updateScheme(cookie, scheme.id, { maxDepth: 3 })
    expect(depth.status).toBe(400)
    expect(await errorOf(depth)).toMatchObject({ error: FREE_ONLY, field: 'maxDepth' })
    const labels = await updateScheme(cookie, scheme.id, { depthLabels: ['A'] })
    expect(labels.status).toBe(400)
    expect(await errorOf(labels)).toMatchObject({ error: FREE_ONLY, field: 'depthLabels' })
    // The same goes when the body also sets another non-free mode.
    const strict = await updateScheme(cookie, scheme.id, { mode: 'strict', maxDepth: 3 })
    expect(strict.status).toBe(400)
    expect(await errorOf(strict)).toMatchObject({ error: FREE_ONLY, field: 'maxDepth' })
    // Clearing values that are already empty is harmless.
    expect((await updateScheme(cookie, scheme.id, { maxDepth: null, depthLabels: [] })).status).toBe(200)
    expect(await settingsOf(cookie, scheme.id)).toEqual({ mode: 'flexible', maxDepth: null, depthLabels: [] })
  })

  it('E20: setting the mode to free together with a max depth and labels works in one request', async () => {
    const { cookie, scheme } = await setup()
    const res = await updateScheme(cookie, scheme.id, { mode: 'free', maxDepth: 3, depthLabels: ['One', 'Two', 'Three'] })
    expect(res.status).toBe(200)
    expect((await body<{ scheme: HierarchyScheme }>(res)).scheme).toMatchObject({ mode: 'free', maxDepth: 3, depthLabels: ['One', 'Two', 'Three'] })
  })
})

describe('E21: validation', () => {
  it('E21: a bad max depth -> 400 with the message; the scheme is unchanged', async () => {
    const { cookie } = await signUp()
    const scheme = await freeScheme(cookie)
    for (const value of [0, 51, 1.5, '3', -1, true]) {
      const res = await updateScheme(cookie, scheme.id, { maxDepth: value as never })
      expect(res.status, `maxDepth ${String(value)}`).toBe(400)
      expect(await errorOf(res)).toMatchObject({ error: 'Max depth must be a whole number from 1 to 50', field: 'maxDepth' })
    }
    expect((await settingsOf(cookie, scheme.id)).maxDepth).toBeNull()
    expect((await updateScheme(cookie, scheme.id, { maxDepth: 1 })).status).toBe(200)
    expect((await updateScheme(cookie, scheme.id, { maxDepth: 50 })).status).toBe(200)
  })

  it('E21: an unknown mode -> 400 Unknown mode', async () => {
    const { cookie } = await signUp()
    const scheme = await freeScheme(cookie)
    const res = await updateScheme(cookie, scheme.id, { mode: 'loose' as never })
    expect(res.status).toBe(400)
    expect(await errorOf(res)).toMatchObject({ error: 'Unknown mode', field: 'mode' })
    const create = await post(cookie, '/api/hierarchy-schemes', { name: 'Odd', mode: 'loose' })
    expect(create.status).toBe(400)
    expect(await errorOf(create)).toMatchObject({ error: 'Unknown mode', field: 'mode' })
  })

  it('E21: a blank label, a 51-character label, 51 labels and non-string labels -> 400', async () => {
    const { cookie } = await signUp()
    const scheme = await freeScheme(cookie)
    const cases: [unknown, string][] = [
      [['Fine', '   '], "Depth labels can't be empty"],
      [[''], "Depth labels can't be empty"],
      [['x'.repeat(51)], 'Depth labels must be 50 characters or fewer'],
      [Array.from({ length: 51 }, (_, i) => `L${i}`), 'At most 50 depth labels'],
      [[3], "Depth labels can't be empty"],
    ]
    for (const [labels, message] of cases) {
      const res = await updateScheme(cookie, scheme.id, { depthLabels: labels as never })
      expect(res.status, message).toBe(400)
      expect(await errorOf(res)).toMatchObject({ error: message, field: 'depthLabels' })
    }
    expect((await settingsOf(cookie, scheme.id)).depthLabels).toEqual([])
  })

  it('E21: 50 labels of 50 characters -> 200, trimmed', async () => {
    const { cookie } = await signUp()
    const scheme = await freeScheme(cookie)
    const labels = Array.from({ length: 50 }, (_, i) => `  ${String(i).padStart(2, '0')}${'x'.repeat(48)}  `)
    const res = await updateScheme(cookie, scheme.id, { depthLabels: labels })
    expect(res.status).toBe(200)
    const saved = (await body<{ scheme: HierarchyScheme }>(res)).scheme.depthLabels
    expect(saved).toHaveLength(50)
    expect(saved.every((l) => l.length === 50 && l === l.trim())).toBe(true)
  })

  it('E21: {} -> 400 Nothing to update; labels may repeat and outnumber the max depth', async () => {
    const { cookie } = await signUp()
    const scheme = await freeScheme(cookie)
    const empty = await updateScheme(cookie, scheme.id, {})
    expect(empty.status).toBe(400)
    expect((await errorOf(empty)).error).toBe('Nothing to update')
    const res = await updateScheme(cookie, scheme.id, { maxDepth: 1, depthLabels: ['Same', 'Same', 'Extra'] })
    expect(res.status).toBe(200)
    expect((await settingsOf(cookie, scheme.id)).depthLabels).toEqual(['Same', 'Same', 'Extra'])
  })

  it('E21: a body that is not JSON -> 400', async () => {
    const { cookie } = await signUp()
    const scheme = await freeScheme(cookie)
    const res = await api(`/api/hierarchy-schemes/${scheme.id}`, { method: 'PATCH', body: 'nope', cookie })
    expect(res.status).toBe(400)
  })
})

describe('E22: long conflict lists', () => {
  it('E22: more than 50 items in the way -> 50 listed, and count is the true total', async () => {
    const { cookie, scheme, ids, pid } = await setup('flexible')
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic, projectId: pid })
    for (let i = 0; i < 53; i++) {
      await createIssue(cookie, { title: `Sub ${i}`, typeId: ids['Sub-task'], parentId: epic.id, projectId: pid })
    }
    const res = await updateScheme(cookie, scheme.id, { mode: 'strict' })
    expect(res.status).toBe(400)
    const err = await errorOf(res)
    expect(err.conflicts!.count).toBe(53)
    expect(err.conflicts!.issues).toHaveLength(50)
    expect(err.error).toContain('53 issues have a parent')
  })
})

describe('E23: tightening while children are created', () => {
  it('E23: every request finishes without a 500, and every link fits the final mode', async () => {
    const { cookie, scheme, ids, pid } = await setup('flexible')
    const epic = await createIssue(cookie, { title: 'Epic', typeId: ids.Epic, projectId: pid })
    const story = await createIssue(cookie, { title: 'Story', typeId: ids.Story, parentId: epic.id, projectId: pid })
    const calls: Promise<Response>[] = []
    for (let i = 0; i < 12; i++) {
      calls.push(post(cookie, '/api/issues', { projectId: pid, title: `Skip ${i}`, typeId: ids['Sub-task'], parentId: epic.id }))
      calls.push(post(cookie, '/api/issues', { projectId: pid, title: `Fit ${i}`, typeId: ids['Sub-task'], parentId: story.id }))
      if (i === 5) calls.push(updateScheme(cookie, scheme.id, { mode: 'strict' }))
    }
    const results = await Promise.all(calls)
    for (const res of results) expect([200, 201, 400]).toContain(res.status)

    const finalMode = (await settingsOf(cookie, scheme.id)).mode
    const issues = await listIssues(cookie, pid)
    const byId = new Map(issues.map((i) => [i.id, i]))
    const levelOf = new Map(
      (await getHierarchy(cookie, scheme.id)).levels.flatMap((l, index) => l.types.map((t) => [t.id, index] as const)),
    )
    for (const issue of issues as Issue[]) {
      if (!issue.parentId) continue
      const child = levelOf.get(issue.typeId)!
      const parent = levelOf.get(byId.get(issue.parentId)!.typeId)!
      if (finalMode === 'strict') expect(parent).toBe(child - 1)
      else expect(parent).toBeLessThan(child)
    }
  })
})

describe('E24: access and ids', () => {
  it('E24: no session -> 401 on PATCH and POST', async () => {
    const { cookie } = await signUp()
    const scheme = await freeScheme(cookie)
    const patch = await api(`/api/hierarchy-schemes/${scheme.id}`, send('PATCH', { mode: 'strict' }))
    expect(patch.status).toBe(401)
    const create = await api('/api/hierarchy-schemes', send('POST', { name: 'X', mode: 'free' }))
    expect(create.status).toBe(401)
    expect((await settingsOf(cookie, scheme.id)).mode).toBe('free')
  })

  it('E24: an unknown scheme id -> 404; a malformed one -> 404', async () => {
    const { cookie } = await signUp()
    expect((await updateScheme(cookie, UNKNOWN, { mode: 'free' })).status).toBe(404)
    expect((await updateScheme(cookie, 'nope', { mode: 'free' })).status).toBe(404)
  })
})

describe('E25: creating and copying free schemes', () => {
  it('E25: create with mode free -> one type Task as default, no max depth, no labels', async () => {
    const { cookie } = await signUp()
    const res = await post(cookie, '/api/hierarchy-schemes', { name: 'Free flow', mode: 'free' })
    expect(res.status).toBe(201)
    const scheme = (await body<{ scheme: HierarchyScheme }>(res)).scheme
    expect(scheme).toMatchObject({ mode: 'free', maxDepth: null, depthLabels: [], isDefault: false, projectCount: 0 })
    expect(scheme.levels).toHaveLength(1)
    expect(scheme.levels[0].types.map((t) => [t.name, t.isDefault])).toEqual([['Task', true]])
  })

  it('E25: copyFromId together with mode -> 400 mode', async () => {
    const { cookie } = await signUp()
    const source = await copyOfDefault(cookie, 'Source')
    const res = await post(cookie, '/api/hierarchy-schemes', { name: 'Both', copyFromId: source.id, mode: 'free' })
    expect(res.status).toBe(400)
    expect(await errorOf(res)).toMatchObject({ error: 'A copy keeps the mode of its source.', field: 'mode' })
    const list = (await body<{ schemes: HierarchyScheme[] }>(await api('/api/hierarchy-schemes', { cookie }))).schemes
    expect(list.find((s) => s.name === 'Both')).toBeUndefined()
  })

  it('E25: a copy of a free scheme keeps its mode, limit and labels; later edits do not touch the source', async () => {
    const { cookie } = await signUp()
    const source = await freeScheme(cookie, { name: 'Source', maxDepth: 4, depthLabels: ['Plan', 'Do'] })
    const copy = await createScheme(cookie, { name: 'Copy', copyFromId: source.id })
    expect(copy).toMatchObject({ mode: 'free', maxDepth: 4, depthLabels: ['Plan', 'Do'] })
    expect((await updateScheme(cookie, copy.id, { maxDepth: 2, depthLabels: ['Only'] })).status).toBe(200)
    expect((await updateScheme(cookie, copy.id, { mode: 'strict' })).status).toBe(200)
    expect(await settingsOf(cookie, source.id)).toEqual({ mode: 'free', maxDepth: 4, depthLabels: ['Plan', 'Do'] })
  })

  it('E25: a name clash is still refused when a mode is given', async () => {
    const { cookie } = await signUp()
    await freeScheme(cookie, { name: 'Taken' })
    const res = await post(cookie, '/api/hierarchy-schemes', { name: 'Taken', mode: 'flexible' })
    expect(res.status).toBe(400)
    expect((await errorOf(res)).field).toBe('name')
  })

  it('E25: an empty scheme created in flexible mode is flexible', async () => {
    const { cookie } = await signUp()
    const res = await post(cookie, '/api/hierarchy-schemes', { name: 'Flex flow', mode: 'flexible' })
    expect(res.status).toBe(201)
    expect((await body<{ scheme: HierarchyScheme }>(res)).scheme.mode).toBe('flexible')
  })
})
