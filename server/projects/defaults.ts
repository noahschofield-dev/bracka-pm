import { DEFAULT_PROJECT_COLOR, DEFAULT_PROJECT_ICON, DEFAULT_SECTION_NAME } from '../../shared/project.ts'
import { db } from '../db/index.ts'
import { project, projectSection } from '../db/schema.ts'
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

/** Inserts DEFAULT_PROJECT with its first section and returns the project id. Used by test helpers; production data comes from the migrations. */
export async function seedDefaultProject(schemeId: string, workflowId: string, executor: Executor = db): Promise<string> {
  const [row] = await executor.insert(project).values({ ...DEFAULT_PROJECT, schemeId, workflowId }).returning({ id: project.id })
  await executor.insert(projectSection).values({ projectId: row.id, name: DEFAULT_SECTION_NAME, position: 0 })
  return row.id
}
