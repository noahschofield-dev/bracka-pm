import type { IssueTypeIconName } from '../../shared/hierarchy.ts'
import { db } from '../db/index.ts'
import { hierarchyLevel, issueType } from '../db/schema.ts'
import type { Executor } from './queries.ts'

/**
 * The hierarchy every database starts with: Epic > Standard > Sub-task. It is the TypeScript
 * twin of the seed in migration 0003_seed_default_hierarchy.sql (a test asserts they match).
 */
export const DEFAULT_HIERARCHY: readonly {
  name: string
  types: readonly { name: string; icon: IssueTypeIconName; color: string; isDefault: boolean }[]
}[] = [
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

/** Inserts DEFAULT_HIERARCHY. Used by test helpers; production data comes from the migration. */
export async function seedDefaultHierarchy(executor: Executor = db): Promise<void> {
  for (const [position, level] of DEFAULT_HIERARCHY.entries()) {
    const [row] = await executor.insert(hierarchyLevel).values({ name: level.name, position }).returning()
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
