// The one place that enforces the issue hierarchy rules. Routes call these functions and
// never re-implement a rule. Every write that can change the tree or the hierarchy runs
// inside withHierarchyLock, so the checks below are race-free.
import { and, asc, eq, inArray, ne, sql, type SQL } from 'drizzle-orm'
import type { Context } from 'hono'
import type { z } from 'zod'
import type { ApiErrorBody } from '../../shared/api.ts'
import {
  brokenLinks,
  defaultChildType,
  defaultType,
  depthLimitRefusal,
  findType,
  levelIndexByType,
  maxDepthOf,
  modeOf,
  parentLevelAllowed,
  parentRefusal,
  type Hierarchy,
  type HierarchyConflicts,
  type HierarchyLevel,
  type IssueRef,
  type IssueType,
  type IssueTypeIconName,
  type RuledHierarchy,
  type TypeLink,
  CONFLICT_LIST_LIMIT,
} from '../../shared/hierarchy.ts'
import { issueKey } from '../../shared/issue.ts'
import { rankBetween } from '../../shared/rank.ts'
import { db } from '../db/index.ts'
import { hierarchyLevel, hierarchyScheme, issue, issueProject, issueType, project, projectSection } from '../db/schema.ts'
import { conflictsFor, rankOrder, subtreeLevels, type Executor, type IssueRow } from './queries.ts'
import { lockForReparent, positionUnder, rebaseDescendants, samePosition, type TreePosition } from './tree.ts'

/** The Postgres advisory lock that serializes every hierarchy and tree write. */
export const HIERARCHY_LOCK_KEY = 7_203_117

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/** Runs `fn` in a transaction that holds the hierarchy lock. Reads and checks go inside `fn`. */
export async function withHierarchyLock<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${HIERARCHY_LOCK_KEY}::bigint)`)
    return fn(tx)
  })
}

/** A refusal with a message that is safe to show to people. */
export class HierarchyRuleError extends Error {
  status: 400 | 404
  field?: string
  conflicts?: HierarchyConflicts

  constructor(message: string, options: { status?: 400 | 404; field?: string; conflicts?: HierarchyConflicts } = {}) {
    super(message)
    this.name = 'HierarchyRuleError'
    this.status = options.status ?? 400
    this.field = options.field
    this.conflicts = options.conflicts
  }
}

/** Turns a HierarchyRuleError into a response. Anything else is rethrown (Hono answers 500). */
export function ruleErrorResponse(c: Context, err: unknown): Response {
  if (!(err instanceof HierarchyRuleError)) throw err
  const body: ApiErrorBody = { error: err.message }
  if (err.field) body.field = err.field
  if (err.conflicts) body.conflicts = err.conflicts
  return c.json(body, err.status)
}

/** A 400 for a failed zod parse: the first message, plus the field it's about. */
export function validationErrorResponse(c: Context, error: z.ZodError): Response {
  const first = error.issues[0]
  const body: ApiErrorBody = { error: first.message }
  if (first.path.length > 0) body.field = String(first.path[0])
  return c.json(body, 400)
}

export const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`

export function ruleError(message: string, field?: string): HierarchyRuleError {
  return new HierarchyRuleError(message, { field })
}

// ---------------------------------------------------------------------------------------
// Loading

/** The levels, types, issue counts and nesting settings of one scheme. */
export async function loadHierarchy(executor: Executor, schemeId: string): Promise<RuledHierarchy> {
  const [scheme] = await executor
    .select({ mode: hierarchyScheme.mode, maxDepth: hierarchyScheme.maxDepth, depthLabels: hierarchyScheme.depthLabels })
    .from(hierarchyScheme)
    .where(eq(hierarchyScheme.id, schemeId))
  const levels = await executor
    .select()
    .from(hierarchyLevel)
    .where(eq(hierarchyLevel.schemeId, schemeId))
    .orderBy(asc(hierarchyLevel.position))
  const types =
    levels.length === 0
      ? []
      : await executor
          .select()
          .from(issueType)
          .where(
            inArray(
              issueType.levelId,
              levels.map((level) => level.id),
            ),
          )
          .orderBy(asc(issueType.position))
  const counts =
    types.length === 0
      ? []
      : await executor
          .select({ typeId: issue.typeId, count: sql<number>`count(*)::int` })
          .from(issue)
          .where(
            inArray(
              issue.typeId,
              types.map((type) => type.id),
            ),
          )
          .groupBy(issue.typeId)
  return {
    levels: buildLevels(levels, types, new Map(counts.map((row) => [row.typeId, row.count]))),
    mode: scheme?.mode ?? 'strict',
    maxDepth: scheme?.maxDepth ?? null,
    depthLabels: scheme?.depthLabels ?? [],
  }
}

/** Joins level and type rows (both already sorted by position) into the shape the API returns. */
export function buildLevels(
  levels: (typeof hierarchyLevel.$inferSelect)[],
  types: (typeof issueType.$inferSelect)[],
  countByType: Map<string, number>,
): HierarchyLevel[] {
  const typesByLevel = new Map<string, IssueType[]>()
  for (const type of types) {
    const list = typesByLevel.get(type.levelId) ?? []
    list.push({
      id: type.id,
      levelId: type.levelId,
      name: type.name,
      icon: type.icon as IssueTypeIconName,
      color: type.color,
      position: type.position,
      isDefault: type.isDefault,
      issueCount: countByType.get(type.id) ?? 0,
    })
    typesByLevel.set(type.levelId, list)
  }
  return levels.map((level) => ({
    id: level.id,
    name: level.name,
    position: level.position,
    types: typesByLevel.get(level.id) ?? [],
  }))
}

/** The hierarchy of the scheme a project uses. A project that doesn't exist is a 400 on `projectId`. */
export async function loadProjectHierarchy(executor: Executor, projectId: string): Promise<RuledHierarchy> {
  const [row] = await executor.select({ schemeId: project.schemeId }).from(project).where(eq(project.id, projectId))
  if (!row) throw ruleError('Project not found', 'projectId')
  return loadHierarchy(executor, row.schemeId)
}

/** A condition on alias `c` (the child issue) that holds for the issues whose type is in the scheme. */
export function childInScheme(schemeId: string): SQL {
  return sql`c.type_id in (
    select t.id from issue_type t join hierarchy_level l on l.id = t.level_id where l.scheme_id = ${schemeId}::uuid
  )`
}

/**
 * How many parent links exist between issues of each pair of types. `childWhere` is a condition on
 * alias `c` (the child issue) that limits which links are counted.
 */
export async function loadTypeLinks(executor: Executor, childWhere: SQL = sql`true`): Promise<TypeLink[]> {
  const result = await executor.execute<{ child_type_id: string; parent_type_id: string; count: number }>(sql`
    select c.type_id as child_type_id, p.type_id as parent_type_id, count(*)::int as count
    from issue c join issue p on c.parent_id = p.id
    where ${childWhere}
    group by 1, 2
  `)
  return result.rows.map((row) => ({
    childTypeId: row.child_type_id,
    parentTypeId: row.parent_type_id,
    count: row.count,
  }))
}

/** An issue row plus its project's current key, for messages. */
type KeyedIssueRow = IssueRow & { projectKey: string }

async function getIssueRow(executor: Executor, id: string): Promise<KeyedIssueRow | null> {
  const [row] = await executor
    .select({ issue, projectKey: project.key })
    .from(issue)
    .innerJoin(project, eq(project.id, issue.projectId))
    .where(eq(issue.id, id))
  return row ? { ...row.issue, projectKey: row.projectKey } : null
}

/** A parent (or sibling) must be in the same project as the issue. Checked before the level rule. */
function assertSameProject(subjectProjectId: string, other: KeyedIssueRow, field: string, what: 'parent' | 'sibling'): void {
  if (other.projectId === subjectProjectId) return
  const key = issueKey(other.projectKey, other.number)
  throw ruleError(
    what === 'parent'
      ? `${key} is in another project. A parent must be in the same project.`
      : `${key} is in another project.`,
    field,
  )
}

/**
 * Issues that are on one side of the given type links (children, parents, or both). `childWhere`
 * limits the links to child issues matching a condition on alias `c`.
 */
export async function linkedConflicts(
  executor: Executor,
  sides: { child?: TypeLink[]; parent?: TypeLink[] },
  childWhere: SQL = sql`true`,
): Promise<HierarchyConflicts> {
  const cond = (links: TypeLink[]) =>
    sql.join(
      links.map((l) => sql`(c.type_id = ${l.childTypeId}::uuid and p.type_id = ${l.parentTypeId}::uuid)`),
      sql` or `,
    )
  const branches: SQL[] = []
  if (sides.child?.length)
    branches.push(sql`select c.id from issue c join issue p on c.parent_id = p.id where (${cond(sides.child)}) and ${childWhere}`)
  if (sides.parent?.length)
    branches.push(sql`select p.id from issue c join issue p on c.parent_id = p.id where (${cond(sides.parent)}) and ${childWhere}`)
  if (branches.length === 0) return { count: 0, issues: [] }
  return conflictsFor(executor, sql`${issue.id} in (${sql.join(branches, sql` union `)})`)
}

// ---------------------------------------------------------------------------------------
// Issue rules

/** D1: a parent must fit the scheme's mode, and top-level issues have no parent (unless the scheme is free). */
export function assertParentAllowed(
  h: Hierarchy,
  typeId: string,
  parent: { key: string; typeId: string },
): void {
  if (!findType(h, typeId)) throw ruleError('Issue type not found', 'typeId')
  const refusal = parentRefusal(h, typeId, parent)
  if (refusal) throw ruleError(refusal, 'parentId')
}

/**
 * I17: with a max depth, the tree under `parent` must stay within it. `subjectId` is the issue being
 * moved (its subtree counts). Without a max depth this returns without a query.
 */
export async function assertDepthAllowed(
  executor: Executor,
  h: Hierarchy,
  parent: { depth: number },
  subjectId?: string,
): Promise<void> {
  if (maxDepthOf(h) === null) return
  const parentLevel = parent.depth + 1
  const below = subjectId ? await subtreeLevels(executor, subjectId) : 1
  const refusal = depthLimitRefusal(h, parentLevel + below)
  if (refusal) throw ruleError(refusal, 'parentId')
}

/** An issue can't be its own parent or sit under one of its own descendants. Reads the parent's path. */
export function assertNoCycle(subject: KeyedIssueRow, parent: IssueRow): void {
  if (parent.id === subject.id || parent.path.includes(subject.id)) {
    throw ruleError(
      `${issueKey(subject.projectKey, subject.number)} can't be its own parent or sit under one of its own descendants.`,
      'parentId',
    )
  }
}

/**
 * I11: only issues without a parent can be in other projects. Giving a parent to an issue that is
 * in other projects is refused until it's removed from them.
 */
export async function assertNoExtraProjects(executor: Executor, subject: KeyedIssueRow): Promise<void> {
  const rows = await executor
    .select({ name: project.name })
    .from(issueProject)
    .innerJoin(project, eq(project.id, issueProject.projectId))
    .where(eq(issueProject.issueId, subject.id))
    .orderBy(asc(project.key))
  if (rows.length === 0) return
  const names = rows.slice(0, 5).map((row) => row.name)
  const more = rows.length - names.length
  throw ruleError(
    `${issueKey(subject.projectKey, subject.number)} is also in ${names.join(', ')}${more > 0 ? `, and ${more} more` : ''}. Remove it from there before giving it a parent.`,
    'parentId',
  )
}

/**
 * I9: the section an issue has once its parent is `parentId`. An issue that gets a parent has none.
 * One that loses its parent takes the section of the root item it was under. One that stays
 * a root item keeps its section.
 */
export async function sectionForParent(
  executor: Executor,
  current: KeyedIssueRow,
  parentId: string | null,
): Promise<string | null> {
  if (parentId !== null) return null
  if (current.parentId === null) return current.sectionId
  const root = current.path[0] ? await getIssueRow(executor, current.path[0]) : null
  if (root?.sectionId) return root.sectionId
  const [first] = await executor
    .select({ id: projectSection.id })
    .from(projectSection)
    .where(eq(projectSection.projectId, current.projectId))
    .orderBy(asc(projectSection.position))
    .limit(1)
  if (!first) throw new Error('A project has no sections')
  return first.id
}

/** D4: changing to a type on another level must leave the parent and every child on levels that fit the mode. */
export async function assertTypeChangeAllowed(
  executor: Executor,
  h: Hierarchy,
  subject: KeyedIssueRow,
  newTypeId: string,
  parent: KeyedIssueRow | null,
): Promise<void> {
  const target = findType(h, newTypeId)
  if (!target) throw ruleError('Issue type not found', 'typeId')
  const mode = modeOf(h)
  if (mode === 'free') return
  const parentType = parent ? findType(h, parent.typeId) : null
  const parentBroken = !!parent && (!parentType || !parentLevelAllowed(mode, target.levelIndex, parentType.levelIndex))

  const children = await executor
    .select({ id: issue.id, number: issue.number, title: issue.title, typeId: issue.typeId })
    .from(issue)
    .where(eq(issue.parentId, subject.id))
    .orderBy(asc(issue.number))
  const brokenChildren = children.filter((child) => {
    const childType = findType(h, child.typeId)
    return !childType || !parentLevelAllowed(mode, childType.levelIndex, target.levelIndex)
  })
  if (!parentBroken && brokenChildren.length === 0) return

  const parts: string[] = []
  if (parentBroken && parent) parts.push(`its parent ${issueKey(parent.projectKey, parent.number)} would no longer be ${mode === 'strict' ? 'one level up' : 'on a level above'}`)
  if (brokenChildren.length > 0) {
    const keys = brokenChildren.slice(0, 5).map((child) => issueKey(subject.projectKey, child.number))
    const more = brokenChildren.length - keys.length
    parts.push(
      `${plural(brokenChildren.length, 'child issue')} would no longer be ${mode === 'strict' ? 'one level down' : 'on a level below'} (${keys.join(', ')}${more > 0 ? `, and ${more} more` : ''})`,
    )
  }
  const refs: IssueRef[] = [
    ...(parentBroken && parent
      ? [{ id: parent.id, key: issueKey(parent.projectKey, parent.number), number: parent.number, title: parent.title }]
      : []),
    ...brokenChildren.map(({ id, number, title }) => ({
      id,
      key: issueKey(subject.projectKey, number),
      number,
      title,
    })),
  ].sort((a, b) => a.number - b.number)
  throw new HierarchyRuleError(
    `Can't change ${issueKey(subject.projectKey, subject.number)} to ${target.type.name}: ${parts.join('; ')}. Remove those links first.`,
    {
      field: 'typeId',
      conflicts: { count: refs.length, issues: refs.slice(0, CONFLICT_LIST_LIMIT) },
    },
  )
}

/** Steps 2 to 4 of creating an issue: finds the parent and type, and checks D1. */
export async function resolveCreateType(
  executor: Executor,
  input: { projectId: string; typeId?: string; parentId?: string },
): Promise<{ typeId: string; parentId: string | null; path: string[]; depth: number }> {
  const h = await loadProjectHierarchy(executor, input.projectId)

  let parent: KeyedIssueRow | null = null
  if (input.parentId) {
    parent = await getIssueRow(executor, input.parentId)
    if (!parent) throw ruleError('Parent issue not found', 'parentId')
    assertSameProject(input.projectId, parent, 'parentId', 'parent')
  }

  let type: IssueType
  if (input.typeId) {
    const found = findType(h, input.typeId)
    if (!found) throw ruleError('Issue type not found', 'typeId')
    type = found.type
  } else if (parent) {
    const next = defaultChildType(h, parent.typeId)
    if (next) {
      type = next
    } else {
      if (modeOf(h) === 'free') throw new Error('The hierarchy has no default issue type')
      const parentType = findType(h, parent.typeId)
      const below = parentType ? h.levels[parentType.levelIndex + 1] : undefined
      if (!parentType || !below) {
        throw ruleError(`${issueKey(parent.projectKey, parent.number)} is on the bottom level, so it can't have child issues.`, 'parentId')
      }
      if (modeOf(h) === 'strict') throw ruleError(`The "${below.name}" level has no issue types yet.`, 'typeId')
      throw ruleError(`No level below "${h.levels[parentType.levelIndex].name}" has issue types yet.`, 'typeId')
    }
  } else {
    const fallback = defaultType(h)
    if (!fallback) throw new Error('The hierarchy has no default issue type')
    type = fallback
  }

  if (parent) {
    assertParentAllowed(h, type.id, { key: issueKey(parent.projectKey, parent.number), typeId: parent.typeId })
    await assertDepthAllowed(executor, h, parent)
  }
  return { typeId: type.id, parentId: parent?.id ?? null, ...positionUnder(parent) }
}

/** Where a re-parent puts an issue: its new section, new position, and the position it leaves. */
export interface Placement {
  sectionId: string | null
  position: TreePosition
  old: TreePosition
}

/**
 * Checks a PATCH that includes `typeId` and/or `parentId` (steps 2 to 6 of the spec).
 * Throws HierarchyRuleError when it must be refused. `placement` is set when the body has `parentId`.
 */
export async function checkIssueUpdate(
  executor: Executor,
  id: string,
  body: { typeId?: string; parentId?: string | null },
): Promise<{ placement?: Placement }> {
  const current = await getIssueRow(executor, id)
  if (!current) throw new HierarchyRuleError('Not found', { status: 404 })
  const h = await loadProjectHierarchy(executor, current.projectId)

  const newType = body.typeId !== undefined ? findType(h, body.typeId) : null
  if (body.typeId !== undefined && !newType) throw ruleError('Issue type not found', 'typeId')

  // The parent the issue will have after the update.
  let parent: KeyedIssueRow | null = null
  if (typeof body.parentId === 'string') {
    parent = await getIssueRow(executor, body.parentId)
    if (!parent) throw ruleError('Parent issue not found', 'parentId')
    assertSameProject(current.projectId, parent, 'parentId', 'parent')
    assertNoCycle(current, parent)
  } else if (body.parentId === undefined && current.parentId) {
    parent = await getIssueRow(executor, current.parentId)
  }

  const currentType = findType(h, current.typeId)
  if (newType && newType.levelIndex !== currentType?.levelIndex) {
    await assertTypeChangeAllowed(executor, h, current, newType.type.id, parent)
  } else if (typeof body.parentId === 'string' && parent) {
    assertParentAllowed(h, newType?.type.id ?? current.typeId, {
      key: issueKey(parent.projectKey, parent.number),
      typeId: parent.typeId,
    })
  }
  if (typeof body.parentId === 'string' && parent) {
    await assertDepthAllowed(executor, h, parent, current.id)
    await assertNoExtraProjects(executor, current)
  }
  // The section and position to write with the parent. None when the body doesn't change the parent.
  if (body.parentId === undefined) return {}
  return {
    placement: {
      sectionId: await sectionForParent(executor, current, body.parentId),
      position: positionUnder(parent),
      old: { path: current.path, depth: current.depth },
    },
  }
}

// ---------------------------------------------------------------------------------------
// Ranks

/**
 * I13: ranks are unique across issue.rank and issue_project.rank together, so every rank lookup
 * reads both tables. The rank for a new issue (or a new extra placement): after every existing one.
 */
export async function rankForNewIssue(executor: Executor): Promise<string> {
  const result = await executor.execute<{ rank: string | null }>(sql`
    select max(r.rank collate "C") as rank
    from (select rank from issue union all select rank from issue_project) r
  `)
  return rankBetween(result.rows[0]?.rank ?? null, null)
}

/**
 * The closest rank (over both tables) after or before `rank`, leaving out `excludeRank`, which is
 * the rank the moved item has now and is about to give up.
 */
async function neighbourRank(
  executor: Executor,
  rank: string,
  direction: 'next' | 'previous',
  excludeRank: string,
): Promise<string | null> {
  const compare = direction === 'next' ? sql`>` : sql`<`
  const order = direction === 'next' ? sql`asc` : sql`desc`
  const result = await executor.execute<{ rank: string }>(sql`
    select r.rank
    from (select rank from issue union all select rank from issue_project) r
    where r.rank collate "C" ${compare} ${rank}::text collate "C" and r.rank <> ${excludeRank}::text
    order by r.rank collate "C" ${order}
    limit 1
  `)
  return result.rows[0]?.rank ?? null
}

/** What a move writes. With `extraProjectId`, only that issue_project row's rank changes. */
export interface MovePlan {
  parentId: string | null
  sectionId: string | null
  rank: string
  extraProjectId: string | null
  /** The issue's type after the move: its current one unless the request names another. */
  typeId: string
  /** The issue's new position in the tree, and the one it leaves. */
  path: string[]
  depth: number
  old: TreePosition
}

/**
 * Validates a move and works out where it lands. Returns the new parent, section and rank for the
 * caller to write in the same transaction (applyMove). `parentId: undefined` keeps the current parent.
 * `typeId` also changes the type: it must fit the new parent and the issue's children. At the
 * top level the order is that of one project: the home project, or the extra project named by
 * `projectId`. Under a parent the order is always issue.rank.
 */
export async function planMove(
  executor: Executor,
  id: string,
  body: { parentId?: string | null; beforeId?: string; afterId?: string; projectId?: string; typeId?: string },
): Promise<MovePlan> {
  const current = await getIssueRow(executor, id)
  if (!current) throw new HierarchyRuleError('Not found', { status: 404 })

  const targetParentId = body.parentId === undefined ? current.parentId : body.parentId
  const h = typeof body.parentId === 'string' || body.typeId !== undefined ? await loadProjectHierarchy(executor, current.projectId) : null
  let newType = current.typeId
  let currentTypeLevel: number | undefined
  if (h && body.typeId !== undefined) {
    const found = findType(h, body.typeId)
    if (!found) throw ruleError('Issue type not found', 'typeId')
    newType = found.type.id
    currentTypeLevel = findType(h, current.typeId)?.levelIndex
  }
  let position: TreePosition = { path: current.path, depth: current.depth }
  if (typeof body.parentId === 'string' && h) {
    const parent = await getIssueRow(executor, body.parentId)
    if (!parent) throw ruleError('Parent issue not found', 'parentId')
    assertSameProject(current.projectId, parent, 'parentId', 'parent')
    assertNoCycle(current, parent)
    assertParentAllowed(h, newType, {
      key: issueKey(parent.projectKey, parent.number),
      typeId: parent.typeId,
    })
    await assertDepthAllowed(executor, h, parent, current.id)
    await assertNoExtraProjects(executor, current)
    position = positionUnder(parent)
  } else if (body.parentId === null) {
    position = positionUnder(null)
  }
  if (h && body.typeId !== undefined) {
    const found = findType(h, body.typeId)
    if (found && found.levelIndex !== currentTypeLevel) await assertTypeChangeAllowed(executor, h, current, found.type.id, null)
  }
  const sectionId = await sectionForParent(executor, current, targetParentId)
  const topLevel = targetParentId === null

  // Whose order changes: the home project's, unless the request names one of the item's extra projects.
  let listProjectId = current.projectId
  let extraProjectId: string | null = null
  let currentRank = current.rank
  if (topLevel && body.projectId !== undefined && body.projectId !== current.projectId) {
    const [target] = await executor.select({ name: project.name }).from(project).where(eq(project.id, body.projectId))
    if (!target) throw ruleError('Project not found', 'projectId')
    const key = issueKey(current.projectKey, current.number)
    if (current.parentId !== null) {
      const [home] = await executor.select({ name: project.name }).from(project).where(eq(project.id, current.projectId))
      throw ruleError(`${key} is in ${home?.name ?? 'its project'}. Open it there to move it to the top level.`, 'projectId')
    }
    const [placement] = await executor
      .select({ rank: issueProject.rank })
      .from(issueProject)
      .where(and(eq(issueProject.issueId, id), eq(issueProject.projectId, body.projectId)))
    if (!placement) throw ruleError(`${key} isn't in ${target.name}.`, 'projectId')
    listProjectId = body.projectId
    extraProjectId = body.projectId
    currentRank = placement.rank
  }
  const old: TreePosition = { path: current.path, depth: current.depth }
  const plan = (rank: string): MovePlan => ({
    parentId: targetParentId,
    sectionId,
    rank,
    extraProjectId,
    typeId: newType,
    path: position.path,
    depth: position.depth,
    old,
  })

  /** A row's rank in the list being reordered, or null when it isn't in that list. */
  const rankInList = async (row: KeyedIssueRow): Promise<string | null> => {
    if (!topLevel) return row.projectId === current.projectId ? row.rank : null
    if (row.projectId === listProjectId) return row.rank
    const [placement] = await executor
      .select({ rank: issueProject.rank })
      .from(issueProject)
      .where(and(eq(issueProject.issueId, row.id), eq(issueProject.projectId, listProjectId)))
    return placement?.rank ?? null
  }

  const siblingField = body.afterId ? 'afterId' : 'beforeId'
  const siblingId = body.afterId ?? body.beforeId
  let siblingRank: string | null = null
  if (siblingId) {
    const sibling = await getIssueRow(executor, siblingId)
    if (!sibling) throw ruleError('Sibling issue not found', siblingField)
    if (sibling.id === current.id) throw ruleError("An issue can't be placed next to itself.", siblingField)
    siblingRank = await rankInList(sibling)
    if (siblingRank === null) {
      throw ruleError(`${issueKey(sibling.projectKey, sibling.number)} is in another project.`, siblingField)
    }
    if ((sibling.parentId ?? null) !== targetParentId) {
      throw ruleError(`${issueKey(sibling.projectKey, sibling.number)} doesn't have the same parent.`, siblingField)
    }
  }

  let placeAfter: string | null = body.afterId ? siblingRank : null
  if (siblingRank === null) {
    // Neither given: go after the last sibling under the target parent (or in the project's list at the top level).
    let lastRank: string | undefined
    if (topLevel) {
      const result = await executor.execute<{ rank: string }>(sql`
        select r.rank
        from (
          select i.rank, i.id from issue i where i.parent_id is null and i.project_id = ${listProjectId}::uuid
          union all
          select ip.rank, ip.issue_id from issue_project ip where ip.project_id = ${listProjectId}::uuid
        ) r
        where r.id <> ${id}::uuid
        order by r.rank collate "C" desc
        limit 1
      `)
      lastRank = result.rows[0]?.rank
    } else {
      const [last] = await executor
        .select({ rank: issue.rank })
        .from(issue)
        .where(and(eq(issue.parentId, targetParentId), eq(issue.projectId, current.projectId), ne(issue.id, id)))
        .orderBy(sql`${rankOrder} desc`)
        .limit(1)
      lastRank = last?.rank
    }
    if (lastRank === undefined) return plan(currentRank)
    placeAfter = lastRank
  }

  if (placeAfter !== null) {
    const next = await neighbourRank(executor, placeAfter, 'next', currentRank)
    return plan(rankBetween(placeAfter, next))
  }
  // beforeId: the sibling's rank is set here.
  const before = siblingRank as string
  const previous = await neighbourRank(executor, before, 'previous', currentRank)
  return plan(rankBetween(previous, before))
}

/**
 * Plans promoting an issue one level: under its grandparent (or at the top level), directly after
 * its old parent. `typeId` changes the type in the same step. The grandparent is read here, under
 * the lock, so a stale page can't promote to the wrong place.
 */
export async function planPromotion(executor: Executor, id: string, typeId?: string): Promise<MovePlan> {
  const current = await getIssueRow(executor, id)
  if (!current) throw new HierarchyRuleError('Not found', { status: 404 })
  if (!current.parentId) {
    throw ruleError(`${issueKey(current.projectKey, current.number)} is already at the top level.`)
  }
  const parent = await getIssueRow(executor, current.parentId)
  if (!parent) throw new Error('An issue has a parent that does not exist')
  return planMove(executor, id, { parentId: parent.parentId, afterId: parent.id, typeId })
}

/**
 * Writes a planned move in the caller's transaction (which holds the hierarchy lock). When the
 * issue's place in the tree changes, the issue, its descendants and the new parent are locked first and
 * the descendants are rewritten in one statement. Otherwise only the issue is updated.
 */
export async function applyMove(tx: Tx, id: string, plan: MovePlan): Promise<IssueRow> {
  const to: TreePosition = { path: plan.path, depth: plan.depth }
  const moved = !samePosition(plan.old, to)
  if (moved) await lockForReparent(tx, id, plan.parentId)
  const [updated] = await tx
    .update(issue)
    .set({
      parentId: plan.parentId,
      sectionId: plan.sectionId,
      rank: plan.rank,
      typeId: plan.typeId,
      path: plan.path,
      depth: plan.depth,
    })
    .where(eq(issue.id, id))
    .returning()
  if (moved) await rebaseDescendants(tx, id, plan.old, to)
  return updated
}

// ---------------------------------------------------------------------------------------
// Hierarchy configuration rules

function outOfRange(): HierarchyRuleError {
  return ruleError('Position is out of range', 'position')
}

/** I3: names are unique (case-insensitive) among the levels of a scheme, and among its types across all levels. */
export function assertUniqueName(h: Hierarchy, kind: 'level' | 'type', name: string, excludeId?: string): void {
  const wanted = name.trim().toLowerCase()
  const existing: { id: string; name: string }[] =
    kind === 'level' ? h.levels : h.levels.flatMap((level) => level.types)
  if (existing.some((item) => item.id !== excludeId && item.name.trim().toLowerCase() === wanted)) {
    throw ruleError(
      kind === 'level'
        ? `A level named "${name.trim()}" already exists.`
        : `An issue type named "${name.trim()}" already exists.`,
      'name',
    )
  }
}

/** Moves the item at `from` to index `to`. */
export function moveItem<T>(items: T[], from: number, to: number): T[] {
  const next = [...items]
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  return next
}

/** Adding a level in the middle is refused when issues have parents across the gap. */
export async function checkLevelInsert(
  executor: Executor,
  schemeId: string,
  h: Hierarchy,
  position: number,
): Promise<void> {
  const n = h.levels.length
  if (position > n) throw outOfRange()
  if (position === 0 || position === n) return
  if (modeOf(h) !== 'strict') return
  const upper = h.levels[position - 1]
  const lower = h.levels[position]
  const upperIds = new Set(upper.types.map((t) => t.id))
  const lowerIds = new Set(lower.types.map((t) => t.id))
  const links = (await loadTypeLinks(executor, childInScheme(schemeId))).filter(
    (l) => upperIds.has(l.parentTypeId) && lowerIds.has(l.childTypeId),
  )
  if (links.length === 0) return
  const conflicts = await linkedConflicts(executor, { child: links }, childInScheme(schemeId))
  throw new HierarchyRuleError(
    `Can't add a level between "${upper.name}" and "${lower.name}": ${plural(conflicts.count, 'issue')} on "${lower.name}" have a parent on "${upper.name}". Remove those parent links first.`,
    { conflicts },
  )
}

/** Reordering levels is refused when it would break a parent link. */
export async function checkLevelMove(
  executor: Executor,
  schemeId: string,
  h: Hierarchy,
  level: HierarchyLevel,
  position: number,
): Promise<void> {
  if (position > h.levels.length - 1) throw outOfRange()
  const reordered = moveItem(h.levels, level.position, position)
  const indexes = levelIndexByType({ levels: reordered })
  const mode = modeOf(h)
  const broken = brokenLinks(await loadTypeLinks(executor, childInScheme(schemeId)), indexes, mode)
  if (broken.length === 0) return
  const conflicts = await linkedConflicts(executor, { child: broken }, childInScheme(schemeId))
  throw new HierarchyRuleError(
    `Can't move the "${level.name}" level there: ${plural(conflicts.count, 'issue')} would no longer be ${mode === 'strict' ? 'one level' : 'on a level'} below their parent. Remove those parent links first.`,
    { conflicts },
  )
}

export async function checkLevelDelete(executor: Executor, h: Hierarchy, level: HierarchyLevel): Promise<void> {
  if (h.levels.length === 1) throw ruleError("Can't delete the only level.")
  const defaultOnLevel = level.types.find((t) => t.isDefault)
  if (defaultOnLevel) {
    throw ruleError(
      `Can't delete the "${level.name}" level because it holds the default type "${defaultOnLevel.name}". Make a type on another level the default first.`,
    )
  }
  if (level.types.some((t) => t.issueCount > 0)) {
    const ids = level.types.map((t) => sql`${t.id}::uuid`)
    const conflicts = await conflictsFor(executor, sql`${issue.typeId} in (${sql.join(ids, sql`, `)})`)
    throw new HierarchyRuleError(
      `Can't delete the "${level.name}" level: ${plural(conflicts.count, 'issue')} use its types. Change their type first.`,
      { conflicts },
    )
  }
}

/**
 * Moving a type to another level is refused when a parent or child link of any issue of that
 * type would no longer fit the scheme's mode (one level apart when strict, parent above child
 * when flexible, never in free mode). Reordering within a level is always fine.
 */
export async function checkTypeMove(
  executor: Executor,
  schemeId: string,
  h: Hierarchy,
  type: IssueType,
  target: HierarchyLevel,
  position: number,
): Promise<void> {
  const remaining = target.types.filter((t) => t.id !== type.id)
  if (position > remaining.length) throw outOfRange()
  if (target.id === type.levelId) return
  const indexes = levelIndexByType(h)
  indexes.set(type.id, target.position)
  const mode = modeOf(h)
  const broken = brokenLinks(await loadTypeLinks(executor, childInScheme(schemeId)), indexes, mode).filter(
    (l) => l.childTypeId === type.id || l.parentTypeId === type.id,
  )
  if (broken.length === 0) return
  const conflicts = await linkedConflicts(
    executor,
    {
      child: broken.filter((l) => l.childTypeId === type.id),
      parent: broken.filter((l) => l.parentTypeId === type.id),
    },
    childInScheme(schemeId),
  )
  throw new HierarchyRuleError(
    `Can't move the "${type.name}" type to "${target.name}": ${plural(conflicts.count, 'issue')} of that type have a parent or child issues that would no longer be ${mode === 'strict' ? 'one level apart' : 'on the right levels'}. Remove those links first.`,
    { conflicts },
  )
}

export async function checkTypeDelete(executor: Executor, type: IssueType): Promise<void> {
  if (type.isDefault) {
    throw ruleError(
      `Can't delete the "${type.name}" type because it's the default type. Make another type the default first.`,
    )
  }
  if (type.issueCount > 0) {
    const conflicts = await conflictsFor(executor, eq(issue.typeId, type.id))
    throw new HierarchyRuleError(
      `Can't delete the "${type.name}" type: ${plural(conflicts.count, 'issue')} use it. Change their type first.`,
      { conflicts },
    )
  }
}

/** I4: writes contiguous level positions in the given order. */
export async function applyLevelOrder(executor: Executor, ids: string[]): Promise<void> {
  for (const [position, id] of ids.entries()) {
    await executor.update(hierarchyLevel).set({ position }).where(eq(hierarchyLevel.id, id))
  }
}

/** I4: writes contiguous type positions, within one level, in the given order. */
export async function applyTypeOrder(executor: Executor, levelId: string, ids: string[]): Promise<void> {
  for (const [position, id] of ids.entries()) {
    await executor.update(issueType).set({ levelId, position }).where(eq(issueType.id, id))
  }
}
