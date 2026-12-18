import { DEFAULT_PROJECT_COLOR, DEFAULT_PROJECT_ICON } from '../../shared/project.ts'
import { db } from '../db/index.ts'
import { project } from '../db/schema.ts'
import type { Executor } from '../hierarchy/queries.ts'

/**
 * The project every database starts with. It is the TypeScript twin of the seed in migration
 * 0008_seed_default_project.sql (a test asserts they match).
 */
export const DEFAULT_PROJECT = {
  name: 'Bracka',
  key: 'BRK',
  icon: DEFAULT_PROJECT_ICON,
  color: DEFAULT_PROJECT_COLOR,
} as const

/** Inserts DEFAULT_PROJECT and returns its id. Used by test helpers; production data comes from the migration. */
export async function seedDefaultProject(executor: Executor = db): Promise<string> {
  const [row] = await executor.insert(project).values(DEFAULT_PROJECT).returning({ id: project.id })
  return row.id
}
