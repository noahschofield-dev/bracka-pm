import type { IssueTypeIconName } from '../../shared/hierarchy.ts'
import { db } from '../db/index.ts'
import { hierarchyLevel, hierarchyScheme, issueType } from '../db/schema.ts'
import type { Executor } from './queries.ts'

/** The name of the scheme every database starts with (migration 0014_seed_hierarchy_scheme.sql). */
export const DEFAULT_SCHEME_NAME = 'Default (Jira-style)'

export type LevelSeed = {
  name: string
  types: readonly { name: string; icon: IssueTypeIconName; color: string; isDefault: boolean }[]
}

/**
 * The hierarchy every database starts with: Epic > Standard > Sub-task. It is the TypeScript
 * twin of the seed in migration 0003_seed_default_hierarchy.sql (a test asserts they match).
 */
export const DEFAULT_HIERARCHY: readonly LevelSeed[] = [
  { name: 'Epic', types: [{ name: 'Epic', icon: 'lightning', color: '#7c3aed', isDefault: false }] },
  {
    name: 'Standard',
    types: [
      { name: 'Story', icon: 'bookmark-simple', color: '#16a34a', isDefault: false },
      { name: 'Task', icon: 'check-square', color: '#2563eb', isDefault: true },
      { name: 'Bug', icon: 'bug', color: '#dc2626', isDefault: false },
    ],
  },
  { name: 'Sub-task', types: [{ name: 'Sub-task', icon: 'tree-structure', color: '#0284c7', isDefault: false }] },
]

/** What a new, empty scheme starts with: one level with one default type. */
export const STARTER_HIERARCHY: readonly LevelSeed[] = [
  { name: 'Standard', types: [{ name: 'Task', icon: 'check-square', color: '#2563eb', isDefault: true }] },
]

/** Inserts levels (with their types) into a scheme, in order. */
export async function insertLevels(executor: Executor, schemeId: string, levels: readonly LevelSeed[]): Promise<void> {
  for (const [position, level] of levels.entries()) {
    const [row] = await executor.insert(hierarchyLevel).values({ schemeId, name: level.name, position }).returning()
    if (level.types.length === 0) continue
    await executor.insert(issueType).values(
      level.types.map((type, typePosition) => ({
        levelId: row.id,
        name: type.name,
        icon: type.icon,
        color: type.color,
        position: typePosition,
        isDefault: type.isDefault,
      })),
    )
  }
}

/**
 * Inserts the default scheme with DEFAULT_HIERARCHY and returns the scheme id. Used by test
 * helpers; production data comes from the migrations.
 */
export async function seedDefaultHierarchy(executor: Executor = db): Promise<string> {
  const [scheme] = await executor
    .insert(hierarchyScheme)
    .values({ name: DEFAULT_SCHEME_NAME, isDefault: true })
    .returning({ id: hierarchyScheme.id })
  await insertLevels(executor, scheme.id, DEFAULT_HIERARCHY)
  return scheme.id
}
