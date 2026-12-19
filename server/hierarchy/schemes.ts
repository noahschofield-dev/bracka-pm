// Hierarchy schemes: a scheme owns levels and types, and each project uses one. Writes here run
// inside withHierarchyLock (the caller passes the transaction). The rules for the levels and
// types inside one scheme are in rules.ts.
import { asc, count, desc, eq, sql, type SQL } from 'drizzle-orm'
import {
  brokenLinks,
  levelIndexByType,
  maxDepthOf,
  modeOf,
  HIERARCHY_MODES,
  type HierarchyMode,
  type HierarchyScheme,
  type RuledHierarchy,
  type SchemeUpdate,
  type TypeMap,
  type TypeUsage,
} from '../../shared/hierarchy.ts'
import { hierarchyLevel, hierarchyScheme, issue, issueType, project } from '../db/schema.ts'
import { insertLevels, STARTER_HIERARCHY, type LevelSeed } from './defaults.ts'
import { conflictsFor, deeperThan, type Executor } from './queries.ts'
import {
  buildLevels,
  childInScheme,
  HierarchyRuleError,
  linkedConflicts,
  loadHierarchy,
  loadTypeLinks,
  plural,
  ruleError,
  type Tx,
} from './rules.ts'

type SchemeRow = typeof hierarchyScheme.$inferSelect

const notFound = () => new HierarchyRuleError('Not found', { status: 404 })

/** At most five names, then ", and N more". */
export function nameList(names: string[]): string {
  const shown = names.slice(0, 5)
  const more = names.length - shown.length
  return `${shown.join(', ')}${more > 0 ? `, and ${more} more` : ''}`
}

/** Every scheme, default first and then by name (case-insensitive). A fixed number of queries. */
export async function loadSchemes(executor: Executor): Promise<HierarchyScheme[]> {
  const schemes = await executor
    .select()
    .from(hierarchyScheme)
    .orderBy(desc(hierarchyScheme.isDefault), sql`lower(${hierarchyScheme.name})`, asc(hierarchyScheme.name))
  const levels = await executor.select().from(hierarchyLevel).orderBy(asc(hierarchyLevel.position))
  const types = await executor.select().from(issueType).orderBy(asc(issueType.position))
  const issueCounts = await executor
    .select({ typeId: issue.typeId, count: sql<number>`count(*)::int` })
    .from(issue)
    .groupBy(issue.typeId)
  const projectCounts = await executor
    .select({ schemeId: project.schemeId, count: sql<number>`count(*)::int` })
    .from(project)
    .groupBy(project.schemeId)
  const countByType = new Map(issueCounts.map((row) => [row.typeId, row.count]))
  const projectsByScheme = new Map(projectCounts.map((row) => [row.schemeId, row.count]))
  return schemes.map((scheme) => ({
    id: scheme.id,
    name: scheme.name,
    isDefault: scheme.isDefault,
    mode: scheme.mode,
    maxDepth: scheme.maxDepth,
    depthLabels: scheme.depthLabels,
    projectCount: projectsByScheme.get(scheme.id) ?? 0,
    levels: buildLevels(
      levels.filter((level) => level.schemeId === scheme.id),
      types,
      countByType,
    ),
  }))
}

export async function loadScheme(executor: Executor, id: string): Promise<HierarchyScheme | null> {
  const [row] = await executor.select().from(hierarchyScheme).where(eq(hierarchyScheme.id, id))
  if (!row) return null
  const [used] = await executor.select({ count: count() }).from(project).where(eq(project.schemeId, id))
  const hierarchy = await loadHierarchy(executor, id)
  return {
    id: row.id,
    name: row.name,
    isDefault: row.isDefault,
    mode: row.mode,
    maxDepth: row.maxDepth,
    depthLabels: row.depthLabels,
    projectCount: used.count,
    levels: hierarchy.levels,
  }
}

/** The id of the default scheme, or null when there is none. */
export async function defaultSchemeId(executor: Executor): Promise<string | null> {
  const [row] = await executor.select({ id: hierarchyScheme.id }).from(hierarchyScheme).where(eq(hierarchyScheme.isDefault, true))
  return row?.id ?? null
}

/** The scheme row, or a 404. */
export async function requireScheme(executor: Executor, id: string): Promise<SchemeRow> {
  const [row] = await executor.select().from(hierarchyScheme).where(eq(hierarchyScheme.id, id))
  if (!row) throw notFound()
  return row
}

/** I3: scheme names are unique (case-insensitive). */
async function assertSchemeNameFree(executor: Executor, name: string, excludeId?: string): Promise<void> {
  const wanted = name.trim().toLowerCase()
  const rows = await executor.select({ id: hierarchyScheme.id, name: hierarchyScheme.name }).from(hierarchyScheme)
  if (rows.some((row) => row.id !== excludeId && row.name.trim().toLowerCase() === wanted)) {
    throw ruleError(`A hierarchy scheme named "${name.trim()}" already exists.`, 'name')
  }
}

/**
 * Creates a scheme, empty (one level and one type, in `mode`) or as a copy of another (which keeps
 * its source's mode, max depth and depth labels). Returns its id.
 */
export async function createScheme(
  tx: Tx,
  input: { name: string; copyFromId?: string; mode?: HierarchyMode },
): Promise<string> {
  await assertSchemeNameFree(tx, input.name)
  let levels: readonly LevelSeed[] = STARTER_HIERARCHY
  let source: SchemeRow | undefined
  if (input.copyFromId) {
    ;[source] = await tx.select().from(hierarchyScheme).where(eq(hierarchyScheme.id, input.copyFromId))
    if (!source) throw ruleError('Scheme not found', 'copyFromId')
    const h = await loadHierarchy(tx, source.id)
    levels = h.levels.map((level) => ({
      name: level.name,
      types: level.types.map((type) => ({ name: type.name, icon: type.icon, color: type.color, isDefault: type.isDefault })),
    }))
  }
  const [row] = await tx
    .insert(hierarchyScheme)
    .values({
      name: input.name,
      isDefault: false,
      ...(source
        ? { mode: source.mode, maxDepth: source.maxDepth, depthLabels: source.depthLabels }
        : input.mode
          ? { mode: input.mode }
          : {}),
    })
    .returning({ id: hierarchyScheme.id })
  await insertLevels(tx, row.id, levels)
  return row.id
}

const MODE_STRICTNESS = Object.fromEntries(HIERARCHY_MODES.map((mode, index) => [mode, HIERARCHY_MODES.length - index])) as Record<
  HierarchyMode,
  number
>

const FREE_ONLY = 'Max depth and depth labels are only for free mode.'

/**
 * Changes a scheme's name, mode, max depth and depth labels in one write. Loosening the mode always
 * works. Tightening it, or setting a lower max depth, is refused while items would break the rule.
 */
export async function updateScheme(tx: Tx, id: string, changes: SchemeUpdate): Promise<void> {
  const row = await requireScheme(tx, id)
  if (changes.name !== undefined) await assertSchemeNameFree(tx, changes.name, id)

  const mode = changes.mode ?? row.mode
  let maxDepth = row.maxDepth
  let depthLabels = row.depthLabels
  if (mode === 'free') {
    if (changes.maxDepth !== undefined) maxDepth = changes.maxDepth
    if (changes.depthLabels !== undefined) depthLabels = changes.depthLabels
  } else {
    if (changes.maxDepth !== undefined && changes.maxDepth !== null) throw ruleError(FREE_ONLY, 'maxDepth')
    if (changes.depthLabels !== undefined && changes.depthLabels.length > 0) throw ruleError(FREE_ONLY, 'depthLabels')
    maxDepth = null
    depthLabels = []
  }

  if (MODE_STRICTNESS[mode] > MODE_STRICTNESS[row.mode]) {
    const h = await loadHierarchy(tx, id)
    const broken = brokenLinks(await loadTypeLinks(tx, childInScheme(id)), levelIndexByType(h), mode)
    if (broken.length > 0) {
      const conflicts = await linkedConflicts(tx, { child: broken }, childInScheme(id))
      const rule = mode === 'strict' ? "isn't exactly one level above them" : "isn't on a level above them"
      throw new HierarchyRuleError(
        `Can't change "${row.name}" to ${mode}: ${plural(conflicts.count, 'issue')} ${conflicts.count === 1 ? 'has' : 'have'} a parent that ${rule}. Change their parent or type first.`,
        { field: 'mode', conflicts },
      )
    }
  }

  if (maxDepth !== null && (row.maxDepth === null || maxDepth < row.maxDepth)) {
    const within = sql`i.project_id in (select p.id from project p where p.scheme_id = ${id}::uuid)`
    const conflicts = await conflictsFor(tx, sql`${issue.id} in ${deeperThan(within, maxDepth)}`)
    if (conflicts.count > 0) {
      throw new HierarchyRuleError(
        `Can't set the max depth to ${maxDepth}: ${plural(conflicts.count, 'issue')} ${conflicts.count === 1 ? 'is' : 'are'} deeper than that. Move them up first.`,
        { field: 'maxDepth', conflicts },
      )
    }
  }

  await tx
    .update(hierarchyScheme)
    .set({ ...(changes.name === undefined ? {} : { name: changes.name }), mode, maxDepth, depthLabels })
    .where(eq(hierarchyScheme.id, id))
}

/** Deletes a scheme that no project uses and that isn't the default. Its levels and types go with it. */
export async function deleteScheme(tx: Tx, id: string): Promise<void> {
  const row = await requireScheme(tx, id)
  if (row.isDefault) throw ruleError(`Can't delete "${row.name}" because it's the default scheme.`)
  const users = await tx
    .select({ name: project.name, archivedAt: project.archivedAt })
    .from(project)
    .where(eq(project.schemeId, id))
    .orderBy(sql`lower(${project.name})`, asc(project.key))
  if (users.length > 0) {
    const names = users.map((p) => (p.archivedAt ? `${p.name} (archived)` : p.name))
    throw ruleError(`Can't delete "${row.name}": it's used by ${nameList(names)}. Switch them to another scheme first.`)
  }
  await tx.delete(hierarchyScheme).where(eq(hierarchyScheme.id, id))
}

/**
 * Checks that every type in `usage` can be replaced by a type of `target`, that the parent links
 * among the affected issues (children matching `childWhere`, a condition on alias `c`) fit the
 * target's mode, and that no tree gets deeper than its max depth (counted from the root issues
 * under the root of each tree in `depthScope`: `within` is a condition on alias `i`, `rootDepth` the stored
 * depth of the root). Returns old type id -> new type id. Writes nothing.
 */
export async function checkTypeMapping(
  executor: Executor,
  input: {
    usage: TypeUsage[]
    childWhere: SQL
    depthScope: { within: SQL; rootDepth: number }
    target: RuledHierarchy & { name: string }
    typeMap?: TypeMap
    action: string
  },
): Promise<Map<string, string>> {
  const mapping = new Map<string, string>()
  if (input.usage.length === 0) return mapping

  const missing = input.usage.filter((u) => !input.typeMap?.[u.typeId])
  if (missing.length > 0) {
    const list = nameList(missing.map((u) => `${u.name} (${plural(u.count, 'issue')})`))
    throw ruleError(`Choose a type in "${input.target.name}" for ${list}.`, 'typeMap')
  }
  const targetLevels = levelIndexByType(input.target)
  for (const u of input.usage) {
    const mapped = input.typeMap![u.typeId]
    if (!targetLevels.has(mapped)) throw ruleError('Issue type not found', 'typeMap')
    mapping.set(u.typeId, mapped)
  }

  const newLevels = new Map<string, number>()
  for (const [oldId, newId] of mapping) newLevels.set(oldId, targetLevels.get(newId)!)
  const mode = modeOf(input.target)
  const broken = brokenLinks(await loadTypeLinks(executor, input.childWhere), newLevels, mode)
  if (broken.length > 0) {
    const conflicts = await linkedConflicts(executor, { child: broken }, input.childWhere)
    throw new HierarchyRuleError(
      mode === 'strict'
        ? `${input.action}: ${plural(conflicts.count, 'issue')} would no longer be one level below their parent. Choose other types, or remove those parent links first.`
        : `${input.action}: ${plural(conflicts.count, 'issue')} would no longer have a parent on a level above them. Choose other types, or remove those parent links first.`,
      { conflicts },
    )
  }
  const maxDepth = maxDepthOf(input.target)
  if (maxDepth !== null) {
    const conflicts = await conflictsFor(executor, sql`${issue.id} in ${deeperThan(input.depthScope.within, maxDepth, input.depthScope.rootDepth)}`)
    if (conflicts.count > 0) {
      throw new HierarchyRuleError(
        `${input.action}: ${plural(conflicts.count, 'issue')} ${conflicts.count === 1 ? 'is' : 'are'} deeper than the ${maxDepth} levels "${input.target.name}" allows. Move them up first.`,
        { conflicts },
      )
    }
  }
  return mapping
}
