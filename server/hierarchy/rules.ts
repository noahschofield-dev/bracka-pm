// The one place that enforces the issue hierarchy rules. Routes call these functions and
// never re-implement a rule. Every write that can change the tree or the hierarchy runs
// inside withHierarchyLock, so the checks below are race-free.
import { and, asc, eq, isNull, ne, sql, type SQL } from 'drizzle-orm'
import type { Context } from 'hono'
import type { z } from 'zod'
import type { ApiErrorBody } from '../../shared/api.ts'
import {
  brokenLinks,
  defaultType,
  findType,
  isParentLevel,
  levelIndexByType,
  type Hierarchy,
  type HierarchyConflicts,
  type HierarchyLevel,
  type IssueRef,
  type IssueType,
  type IssueTypeIconName,
  type TypeLink,
  CONFLICT_LIST_LIMIT,
} from '../../shared/hierarchy.ts'
import { issueKey } from '../../shared/issue.ts'
import { rankBetween } from '../../shared/rank.ts'
import { db } from '../db/index.ts'
import { hierarchyLevel, issue, issueType, project } from '../db/schema.ts'
import { conflictsFor, getAncestors, rankOrder, type Executor, type IssueRow } from './queries.ts'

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

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`

function ruleError(message: string, field?: string): HierarchyRuleError {
  return new HierarchyRuleError(message, { field })
}

// ---------------------------------------------------------------------------------------
// Loading

export async function loadHierarchy(executor: Executor): Promise<Hierarchy> {
  const levels = await executor.select().from(hierarchyLevel).orderBy(asc(hierarchyLevel.position))
  const types = await executor.select().from(issueType).orderBy(asc(issueType.position))
  const counts = await executor
    .select({ typeId: issue.typeId, count: sql<number>`count(*)::int` })
    .from(issue)
    .groupBy(issue.typeId)
  const countByType = new Map(counts.map((row) => [row.typeId, row.count]))
  return {
    levels: levels.map((level) => ({
      id: level.id,
      name: level.name,
      position: level.position,
      types: types
        .filter((type) => type.levelId === level.id)
        .map((type) => ({
          id: type.id,
          levelId: type.levelId,
          name: type.name,
          icon: type.icon as IssueTypeIconName,
          color: type.color,
          position: type.position,
          isDefault: type.isDefault,
          issueCount: countByType.get(type.id) ?? 0,
        })),
    })),
  }
}

/** How many parent links exist between issues of each pair of types. */
export async function loadTypeLinks(executor: Executor): Promise<TypeLink[]> {
  const result = await executor.execute<{ child_type_id: string; parent_type_id: string; count: number }>(sql`
    select c.type_id as child_type_id, p.type_id as parent_type_id, count(*)::int as count
    from issue c join issue p on c.parent_id = p.id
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

/** Issues that are on one side of the given type links (children, parents, or both). */
async function linkedConflicts(
  executor: Executor,
  sides: { child?: TypeLink[]; parent?: TypeLink[] },
): Promise<HierarchyConflicts> {
  const cond = (links: TypeLink[]) =>
    sql.join(
      links.map((l) => sql`(c.type_id = ${l.childTypeId}::uuid and p.type_id = ${l.parentTypeId}::uuid)`),
      sql` or `,
    )
  const branches: SQL[] = []
  if (sides.child?.length)
    branches.push(sql`select c.id from issue c join issue p on c.parent_id = p.id where ${cond(sides.child)}`)
  if (sides.parent?.length)
    branches.push(sql`select p.id from issue c join issue p on c.parent_id = p.id where ${cond(sides.parent)}`)
  if (branches.length === 0) return { count: 0, issues: [] }
  return conflictsFor(executor, sql`${issue.id} in (${sql.join(branches, sql` union `)})`)
}

// ---------------------------------------------------------------------------------------
// Issue rules

/** D1: a parent must sit on the level directly above, and top-level issues have no parent. */
export function assertParentAllowed(
  h: Hierarchy,
  typeId: string,
  parent: { key: string; typeId: string },
): void {
  const type = findType(h, typeId)
  if (!type) throw ruleError('Issue type not found', 'typeId')
  if (type.levelIndex === 0) {
    throw ruleError(
      `${type.type.name} issues are on the top level ("${h.levels[0].name}"), so they can't have a parent.`,
      'parentId',
    )
  }
  const parentType = findType(h, parent.typeId)
  if (!parentType || !isParentLevel(type.levelIndex, parentType.levelIndex)) {
    const parentLevel = parentType ? h.levels[parentType.levelIndex].name : 'unknown'
    throw ruleError(
      `${parent.key} is on the "${parentLevel}" level. A ${type.type.name}'s parent must be on the "${h.levels[type.levelIndex - 1].name}" level.`,
      'parentId',
    )
  }
}

/** An issue can't be its own parent or sit under one of its own descendants. */
export async function assertNoCycle(executor: Executor, subject: KeyedIssueRow, parentId: string): Promise<void> {
  const cycle =
    parentId === subject.id || (await getAncestors(executor, parentId)).some((a) => a.id === subject.id)
  if (cycle) {
    throw ruleError(
      `${issueKey(subject.projectKey, subject.number)} can't be its own parent or sit under one of its own descendants.`,
      'parentId',
    )
  }
}

/** D4: changing to a type on another level must leave the parent and every child one level apart. */
export async function assertTypeChangeAllowed(
  executor: Executor,
  h: Hierarchy,
  subject: KeyedIssueRow,
  newTypeId: string,
  parent: KeyedIssueRow | null,
): Promise<void> {
  const target = findType(h, newTypeId)
  if (!target) throw ruleError('Issue type not found', 'typeId')
  const parentType = parent ? findType(h, parent.typeId) : null
  const parentBroken = !!parent && (!parentType || !isParentLevel(target.levelIndex, parentType.levelIndex))

  const children = await executor
    .select({ id: issue.id, number: issue.number, title: issue.title, typeId: issue.typeId })
    .from(issue)
    .where(eq(issue.parentId, subject.id))
    .orderBy(asc(issue.number))
  const brokenChildren = children.filter((child) => {
    const childType = findType(h, child.typeId)
    return !childType || !isParentLevel(childType.levelIndex, target.levelIndex)
  })
  if (!parentBroken && brokenChildren.length === 0) return

  const parts: string[] = []
  if (parentBroken && parent) parts.push(`its parent ${issueKey(parent.projectKey, parent.number)} would no longer be one level up`)
  if (brokenChildren.length > 0) {
    const keys = brokenChildren.slice(0, 5).map((child) => issueKey(subject.projectKey, child.number))
    const more = brokenChildren.length - keys.length
    parts.push(
      `${plural(brokenChildren.length, 'child issue')} would no longer be one level down (${keys.join(', ')}${more > 0 ? `, and ${more} more` : ''})`,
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
): Promise<{ typeId: string; parentId: string | null }> {
  const h = await loadHierarchy(executor)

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
    const parentType = findType(h, parent.typeId)
    const below = parentType ? h.levels[parentType.levelIndex + 1] : undefined
    if (!below) {
      throw ruleError(`${issueKey(parent.projectKey, parent.number)} is on the bottom level, so it can't have child issues.`, 'parentId')
    }
    if (below.types.length === 0) throw ruleError(`The "${below.name}" level has no issue types yet.`, 'typeId')
    type = below.types[0]
  } else {
    const fallback = defaultType(h)
    if (!fallback) throw new Error('The hierarchy has no default issue type')
    type = fallback
  }

  if (parent) assertParentAllowed(h, type.id, { key: issueKey(parent.projectKey, parent.number), typeId: parent.typeId })
  return { typeId: type.id, parentId: parent?.id ?? null }
}

/**
 * Checks a PATCH that includes `typeId` and/or `parentId` (steps 2 to 6 of the spec).
 * Throws HierarchyRuleError when it must be refused.
 */
export async function checkIssueUpdate(
  executor: Executor,
  id: string,
  body: { typeId?: string; parentId?: string | null },
): Promise<void> {
  const current = await getIssueRow(executor, id)
  if (!current) throw new HierarchyRuleError('Not found', { status: 404 })
  const h = await loadHierarchy(executor)

  const newType = body.typeId !== undefined ? findType(h, body.typeId) : null
  if (body.typeId !== undefined && !newType) throw ruleError('Issue type not found', 'typeId')

  // The parent the issue will have after the update.
  let parent: KeyedIssueRow | null = null
  if (typeof body.parentId === 'string') {
    parent = await getIssueRow(executor, body.parentId)
    if (!parent) throw ruleError('Parent issue not found', 'parentId')
    assertSameProject(current.projectId, parent, 'parentId', 'parent')
    await assertNoCycle(executor, current, body.parentId)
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
}

// ---------------------------------------------------------------------------------------
// Ranks

/** The rank for a new issue: after every existing issue. */
export async function rankForNewIssue(executor: Executor): Promise<string> {
  const [last] = await executor.select({ rank: issue.rank }).from(issue).orderBy(sql`${rankOrder} desc`).limit(1)
  return rankBetween(last?.rank ?? null, null)
}

async function neighbourRank(
  executor: Executor,
  rank: string,
  direction: 'next' | 'previous',
  excludeId: string,
): Promise<string | null> {
  const compare =
    direction === 'next'
      ? sql`${issue.rank} collate "C" > ${rank}::text collate "C"`
      : sql`${issue.rank} collate "C" < ${rank}::text collate "C"`
  const [row] = await executor
    .select({ rank: issue.rank })
    .from(issue)
    .where(and(compare, ne(issue.id, excludeId)))
    .orderBy(sql`${rankOrder} ${direction === 'next' ? sql`asc` : sql`desc`}`)
    .limit(1)
  return row?.rank ?? null
}

/**
 * Validates a move and works out where it lands. Returns the new parent and rank for the
 * caller to write in the same transaction. `parentId: undefined` keeps the current parent.
 */
export async function planMove(
  executor: Executor,
  id: string,
  body: { parentId?: string | null; beforeId?: string; afterId?: string },
): Promise<{ parentId: string | null; rank: string }> {
  const current = await getIssueRow(executor, id)
  if (!current) throw new HierarchyRuleError('Not found', { status: 404 })

  const targetParentId = body.parentId === undefined ? current.parentId : body.parentId
  if (typeof body.parentId === 'string') {
    const parent = await getIssueRow(executor, body.parentId)
    if (!parent) throw ruleError('Parent issue not found', 'parentId')
    assertSameProject(current.projectId, parent, 'parentId', 'parent')
    await assertNoCycle(executor, current, body.parentId)
    assertParentAllowed(await loadHierarchy(executor), current.typeId, {
      key: issueKey(parent.projectKey, parent.number),
      typeId: parent.typeId,
    })
  }

  const siblingField = body.afterId ? 'afterId' : 'beforeId'
  const siblingId = body.afterId ?? body.beforeId
  let sibling: KeyedIssueRow | null = null
  if (siblingId) {
    sibling = await getIssueRow(executor, siblingId)
    if (!sibling) throw ruleError('Sibling issue not found', siblingField)
    if (sibling.id === current.id) throw ruleError("An issue can't be placed next to itself.", siblingField)
    assertSameProject(current.projectId, sibling, siblingField, 'sibling')
    if ((sibling.parentId ?? null) !== targetParentId) {
      throw ruleError(`${issueKey(sibling.projectKey, sibling.number)} doesn't have the same parent.`, siblingField)
    }
  }

  let placeAfter: { rank: string } | null = body.afterId ? sibling : null
  if (!sibling) {
    // Neither given: go after the last sibling under the target parent.
    const [last] = await executor
      .select()
      .from(issue)
      .where(
        and(
          targetParentId ? eq(issue.parentId, targetParentId) : isNull(issue.parentId),
          eq(issue.projectId, current.projectId),
          ne(issue.id, id),
        ),
      )
      .orderBy(sql`${rankOrder} desc`)
      .limit(1)
    if (!last) return { parentId: targetParentId, rank: current.rank }
    placeAfter = last
  }

  if (placeAfter) {
    const next = await neighbourRank(executor, placeAfter.rank, 'next', id)
    return { parentId: targetParentId, rank: rankBetween(placeAfter.rank, next) }
  }
  // beforeId: sibling is set here.
  const before = sibling as KeyedIssueRow
  const previous = await neighbourRank(executor, before.rank, 'previous', id)
  return { parentId: targetParentId, rank: rankBetween(previous, before.rank) }
}

// ---------------------------------------------------------------------------------------
// Hierarchy configuration rules

function outOfRange(): HierarchyRuleError {
  return ruleError('Position is out of range', 'position')
}

/** I3: names are unique (case-insensitive) among levels, and among types across all levels. */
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
export async function checkLevelInsert(executor: Executor, h: Hierarchy, position: number): Promise<void> {
  const n = h.levels.length
  if (position > n) throw outOfRange()
  if (position === 0 || position === n) return
  const upper = h.levels[position - 1]
  const lower = h.levels[position]
  const upperIds = new Set(upper.types.map((t) => t.id))
  const lowerIds = new Set(lower.types.map((t) => t.id))
  const links = (await loadTypeLinks(executor)).filter(
    (l) => upperIds.has(l.parentTypeId) && lowerIds.has(l.childTypeId),
  )
  if (links.length === 0) return
  const conflicts = await linkedConflicts(executor, { child: links })
  throw new HierarchyRuleError(
    `Can't add a level between "${upper.name}" and "${lower.name}": ${plural(conflicts.count, 'issue')} on "${lower.name}" have a parent on "${upper.name}". Remove those parent links first.`,
    { conflicts },
  )
}

/** Reordering levels is refused when it would break a parent link. */
export async function checkLevelMove(
  executor: Executor,
  h: Hierarchy,
  level: HierarchyLevel,
  position: number,
): Promise<void> {
  if (position > h.levels.length - 1) throw outOfRange()
  const reordered = moveItem(h.levels, level.position, position)
  const indexes = levelIndexByType({ levels: reordered })
  const broken = brokenLinks(await loadTypeLinks(executor), indexes)
  if (broken.length === 0) return
  const conflicts = await linkedConflicts(executor, { child: broken })
  throw new HierarchyRuleError(
    `Can't move the "${level.name}" level there: ${plural(conflicts.count, 'issue')} would no longer be one level below their parent. Remove those parent links first.`,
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
 * type would no longer be one level apart. Reordering within a level is always fine.
 */
export async function checkTypeMove(
  executor: Executor,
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
  const broken = brokenLinks(await loadTypeLinks(executor), indexes).filter(
    (l) => l.childTypeId === type.id || l.parentTypeId === type.id,
  )
  if (broken.length === 0) return
  const conflicts = await linkedConflicts(executor, {
    child: broken.filter((l) => l.childTypeId === type.id),
    parent: broken.filter((l) => l.parentTypeId === type.id),
  })
  throw new HierarchyRuleError(
    `Can't move the "${type.name}" type to "${target.name}": ${plural(conflicts.count, 'issue')} of that type have a parent or child issues that would no longer be one level apart. Remove those links first.`,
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
